import { declineStep, getMyPendingSignatures, getSignaturePoint, getSignatureStep, getSubjectSignatures, isApiError, ProblemTypes, recordPaperSignature, signPoint, signStep, V4FailureError } from '@resgrid/api';
import {
  PaperSignatureError,
  type PendingSignatureData,
  type RecordPaperSignatureInput,
  type SignaturePointData,
  SignatureRefusal,
  type SignatureStepData,
  SignatureVerificationState,
  type SubjectSignaturesData,
} from '@resgrid/models';
import { z } from 'zod';
import { create } from 'zustand';

import { unwrapItem, unwrapList } from '../core/envelope';
import { registerDataStoreReset } from '../core/reset';
import { type DataStepUpRequirement, dataStepUpRequirementOf, getDataApiContext, requestDataStepUp } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

// e-Sign in the apps (Core Signatures v4): the member's pending steps of ordered signature requests, one step's view, signing or
// declining it, a module's signature point (read and sign) and a subject's signatures. Online only and kept in memory: a signature binds
// to the content hash read just before it, so nothing is queued or kept on the device. A level 2 signature needs a fresh step-up on the
// session: the server refuses with `step_up_required`, the in-app step-up sheet opens, and once the member verifies the same signature is
// sent again (nothing is recorded before that). "Signed on paper" records the name of the person who signed a paper copy with the
// member's own L1 attestation (never that person's signature; typed customer and occupant names are retired, owner decision 2026-12-07).

/** Unknown until GetMyPendingSignatures answers; unavailable when the server has no Signatures API (404). */
export type SignaturesAvailability = 'unknown' | 'available' | 'unavailable';

/** How a signing action ended, as a code the screens translate (`signatures.outcome.<code>`). */
export type SignatureOutcomeCode =
  | 'signed'
  | 'declined'
  /** A "signed on paper" attestation was recorded. */
  | 'recorded'
  /** Signed on paper: the signer's name is missing or too long (up to 200 characters). */
  | 'paper_name_required'
  /** Signed on paper: the module could not keep the name (the item changed state); the attestation was withdrawn. */
  | 'paper_not_recorded'
  /** Signed on paper: this item does not take a paper signature, or it is not the member's to act on (404). */
  | 'paper_unavailable'
  /** The step-up was refused again after the member verified (the method is not accepted for signatures here). */
  | 'step_up_required'
  /** The member closed the step-up sheet: nothing was signed. */
  | 'step_up_cancelled'
  /** The department asks for a passkey-bound signature, which the apps cannot make: sign on the web. */
  | 'passkey_required'
  /** The subject changed since it was read: read it again before signing. */
  | 'artifact_changed'
  | 'already_signed'
  | 'not_your_turn'
  | 'not_eligible'
  | 'not_a_signer'
  | 'request_closed'
  /** The server could not take the request (bad or unknown request, the subject is gone). */
  | 'invalid'
  /** Any other refusal. */
  | 'refused'
  /** No answer: signing needs a connection. */
  | 'offline'
  | 'failed';

export interface SignatureActionOutcome {
  ok: boolean;
  code: SignatureOutcomeCode;
}

/** The step-up a SignPoint refusal asks for: it names no methods, so the sheet reads them from `StepUp/Options`. */
export const SIGNATURES_STEP_UP: DataStepUpRequirement = { area: 'signatures', required: true, allowedMethods: [], usableMethods: [], mfaMethods: [], windowMinutes: 15, canComplete: true };

/** The member closed the step-up sheet: the signature was not sent again. */
export class SignatureStepUpCancelledError extends Error {
  constructor() {
    super('Step-up was not completed');
    this.name = 'SignatureStepUpCancelledError';
  }
}

/** Core's refusal names (`SignatureRequestRefusals`) as outcome codes. */
const REFUSAL_CODES = new Map<string, SignatureOutcomeCode>([
  [SignatureRefusal.StepUpRequired, 'step_up_required'],
  [SignatureRefusal.PasskeyRequired, 'passkey_required'],
  [SignatureRefusal.RevisionChanged, 'artifact_changed'],
  [SignatureRefusal.ArtifactMismatch, 'artifact_changed'],
  [SignatureRefusal.NotYourTurn, 'not_your_turn'],
  [SignatureRefusal.NotEligible, 'not_eligible'],
  [SignatureRefusal.NotASigner, 'not_a_signer'],
  [SignatureRefusal.RequestClosed, 'request_closed'],
  [SignatureRefusal.InvalidRequest, 'invalid'],
  [SignatureRefusal.SubjectNotFound, 'invalid'],
  [PaperSignatureError.NameRequired, 'paper_name_required'],
  [PaperSignatureError.NotRecorded, 'paper_not_recorded'],
]);

