import * as api from '@resgrid/api';
import { ApiError, V4FailureError } from '@resgrid/api';
import { type PendingSignatureData, SignatureLevel, type SignaturePointData, SignatureRequestStatus, type SignatureStepData, SignatureSubjectKind, type SubjectSignaturesData } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, httpError, networkError, ok } from '../../__tests__/helpers';
import { type DataStepUpRequirement, setDataStepUp } from '../../core/runtime';
import { canRecordPaperSignature, signatureOutcomeOfError, signatureRefusalCode, SIGNATURES_STEP_UP, useSignaturesStore } from '../signatures-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    getMyPendingSignatures: jest.fn(),
    getSignatureStep: jest.fn(),
    signStep: jest.fn(),
    declineStep: jest.fn(),
    getSignaturePoint: jest.fn(),
    signPoint: jest.fn(),
    getSubjectSignatures: jest.fn(),
    recordPaperSignature: jest.fn(),
  };
});

const pendingRow = (overrides: Partial<PendingSignatureData> = {}): PendingSignatureData => ({
  SignatureRequestId: 41,
  SignatureRequestSignerId: 7,
  SubjectKind: 6,
  SubjectId: 'tr-9',
  Title: 'Contractor time report, week 48',
  Role: 1,
  StepLabel: 'Supervisor approval',
  RequiredLevel: SignatureLevel.Attest,
  ExpiresOn: '2026-12-21T00:00:00Z',
  ContentCode: 'K7Q2-M9',
  ...overrides,
});

const stepView = (overrides: Partial<SignatureStepData> = {}): SignatureStepData => ({
  SignatureRequestId: 41,
  SubjectKind: 6,
  SubjectId: 'tr-9',
  Title: 'Contractor time report, week 48',
  Status: SignatureRequestStatus.Sent,
  Ordered: true,
  Channel: 0,
  ExpiresOn: '2026-12-21T00:00:00Z',
  ArtifactSha256: 'hash-a',
  ContentCode: 'K7Q2-M9',
  StatementText: 'I approve this time report.',
  ConsentText: null,
  ConsentVersion: null,
  CurrentRevisionSha256: 'hash-a',
  MySignerId: 7,
  MyLevel: SignatureLevel.Attest,
  CanSign: true,
  Blocked: null,
  Steps: [],
  ...overrides,
});

const point = (overrides: Partial<SignaturePointData> = {}): SignaturePointData => ({
  Kind: 42,
  SubjectId: 'wo-3',
  UseKey: 'spend-approval',
  Title: 'Work order WO-3 spend',
  StatementText: 'I approve this spend.',
  RevisionId: 'r1',
  ArtifactSha256: 'hash-p',
  ContentCode: 'P4X1',
  RequiredLevel: SignatureLevel.StepUp,
  CanSign: true,
  CannotSignReason: null,
  SignedByMember: false,
  Signatures: [],
  ...overrides,
});

const problemStepUp = () => new ApiError({ kind: 'http', status: 403, problemType: 'step_up_required', data: { type: 'step_up_required', area: 'signatures' } });
const bodyStepUp = () => new ApiError({ kind: 'http', status: 403, code: 'step_up_required', data: { error: 'step_up_required' } });
const refusal = (status: number, name: string) => new ApiError({ kind: 'http', status, data: { Data: { Succeeded: false, Refusal: name }, Status: 'failure' } });

const reset = async () => defaultResetRegistry.getStoreResets().get('data.signatures')?.('logout');

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime({ variant: 'responder' });
  await reset();
});

