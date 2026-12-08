import type { SignatureOutcomeCode } from '@resgrid/data';
import { SignatureLevel, SignatureRefusal, SignatureRequestStatus, SignatureSignerStatus } from '@resgrid/models';

/** Every signing outcome's message (`signatures.outcome.*`). */
const OUTCOME_KEYS = {
  signed: 'signatures.outcome.signed',
  declined: 'signatures.outcome.declined',
  recorded: 'signatures.outcome.recorded',
  paper_name_required: 'signatures.outcome.paper_name_required',
  paper_not_recorded: 'signatures.outcome.paper_not_recorded',
  paper_unavailable: 'signatures.outcome.paper_unavailable',
  step_up_required: 'signatures.outcome.step_up_required',
  step_up_cancelled: 'signatures.outcome.step_up_cancelled',
  passkey_required: 'signatures.outcome.passkey_required',
  artifact_changed: 'signatures.outcome.artifact_changed',
  already_signed: 'signatures.outcome.already_signed',
  not_your_turn: 'signatures.outcome.not_your_turn',
  not_eligible: 'signatures.outcome.not_eligible',
  not_a_signer: 'signatures.outcome.not_a_signer',
  request_closed: 'signatures.outcome.request_closed',
  invalid: 'signatures.outcome.invalid',
  refused: 'signatures.outcome.refused',
  offline: 'signatures.outcome.offline',
  failed: 'signatures.outcome.failed',
} satisfies Record<SignatureOutcomeCode, string>;

/** The readable message of a signing outcome. */
export const signatureOutcomeKey = (code: SignatureOutcomeCode): string => OUTCOME_KEYS[code];

/** The level a signature is made at, in words. */
export function signatureLevelKey(level: number | null | undefined): string {
  switch (level) {
    case SignatureLevel.Attest:
      return 'signatures.level.attest';
    case SignatureLevel.StepUp:
      return 'signatures.level.step_up';
    case SignatureLevel.Sealed:
      return 'signatures.level.sealed';
    case SignatureLevel.External:
      return 'signatures.level.external';
    default:
      return 'signatures.level.unknown';
  }
}

/** Level 2: the member verifies it's them (the step-up sheet) before the signature is recorded. */
export const needsStepUp = (level: number | null | undefined): boolean => level === SignatureLevel.StepUp;

/** Why the member cannot sign a request now (`Blocked`), in words; null when nothing blocks it. */
export function signatureBlockedKey(blocked: string | null | undefined): string | null {
  switch (blocked) {
    case null:
    case undefined:
    case '':
    case SignatureRefusal.None:
      return null;
    case SignatureRefusal.NotYourTurn:
      return 'signatures.blocked.not_your_turn';
    case SignatureRefusal.NotEligible:
      return 'signatures.blocked.not_eligible';
    case SignatureRefusal.NotASigner:
      return 'signatures.blocked.not_a_signer';
    case SignatureRefusal.RevisionChanged:
    case SignatureRefusal.ArtifactMismatch:
      return 'signatures.blocked.revision_changed';
    case SignatureRefusal.RequestClosed:
      return 'signatures.blocked.request_closed';
    default:
      return 'signatures.blocked.other';
  }
}

/** A request's state, in words. */
export function signatureRequestStatusKey(status: number): string {
  switch (status) {
    case SignatureRequestStatus.Draft:
      return 'signatures.status.draft';
    case SignatureRequestStatus.Sent:
      return 'signatures.status.sent';
    case SignatureRequestStatus.PartiallySigned:
      return 'signatures.status.partially_signed';
    case SignatureRequestStatus.Completed:
      return 'signatures.status.completed';
    case SignatureRequestStatus.Declined:
      return 'signatures.status.declined';
    case SignatureRequestStatus.Expired:
      return 'signatures.status.expired';
    case SignatureRequestStatus.Voided:
      return 'signatures.status.voided';
    default:
      return 'signatures.status.unknown';
  }
}

/** One step's state, in words. */
export function signerStatusKey(status: number): string {
  switch (status) {
    case SignatureSignerStatus.Pending:
      return 'signatures.signer_status.pending';
    case SignatureSignerStatus.Opened:
      return 'signatures.signer_status.opened';
    case SignatureSignerStatus.Verified:
      return 'signatures.signer_status.verified';
    case SignatureSignerStatus.Signed:
      return 'signatures.signer_status.signed';
    case SignatureSignerStatus.Declined:
      return 'signatures.signer_status.declined';
    default:
      return 'signatures.signer_status.pending';
  }
}

/** A request id from the route: digits only (anything else opens nothing). */
export function parseSignatureRequestId(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;

  if (!value || !/^\d{1,10}$/.test(value)) return null;

  const id = Number(value);

  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