/** A refusal name as an outcome code (an unknown name reads as `refused`). */
export const signatureRefusalCode = (refusal: string | null | undefined): SignatureOutcomeCode => (refusal ? (REFUSAL_CODES.get(refusal) ?? 'refused') : 'refused');

/** The refusal a 400 / 409 answer carries in its body: a step's `{ Data: { Refusal } }`, a paper attestation's `{ Data: { Error } }`. */
const REFUSAL_BODY = z.object({ Data: z.object({ Refusal: z.string().nullable().optional(), Error: z.string().nullable().optional() }).nullable().optional() });

const bodyRefusalOf = (cause: unknown): string | null => {
  if (!isApiError(cause)) return null;

  const body = REFUSAL_BODY.safeParse(cause.data);

  return body.success ? (body.data.Data?.Refusal ?? body.data.Data?.Error ?? null) : null;
};

/** A 403 that asks for a step-up: the SignStep problem (`type`) or the SignPoint body (`{ error }`). */
const isStepUpRefusal = (cause: unknown): boolean => isApiError(cause) && cause.status === 403 && (cause.problemType === ProblemTypes.StepUpRequired || cause.code === ProblemTypes.StepUpRequired);

/** The step-up a refusal asks for: the problem's own requirement (area and methods), else the signatures area. */
export const signatureStepUpRequirementOf = (cause: unknown): DataStepUpRequirement | null =>
  dataStepUpRequirementOf(cause) ?? (isStepUpRefusal(cause) || bodyRefusalOf(cause) === SignatureRefusal.StepUpRequired ? SIGNATURES_STEP_UP : null);

/**
 * Sends a signature; when it is refused for a step-up, asks for it and sends it once more. Throws SignatureStepUpCancelledError when the
 * member does not verify. `isCurrent` says whether the session that started the signature is still the signed-in one: after a reset
 * (sign-out, another department) no step-up is asked for, and a verification that ends after one sends nothing under the next session.
 */
export async function withSignatureStepUp<T>(send: () => Promise<T>, isCurrent: () => boolean): Promise<T> {
  try {
    return await send();
  } catch (error) {
    const requirement = signatureStepUpRequirementOf(error);

    if (!requirement || !isCurrent()) throw error;

    if (!(await requestDataStepUp(requirement)) || !isCurrent()) throw new SignatureStepUpCancelledError();

    return send();
  }
}

/** The outcome a thrown signing action stands for. */
export function signatureOutcomeOfError(cause: unknown): SignatureOutcomeCode {
  if (cause instanceof SignatureStepUpCancelledError) return 'step_up_cancelled';

  if (cause instanceof V4FailureError) return 'refused';

  if (!isApiError(cause)) return 'failed';

  if (cause.kind === 'network' || cause.kind === 'timeout') return 'offline';

  if (cause.kind !== 'http') return 'failed';

  if (isStepUpRefusal(cause)) return 'step_up_required';

  const refusal = bodyRefusalOf(cause);

  if (refusal) return signatureRefusalCode(refusal);

  if (cause.status === 409) return 'artifact_changed';

  if (cause.status === 400 || cause.status === 404) return 'invalid';

  return cause.status === 403 ? 'refused' : 'failed';
}

/** A "signed on paper" attestation that still stands (the subject has not changed since). */
export const hasValidPaperAttestation = (summary: SubjectSignaturesData | null | undefined): boolean => (summary?.PaperAttestations ?? []).some((attestation) => attestation.State === SignatureVerificationState.Valid);

/** Whether to offer "Signed on paper": the subject takes one and none stands yet. */
export const canRecordPaperSignature = (summary: SubjectSignaturesData | null | undefined): boolean => summary?.PaperAvailable === true && !hasValidPaperAttestation(summary);

/** The longest signer name RecordPaperSignature takes. */
export const PAPER_SIGNER_NAME_MAX_LENGTH = 200;

/** The key a subject's point and signatures are kept under. */
export const signatureSubjectKey = (kind: number, subjectId: string): string => `${kind}:${subjectId}`;

type SignaturesSlice = 'pending' | 'step' | 'point' | 'subject';

interface SignaturesData extends SliceMeta<SignaturesSlice> {
  availability: SignaturesAvailability;
  /** The member's steps whose turn it is. */
  pending: PendingSignatureData[];
  /** Requests the member opened, by request id (null: not this member's to see). */
  stepsById: Record<string, SignatureStepData | null>;
  /** Signature points read, by `kind:subjectId` (null: the subject has no point this member may see). */
  pointsByKey: Record<string, SignaturePointData | null>;
  /** Subjects' signatures and requests, by `kind:subjectId` (null: not this member's to see). */
  subjectsByKey: Record<string, SubjectSignaturesData | null>;
}