describe('signatures store: reads', () => {
  it('lists the pending steps, and is unavailable when the server has no Signatures API (404)', async () => {
    jest.mocked(api.getMyPendingSignatures).mockResolvedValueOnce(ok([pendingRow()]));
    await expect(useSignaturesStore.getState().fetchPending()).resolves.toHaveLength(1);
    expect(useSignaturesStore.getState()).toMatchObject({ availability: 'available', pending: [{ SignatureRequestId: 41 }] });

    jest.mocked(api.getMyPendingSignatures).mockRejectedValueOnce(httpError(404));
    await useSignaturesStore.getState().fetchPending({ bypassCache: true });
    expect(useSignaturesStore.getState()).toMatchObject({ availability: 'unavailable', pending: [] });
  });

  it('keeps the list when a read fails offline', async () => {
    jest.mocked(api.getMyPendingSignatures).mockResolvedValueOnce(ok([pendingRow()]));
    await useSignaturesStore.getState().fetchPending();
    jest.mocked(api.getMyPendingSignatures).mockRejectedValueOnce(networkError());
    await useSignaturesStore.getState().fetchPending({ bypassCache: true });
    expect(useSignaturesStore.getState()).toMatchObject({ availability: 'available', pending: [{ SignatureRequestId: 41 }] });
    expect(useSignaturesStore.getState().errors.pending?.code).toBeDefined();
  });

  it('reads a step once and keeps a 404 as not this member’s to see', async () => {
    jest.mocked(api.getSignatureStep).mockResolvedValueOnce(ok(stepView()));
    await expect(useSignaturesStore.getState().fetchStep(41)).resolves.toMatchObject({ ContentCode: 'K7Q2-M9' });
    await useSignaturesStore.getState().fetchStep(41);
    expect(api.getSignatureStep).toHaveBeenCalledTimes(1);

    jest.mocked(api.getSignatureStep).mockRejectedValueOnce(httpError(404));
    await expect(useSignaturesStore.getState().fetchStep(41, { bypassCache: true })).resolves.toBeNull();
    expect(useSignaturesStore.getState().stepsById['41']).toBeNull();
  });

  it('reads a point and a subject’s signatures by kind and subject id', async () => {
    jest.mocked(api.getSignaturePoint).mockResolvedValueOnce(ok(point()));
    await expect(useSignaturesStore.getState().fetchPoint(42, 'wo-3')).resolves.toMatchObject({ ContentCode: 'P4X1' });
    expect(api.getSignaturePoint).toHaveBeenCalledWith(expect.anything(), { kind: 42, subjectId: 'wo-3' });

    jest.mocked(api.getSubjectSignatures).mockRejectedValueOnce(httpError(404));
    await expect(useSignaturesStore.getState().fetchSubjectSignatures(6, 'tr-9')).resolves.toBeNull();
    expect(useSignaturesStore.getState().subjectsByKey['6:tr-9']).toBeNull();
  });
});

describe('signatures store: signing a step', () => {
  it('signs the member’s step, then reads the request and the list again', async () => {
    jest.mocked(api.getMyPendingSignatures).mockResolvedValueOnce(ok([pendingRow()]));
    await useSignaturesStore.getState().fetchPending();
    jest.mocked(api.signStep).mockResolvedValueOnce(ok({ Succeeded: true, Refusal: 'None', SignatureRequestId: 41, RequestStatus: 3, SignatureRecordId: 900 }));
    jest.mocked(api.getSignatureStep).mockResolvedValueOnce(ok(stepView({ Status: SignatureRequestStatus.Completed, CanSign: false })));
    jest.mocked(api.getMyPendingSignatures).mockResolvedValueOnce(ok([]));

    await expect(useSignaturesStore.getState().signStep(stepView())).resolves.toEqual({ ok: true, code: 'signed' });
    expect(api.signStep).toHaveBeenCalledWith(expect.anything(), { SignatureRequestId: 41, SignatureRequestSignerId: 7 });
    expect(useSignaturesStore.getState().pending).toEqual([]);
    expect(useSignaturesStore.getState().stepsById['41']?.Status).toBe(SignatureRequestStatus.Completed);
  });

  it('declines with the reason the member gave', async () => {
    jest.mocked(api.declineStep).mockResolvedValueOnce(ok({ Succeeded: true, Refusal: 'None', SignatureRequestId: 41, RequestStatus: 4, SignatureRecordId: null }));
    jest.mocked(api.getSignatureStep).mockResolvedValueOnce(ok(stepView({ Status: SignatureRequestStatus.Declined })));
    jest.mocked(api.getMyPendingSignatures).mockResolvedValueOnce(ok([]));

    await expect(useSignaturesStore.getState().declineStep(stepView(), '  Wrong hours  ')).resolves.toEqual({ ok: true, code: 'declined' });
    expect(api.declineStep).toHaveBeenCalledWith(expect.anything(), { SignatureRequestId: 41, SignatureRequestSignerId: 7, Reason: 'Wrong hours' });
  });

  it('maps the server refusals to readable outcomes', async () => {
    jest.mocked(api.signStep).mockRejectedValueOnce(refusal(409, 'RevisionChanged'));
    jest.mocked(api.getSignatureStep).mockResolvedValue(ok(stepView({ CanSign: false, Blocked: 'RevisionChanged' })));
    jest.mocked(api.getMyPendingSignatures).mockResolvedValue(ok([]));
    await expect(useSignaturesStore.getState().signStep(stepView())).resolves.toEqual({ ok: false, code: 'artifact_changed' });

    jest.mocked(api.signStep).mockRejectedValueOnce(refusal(400, 'PasskeyRequired'));
    await expect(useSignaturesStore.getState().signStep(stepView())).resolves.toEqual({ ok: false, code: 'passkey_required' });

    jest.mocked(api.signStep).mockRejectedValueOnce(refusal(400, 'InvalidRequest'));
    await expect(useSignaturesStore.getState().signStep(stepView())).resolves.toEqual({ ok: false, code: 'invalid' });

    jest.mocked(api.signStep).mockRejectedValueOnce(networkError());
    await expect(useSignaturesStore.getState().signStep(stepView())).resolves.toEqual({ ok: false, code: 'offline' });
  });

  describe('at level 2', () => {
    const requirement: DataStepUpRequirement = { area: 'signatures', required: true, allowedMethods: ['mfa'], usableMethods: ['mfa'], mfaMethods: ['totp'], windowMinutes: 15, canComplete: true };
    const requestStepUp = jest.fn<Promise<boolean>, [DataStepUpRequirement, { interactive?: boolean }?]>();

    beforeEach(() => {
      requestStepUp.mockReset();
      setDataStepUp({
        requirementOf: (error) => (error instanceof ApiError && error.problemType === 'step_up_required' ? requirement : null),
        request: requestStepUp,
        onVerified: () => () => undefined,
      });
      jest.mocked(api.getSignatureStep).mockResolvedValue(ok(stepView()));
      jest.mocked(api.getMyPendingSignatures).mockResolvedValue(ok([]));
    });

    it('opens the step-up and sends the same signature once more after the member verifies', async () => {
      requestStepUp.mockResolvedValueOnce(true);
      jest.mocked(api.signStep).mockRejectedValueOnce(problemStepUp());
      jest.mocked(api.signStep).mockResolvedValueOnce(ok({ Succeeded: true, Refusal: 'None', SignatureRequestId: 41, RequestStatus: 2, SignatureRecordId: 901 }));

      await expect(useSignaturesStore.getState().signStep(stepView({ MyLevel: SignatureLevel.StepUp }))).resolves.toEqual({ ok: true, code: 'signed' });
      expect(requestStepUp.mock.calls[0]?.[0]).toEqual(requirement);
      expect(api.signStep).toHaveBeenCalledTimes(2);
    });

    it('signs nothing when the member closes the step-up', async () => {
      requestStepUp.mockResolvedValueOnce(false);
      jest.mocked(api.signStep).mockRejectedValueOnce(problemStepUp());

      await expect(useSignaturesStore.getState().signStep(stepView({ MyLevel: SignatureLevel.StepUp }))).resolves.toEqual({ ok: false, code: 'step_up_cancelled' });
      expect(api.signStep).toHaveBeenCalledTimes(1);
    });

    it('says a step-up is still needed when the server refuses again after verifying', async () => {
      requestStepUp.mockResolvedValueOnce(true);
      jest.mocked(api.signStep).mockRejectedValueOnce(problemStepUp());
      jest.mocked(api.signStep).mockRejectedValueOnce(problemStepUp());

      await expect(useSignaturesStore.getState().signStep(stepView())).resolves.toEqual({ ok: false, code: 'step_up_required' });
    });

    it('never sends the signature under the next session when the session changes while the step-up is open', async () => {
      requestStepUp.mockImplementationOnce(async () => {
        await reset();

        return true;
      });
      jest.mocked(api.signStep).mockRejectedValueOnce(problemStepUp());

      await useSignaturesStore.getState().signStep(stepView({ MyLevel: SignatureLevel.StepUp }));
      expect(api.signStep).toHaveBeenCalledTimes(1);
      expect(api.getSignatureStep).not.toHaveBeenCalled();
    });

    it('asks the next session for no step-up when the refusal lands after the session changed', async () => {
      jest.mocked(api.signStep).mockImplementationOnce(async () => {
        await reset();

        throw problemStepUp();
      });

      await useSignaturesStore.getState().signStep(stepView({ MyLevel: SignatureLevel.StepUp }));
      expect(requestStepUp).not.toHaveBeenCalled();
      expect(api.signStep).toHaveBeenCalledTimes(1);
    });
  });
});