export interface SignaturesState extends SignaturesData {
  fetchPending: (options?: FetchOptions) => Promise<PendingSignatureData[]>;
  /** One request as the member sees it; null when it is not theirs to see (404) or the read failed. */
  fetchStep: (requestId: number, options?: FetchOptions) => Promise<SignatureStepData | null>;
  /** A subject's signature point; null when the kind has no point or the subject is not this member's (404) or the read failed. */
  fetchPoint: (kind: number, subjectId: string, options?: FetchOptions) => Promise<SignaturePointData | null>;
  /** A subject's signatures and requests (the sealed copy's id); null when not this member's to see. */
  fetchSubjectSignatures: (kind: number, subjectId: string, options?: FetchOptions) => Promise<SubjectSignaturesData | null>;
  /** Online: signs the member's step at its level (step-up first when the server asks), then reads the request and the list again. */
  signStep: (step: Pick<SignatureStepData, 'SignatureRequestId' | 'MySignerId'>) => Promise<SignatureActionOutcome>;
  /** Online: declines the member's step with a reason, then reads the request and the list again. */
  declineStep: (step: Pick<SignatureStepData, 'SignatureRequestId' | 'MySignerId'>, reason: string) => Promise<SignatureActionOutcome>;
  /** Online: signs a point at the content hash the member was shown (step-up first when the server asks), then reads the point again. */
  signPoint: (point: Pick<SignaturePointData, 'Kind' | 'SubjectId' | 'ArtifactSha256'>) => Promise<SignatureActionOutcome>;
  /**
   * Online: records that `SignerName` signed a paper copy, with the member's own attestation bound to the revision they were shown
   * (step-up first when the server asks), then reads the subject's signatures again.
   */
  recordPaperSignature: (input: RecordPaperSignatureInput) => Promise<SignatureActionOutcome>;
}

const initialData = (): SignaturesData => ({ ...emptySliceMeta<SignaturesSlice>(), availability: 'unknown', pending: [], stepsById: {}, pointsByKey: {}, subjectsByKey: {} });

let runner: SliceRunner<SignaturesSlice, SignaturesState>;

export const useSignaturesStore = create<SignaturesState>()((set, get) => {
  runner = createSliceRunner<SignaturesSlice, SignaturesState>('signatures', set);
  const ctx = () => getDataApiContext();

  /** After a decision: the request (as it stands now) and the list are read again; a request that left the list goes from it at once. */
  const refreshAfterDecision = async (requestId: number): Promise<void> => {
    set((state) => ({ pending: state.pending.filter((item) => item.SignatureRequestId !== requestId) }));
    await Promise.all([get().fetchStep(requestId, { bypassCache: true }), get().fetchPending({ bypassCache: true })]);
  };

  /** Whether no reset (sign-out, another department) happened since `generation` was read. */
  const isCurrentFrom = (generation: number) => (): boolean => generation === runner.generation();

  const decide = async (
    requestId: number,
    send: (isCurrent: () => boolean) => Promise<{ Data?: { Succeeded?: boolean; Refusal?: string | null } | null }>,
    done: SignatureOutcomeCode
  ): Promise<SignatureActionOutcome> => {
    const isCurrent = isCurrentFrom(runner.generation());
    let outcome: SignatureActionOutcome;

    try {
      const result = await send(isCurrent);

      outcome = result?.Data?.Succeeded === false ? { ok: false, code: signatureRefusalCode(result.Data.Refusal) } : { ok: true, code: done };
    } catch (cause) {
      outcome = { ok: false, code: signatureOutcomeOfError(cause) };
    }

    // A decision that settles after a reset (sign-out, another department) touches nothing the next session holds.
    if (!isCurrent()) return outcome;

    // Signed, declined, or refused because the request moved on (changed, closed, someone else's turn): show it as it stands now.
    if (outcome.ok || outcome.code === 'artifact_changed' || outcome.code === 'request_closed' || outcome.code === 'not_your_turn') await refreshAfterDecision(requestId);

    return outcome;
  };

  return {
    ...initialData(),

    fetchPending: async (options) => {
      const result = await runner.run(
        'pending',
        async () => unwrapList(await getMyPendingSignatures(ctx())),
        (pending) => ({ pending, availability: 'available' as const }),
        {
          trailing: options?.bypassCache === true,
        }
      );

      if (result.ok) return result.value;

      // 404: a server without the Signatures API. A read from before a reset says nothing about this session.
      if (!result.stale && result.error?.status === 404) set({ availability: 'unavailable', pending: [] });

      return get().pending;
    },

    fetchStep: async (requestId, options) => {
      const key = String(requestId);
      const known = get().stepsById;

      if (key in known && !options?.bypassCache) return known[key] ?? null;

      const result = await runner.run(
        'step',
        async () => unwrapItem(await getSignatureStep(ctx(), { requestId })),
        (step, state) => ({ stepsById: { ...state.stepsById, [key]: step } }),
        { flightKey: `step:${key}`, raceKey: `step:${key}`, trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      if (!result.stale && result.error?.status === 404) set((state) => ({ stepsById: { ...state.stepsById, [key]: null } }));

      return get().stepsById[key] ?? null;
    },

    fetchPoint: async (kind, subjectId, options) => {
      const key = signatureSubjectKey(kind, subjectId);
      const known = get().pointsByKey;

      if (key in known && !options?.bypassCache) return known[key] ?? null;

      const result = await runner.run(
        'point',
        async () => unwrapItem(await getSignaturePoint(ctx(), { kind, subjectId })),
        (point, state) => ({ pointsByKey: { ...state.pointsByKey, [key]: point } }),
        { flightKey: `point:${key}`, raceKey: `point:${key}`, trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      if (!result.stale && result.error?.status === 404) set((state) => ({ pointsByKey: { ...state.pointsByKey, [key]: null } }));

      return get().pointsByKey[key] ?? null;
    },

    fetchSubjectSignatures: async (kind, subjectId, options) => {
      const key = signatureSubjectKey(kind, subjectId);
      const known = get().subjectsByKey;

      if (key in known && !options?.bypassCache) return known[key] ?? null;

      const result = await runner.run(
        'subject',
        async () => unwrapItem(await getSubjectSignatures(ctx(), { kind, subjectId })),
        (summary, state) => ({ subjectsByKey: { ...state.subjectsByKey, [key]: summary } }),
        { flightKey: `subject:${key}`, raceKey: `subject:${key}`, trailing: options?.bypassCache === true, silent: true }
      );

      if (result.ok) return result.value;

      if (!result.stale && result.error?.status === 404) set((state) => ({ subjectsByKey: { ...state.subjectsByKey, [key]: null } }));

      return get().subjectsByKey[key] ?? null;
    },

    signStep: (step) =>
      decide(step.SignatureRequestId, (isCurrent) => withSignatureStepUp(() => signStep(ctx(), { SignatureRequestId: step.SignatureRequestId, SignatureRequestSignerId: step.MySignerId }), isCurrent), 'signed'),

    declineStep: (step, reason) =>
      decide(step.SignatureRequestId, () => declineStep(ctx(), { SignatureRequestId: step.SignatureRequestId, SignatureRequestSignerId: step.MySignerId, Reason: reason.trim() || null }), 'declined'),

    signPoint: async (point) => {
      const generation = runner.generation();
      let outcome: SignatureActionOutcome;

      try {
        await withSignatureStepUp(() => signPoint(ctx(), { Kind: point.Kind, SubjectId: point.SubjectId, ArtifactSha256: point.ArtifactSha256 }), isCurrentFrom(generation));
        outcome = { ok: true, code: 'signed' };
      } catch (cause) {
        outcome = { ok: false, code: signatureOutcomeOfError(cause) };
      }

      if (generation !== runner.generation()) return outcome;

      // The point as it stands now: signed, or (409) changed since it was read or already signed by this member.
      const fresh = outcome.ok || outcome.code === 'artifact_changed' ? await get().fetchPoint(point.Kind, point.SubjectId, { bypassCache: true }) : null;

      if (!outcome.ok && outcome.code === 'artifact_changed' && fresh?.SignedByMember === true) return { ok: false, code: 'already_signed' };

      return outcome;
    },

    recordPaperSignature: async (input) => {
      const signerName = input.SignerName.trim();

      if (!signerName || signerName.length > PAPER_SIGNER_NAME_MAX_LENGTH) return { ok: false, code: 'paper_name_required' };

      const generation = runner.generation();
      let outcome: SignatureActionOutcome;

      try {
        const result = await withSignatureStepUp(
          () => recordPaperSignature(ctx(), { Kind: input.Kind, SubjectId: input.SubjectId, SignerName: signerName, BoundRevisionSha256: input.BoundRevisionSha256 ?? null }),
          isCurrentFrom(generation)
        );

        outcome = result?.Data?.Succeeded === false ? { ok: false, code: signatureRefusalCode(result.Data.Error) } : { ok: true, code: 'recorded' };
      } catch (cause) {
        outcome = { ok: false, code: isApiError(cause) && cause.kind === 'http' && cause.status === 404 ? 'paper_unavailable' : signatureOutcomeOfError(cause) };
      }

      if (generation !== runner.generation()) return outcome;

      // Recorded, or (409) the item changed since it was shown: the attestations and the revision as they stand now.
      if (outcome.ok || outcome.code === 'artifact_changed') await get().fetchSubjectSignatures(input.Kind, input.SubjectId, { bypassCache: true });

      return outcome;
    },
  };
});

registerDataStoreReset<SignaturesState>('signatures', useSignaturesStore, initialData, () => runner.invalidate());