describe('signatures store: signing a point', () => {
  const requestStepUp = jest.fn<Promise<boolean>, [DataStepUpRequirement, { interactive?: boolean }?]>();

  beforeEach(() => {
    requestStepUp.mockReset();
    // The app's parser reads only the problem shape; SignPoint's `{ error }` body falls back to the signatures area.
    setDataStepUp({ requirementOf: () => null, request: requestStepUp, onVerified: () => () => undefined });
  });

  it('signs at the content hash the member saw and reads the point again', async () => {
    jest.mocked(api.signPoint).mockResolvedValueOnce(ok(point({ SignedByMember: true, CanSign: false })));
    jest.mocked(api.getSignaturePoint).mockResolvedValueOnce(ok(point({ SignedByMember: true, CanSign: false })));

    await expect(useSignaturesStore.getState().signPoint(point())).resolves.toEqual({ ok: true, code: 'signed' });
    expect(api.signPoint).toHaveBeenCalledWith(expect.anything(), { Kind: 42, SubjectId: 'wo-3', ArtifactSha256: 'hash-p' });
    expect(useSignaturesStore.getState().pointsByKey['42:wo-3']?.SignedByMember).toBe(true);
  });

  it('asks for the signatures step-up on the `{ error }` refusal and sends once more', async () => {
    requestStepUp.mockResolvedValueOnce(true);
    jest.mocked(api.signPoint).mockRejectedValueOnce(bodyStepUp());
    jest.mocked(api.signPoint).mockResolvedValueOnce(ok(point({ SignedByMember: true })));
    jest.mocked(api.getSignaturePoint).mockResolvedValueOnce(ok(point({ SignedByMember: true })));

    await expect(useSignaturesStore.getState().signPoint(point())).resolves.toEqual({ ok: true, code: 'signed' });
    expect(requestStepUp.mock.calls[0]?.[0]).toEqual(SIGNATURES_STEP_UP);
    expect(api.signPoint).toHaveBeenCalledTimes(2);
  });

  it('never signs the point under the next session when the session changes while the step-up is open', async () => {
    requestStepUp.mockImplementationOnce(async () => {
      await reset();

      return true;
    });
    jest.mocked(api.signPoint).mockRejectedValueOnce(bodyStepUp());

    await useSignaturesStore.getState().signPoint(point());
    expect(api.signPoint).toHaveBeenCalledTimes(1);
    expect(api.getSignaturePoint).not.toHaveBeenCalled();
  });

  it('reads a 409 as already signed when the member signed, else as changed', async () => {
    jest.mocked(api.signPoint).mockRejectedValueOnce(httpError(409));
    jest.mocked(api.getSignaturePoint).mockResolvedValueOnce(ok(point({ SignedByMember: true })));
    await expect(useSignaturesStore.getState().signPoint(point())).resolves.toEqual({ ok: false, code: 'already_signed' });

    jest.mocked(api.signPoint).mockRejectedValueOnce(httpError(409));
    jest.mocked(api.getSignaturePoint).mockResolvedValueOnce(ok(point({ ArtifactSha256: 'hash-q' })));
    await expect(useSignaturesStore.getState().signPoint(point())).resolves.toEqual({ ok: false, code: 'artifact_changed' });
  });
});

const subject = (overrides: Partial<SubjectSignaturesData> = {}): SubjectSignaturesData => ({
  Kind: SignatureSubjectKind.TimeReport,
  SubjectId: 'tr-9',
  CurrentRevisionSha256: 'rev-1',
  RemoteAvailable: false,
  SealedDocumentId: null,
  Requests: [],
  Signatures: [],
  PaperAvailable: true,
  PaperAttestations: [],
  ...overrides,
});

const attestation = (State: number) => ({ SignatureRecordId: 5, SignerName: 'Alex Crew', Level: 1, Method: 0, SignedOn: '2026-12-07T10:00:00Z', ArtifactSha256: 'rev-1', State });

describe('signatures store: signed on paper', () => {
  const requestStepUp = jest.fn<Promise<boolean>, [DataStepUpRequirement, { interactive?: boolean }?]>();
  const paper = { Kind: SignatureSubjectKind.TimeReport, SubjectId: 'tr-9', SignerName: '  Pat Doe ', BoundRevisionSha256: 'rev-1' };

  beforeEach(() => {
    requestStepUp.mockReset();
    setDataStepUp({ requirementOf: () => null, request: requestStepUp, onVerified: () => () => undefined });
  });

  it('offers it only where the subject takes one and no attestation stands', () => {
    expect(canRecordPaperSignature(subject())).toBe(true);
    expect(canRecordPaperSignature(subject({ PaperAttestations: [attestation(1)] }))).toBe(true);
    expect(canRecordPaperSignature(subject({ PaperAttestations: [attestation(0)] }))).toBe(false);
    expect(canRecordPaperSignature(subject({ PaperAvailable: false }))).toBe(false);
    expect(canRecordPaperSignature(subject({ PaperAvailable: undefined, PaperAttestations: undefined }))).toBe(false);
  });

  it('records the trimmed name bound to the revision shown, then reads the attestations again', async () => {
    jest.mocked(api.recordPaperSignature).mockResolvedValueOnce(ok({ Succeeded: true, Error: null, SignatureRecordId: 77 }));
    jest.mocked(api.getSubjectSignatures).mockResolvedValueOnce(ok(subject({ PaperAttestations: [attestation(0)] })));

    await expect(useSignaturesStore.getState().recordPaperSignature(paper)).resolves.toEqual({ ok: true, code: 'recorded' });
    expect(api.recordPaperSignature).toHaveBeenCalledWith(expect.anything(), { Kind: 6, SubjectId: 'tr-9', SignerName: 'Pat Doe', BoundRevisionSha256: 'rev-1' });
    expect(canRecordPaperSignature(useSignaturesStore.getState().subjectsByKey['6:tr-9'])).toBe(false);
  });

  it('never sends a blank or too long name', async () => {
    await expect(useSignaturesStore.getState().recordPaperSignature({ ...paper, SignerName: '   ' })).resolves.toEqual({ ok: false, code: 'paper_name_required' });
    await expect(useSignaturesStore.getState().recordPaperSignature({ ...paper, SignerName: 'x'.repeat(201) })).resolves.toEqual({ ok: false, code: 'paper_name_required' });
    expect(api.recordPaperSignature).not.toHaveBeenCalled();
  });

  it('reads the refusals: unsupported (404), changed (409), not kept by the module', async () => {
    jest.mocked(api.recordPaperSignature).mockRejectedValueOnce(httpError(404));
    await expect(useSignaturesStore.getState().recordPaperSignature(paper)).resolves.toEqual({ ok: false, code: 'paper_unavailable' });

    jest.mocked(api.recordPaperSignature).mockRejectedValueOnce(httpError(409));
    jest.mocked(api.getSubjectSignatures).mockResolvedValueOnce(ok(subject({ CurrentRevisionSha256: 'rev-2' })));
    await expect(useSignaturesStore.getState().recordPaperSignature(paper)).resolves.toEqual({ ok: false, code: 'artifact_changed' });
    expect(useSignaturesStore.getState().subjectsByKey['6:tr-9']?.CurrentRevisionSha256).toBe('rev-2');

    jest.mocked(api.recordPaperSignature).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 400, data: { Data: { Succeeded: false, Error: 'paper_signer_not_recorded' } } }));
    await expect(useSignaturesStore.getState().recordPaperSignature(paper)).resolves.toEqual({ ok: false, code: 'paper_not_recorded' });
  });

  it('asks for a step-up when the department wants one for the attestation, and sends once more', async () => {
    requestStepUp.mockResolvedValueOnce(true);
    jest.mocked(api.recordPaperSignature).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 400, data: { Data: { Succeeded: false, Error: 'StepUpRequired' } } }));
    jest.mocked(api.recordPaperSignature).mockResolvedValueOnce(ok({ Succeeded: true, Error: null, SignatureRecordId: 78 }));
    jest.mocked(api.getSubjectSignatures).mockResolvedValueOnce(ok(subject({ PaperAttestations: [attestation(0)] })));

    await expect(useSignaturesStore.getState().recordPaperSignature(paper)).resolves.toEqual({ ok: true, code: 'recorded' });
    expect(requestStepUp.mock.calls[0]?.[0]).toEqual(SIGNATURES_STEP_UP);
  });

  it('never records the attestation under the next session when the session changes while the step-up is open', async () => {
    requestStepUp.mockImplementationOnce(async () => {
      await reset();

      return true;
    });
    jest.mocked(api.recordPaperSignature).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 400, data: { Data: { Succeeded: false, Error: 'StepUpRequired' } } }));

    await useSignaturesStore.getState().recordPaperSignature(paper);
    expect(api.recordPaperSignature).toHaveBeenCalledTimes(1);
    expect(api.getSubjectSignatures).not.toHaveBeenCalled();
  });
});

describe('signature outcomes', () => {
  it('reads refusal names and errors', () => {
    expect(signatureRefusalCode('NotYourTurn')).toBe('not_your_turn');
    expect(signatureRefusalCode('ArtifactMismatch')).toBe('artifact_changed');
    expect(signatureRefusalCode('SomethingNew')).toBe('refused');
    expect(signatureOutcomeOfError(new ApiError({ kind: 'http', status: 403, code: 'signature_refused' }))).toBe('refused');
    expect(signatureOutcomeOfError(new V4FailureError({ Status: 'failure' }))).toBe('refused');
    expect(signatureOutcomeOfError(new Error('boom'))).toBe('failed');
  });

  it('forgets everything on sign-out', async () => {
    jest.mocked(api.getMyPendingSignatures).mockResolvedValueOnce(ok([pendingRow()]));
    await useSignaturesStore.getState().fetchPending();
    await reset();
    expect(useSignaturesStore.getState()).toMatchObject({ availability: 'unknown', pending: [], stepsById: {}, pointsByKey: {} });
  });
});
