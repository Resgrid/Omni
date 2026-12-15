import '../../calls/__tests__/test-setup';

import * as api from '@resgrid/api';
import { ApiError, createApiContext, createHttpClient } from '@resgrid/api';
import { type DataStepUpRequirement, setDataApiContext, setDataStepUp, useSignaturesStore } from '@resgrid/data';
import { type PendingSignatureData, SignatureLevel, type SignaturePointData, SignatureRequestStatus, type SignatureStepData, type SubjectSignaturesData } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import React from 'react';

import { activateVariant, hidden } from '../../calls/__tests__/test-utils';
import { PaperSignatureSheet } from '../components/paper-signature-sheet';
import { SignaturePointSheet } from '../components/signature-point-sheet';
import PendingSignaturesScreen from '../screens/pending-signatures';
import SignatureStepScreen from '../screens/signature-step';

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

const ok = <T,>(Data: T) => ({ Data, Status: 'success' });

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
  Steps: [
    { SignatureRequestSignerId: 6, Order: 1, Role: 0, Kind: 1, StepLabel: 'Crew boss', Name: 'Sam Lead', AnyEligibleMember: false, Level: 1, Status: 3, SignedOn: '2026-12-06T10:00:00Z', IsTurn: false },
    { SignatureRequestSignerId: 7, Order: 2, Role: 1, Kind: 1, StepLabel: 'Supervisor approval', Name: 'Alex Crew', AnyEligibleMember: false, Level: 1, Status: 0, SignedOn: null, IsTurn: true },
  ],
  ...overrides,
});

const point = (overrides: Partial<SignaturePointData> = {}): SignaturePointData => ({
  Kind: 42,
  SubjectId: 'wo-3',
  UseKey: 'work-order-spend-approval',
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

const subject = (overrides: Partial<SubjectSignaturesData> = {}): SubjectSignaturesData => ({
  Kind: 6,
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

const stepUpRequirement: DataStepUpRequirement = { area: 'signatures', required: true, allowedMethods: ['mfa'], usableMethods: ['mfa'], mfaMethods: ['totp'], windowMinutes: 15, canComplete: true };
const problemStepUp = () => new ApiError({ kind: 'http', status: 403, problemType: 'step_up_required', data: { type: 'step_up_required', area: 'signatures' } });
const requestStepUp = jest.fn<Promise<boolean>, [DataStepUpRequirement, { interactive?: boolean }?]>();

beforeEach(async () => {
  jest.clearAllMocks();
  activateVariant('responder');
  useToastStore.getState().clearToasts();
  // The API functions are mocked: this context never sends a request.
  setDataApiContext(createApiContext({ http: createHttpClient({ getBaseUrl: () => 'https://api.test/api/v4', getAccessToken: () => null, refreshAccessToken: async () => false }) }));
  setDataStepUp({
    requirementOf: (error) => (error instanceof ApiError && error.problemType === 'step_up_required' ? stepUpRequirement : null),
    request: requestStepUp,
    onVerified: () => () => undefined,
  });
  await defaultResetRegistry.getStoreResets().get('data.signatures')?.('logout');
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: '41' });
  jest.mocked(api.getSubjectSignatures).mockResolvedValue(ok(subject()));
});

describe('Signatures to sign', () => {
  it('lists the steps waiting for the member, marks the ones that need a step-up, and opens a request', async () => {
    jest.mocked(api.getMyPendingSignatures).mockResolvedValueOnce(ok([pendingRow(), pendingRow({ SignatureRequestId: 42, SignatureRequestSignerId: 8, RequiredLevel: SignatureLevel.StepUp, Title: 'Spend approval' })]));
    await useSignaturesStore.getState().fetchPending();
    await render(<PendingSignaturesScreen />);

    expect(screen.getByTestId('signatures-total')).toHaveTextContent('signatures.total:2');
    expect(screen.getByTestId('signature-pending-41')).toHaveTextContent(/Contractor time report, week 48/);
    expect(screen.queryByTestId('signature-pending-verify-41')).toBeNull();
    expect(screen.getByTestId('signature-pending-verify-42')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('signature-pending-41'));
    expect(router.push).toHaveBeenCalledWith('/signatures/41');
  });

  it('says when there is nothing to sign', async () => {
    jest.mocked(api.getMyPendingSignatures).mockResolvedValueOnce(ok([]));
    await useSignaturesStore.getState().fetchPending();
    await render(<PendingSignaturesScreen />);
    expect(screen.getByTestId('signatures-empty')).toBeTruthy();
  });

  it('says signing in the app is not available on a server without the Signatures API', async () => {
    jest.mocked(api.getMyPendingSignatures).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 404 }));
    await useSignaturesStore.getState().fetchPending();
    await render(<PendingSignaturesScreen />);
    expect(screen.getByTestId('signatures-unavailable')).toBeTruthy();
  });
});

describe('A signature request', () => {
  it('shows what is signed, the content code, every step and the sealed copy note', async () => {
    jest.mocked(api.getSignatureStep).mockResolvedValue(ok(stepView()));
    jest.mocked(api.getSubjectSignatures).mockResolvedValue(ok(subject({ SealedDocumentId: 12 })));
    await render(<SignatureStepScreen />);

    await waitFor(() => expect(screen.getByTestId('signature-statement')).toHaveTextContent(/I approve this time report\./));
    expect(screen.getByTestId('signature-content-code')).toHaveTextContent(/signatures\.content_code:K7Q2-M9/);
    expect(screen.getByTestId('signature-level')).toHaveTextContent('signatures.your_level:signatures.level.attest');
    expect(screen.getByTestId('signature-step-7')).toHaveTextContent(/signatures\.turn/);
    expect(screen.queryByTestId('signature-step-up-hint')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('signatures-sealed-note')).toHaveTextContent(/signatures\.sealed\.verify:\/verify\/seal/));
  });

  it('signs the member’s step', async () => {
    jest.mocked(api.getSignatureStep).mockResolvedValue(ok(stepView()));
    jest.mocked(api.getMyPendingSignatures).mockResolvedValue(ok([]));
    jest.mocked(api.signStep).mockResolvedValueOnce(ok({ Succeeded: true, Refusal: 'None', SignatureRequestId: 41, RequestStatus: 3, SignatureRecordId: 900 }));
    await render(<SignatureStepScreen />);
    await waitFor(() => expect(screen.getByTestId('signature-sign')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('signature-sign'));

    await waitFor(() => expect(screen.getByTestId('signature-outcome')).toHaveTextContent('signatures.outcome.signed'));
    expect(api.signStep).toHaveBeenCalledWith(expect.anything(), { SignatureRequestId: 41, SignatureRequestSignerId: 7 });
    expect(requestStepUp).not.toHaveBeenCalled();
  });

  it('declines with the reason the member gives', async () => {
    jest.mocked(api.getSignatureStep).mockResolvedValue(ok(stepView()));
    jest.mocked(api.getMyPendingSignatures).mockResolvedValue(ok([]));
    jest.mocked(api.declineStep).mockResolvedValueOnce(ok({ Succeeded: true, Refusal: 'None', SignatureRequestId: 41, RequestStatus: 4, SignatureRecordId: null }));
    await render(<SignatureStepScreen />);
    await waitFor(() => expect(screen.getByTestId('signature-decline')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('signature-decline'));
    await fireEvent.changeText(screen.getByTestId('signature-decline-reason'), 'Hours do not match the log');
    await fireEvent.press(screen.getByTestId('signature-decline-confirm'));

    await waitFor(() => expect(screen.getByTestId('signature-outcome')).toHaveTextContent('signatures.outcome.declined'));
    expect(api.declineStep).toHaveBeenCalledWith(expect.anything(), { SignatureRequestId: 41, SignatureRequestSignerId: 7, Reason: 'Hours do not match the log' });
    expect(api.signStep).not.toHaveBeenCalled();
  });

  it('at level 2, says a step-up comes first, opens it on the refusal and signs once the member verifies', async () => {
    jest.mocked(api.getSignatureStep).mockResolvedValue(ok(stepView({ MyLevel: SignatureLevel.StepUp })));
    jest.mocked(api.getMyPendingSignatures).mockResolvedValue(ok([]));
    jest.mocked(api.signStep).mockRejectedValueOnce(problemStepUp());
    jest.mocked(api.signStep).mockResolvedValueOnce(ok({ Succeeded: true, Refusal: 'None', SignatureRequestId: 41, RequestStatus: 3, SignatureRecordId: 901 }));
    requestStepUp.mockResolvedValueOnce(true);
    await render(<SignatureStepScreen />);
    await waitFor(() => expect(screen.getByTestId('signature-step-up-hint')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('signature-sign'));

    await waitFor(() => expect(screen.getByTestId('signature-outcome')).toHaveTextContent('signatures.outcome.signed'));
    expect(requestStepUp.mock.calls[0]?.[0]).toEqual(stepUpRequirement);
    expect(api.signStep).toHaveBeenCalledTimes(2);
  });

  it('at level 2, signs nothing when the member closes the step-up', async () => {
    jest.mocked(api.getSignatureStep).mockResolvedValue(ok(stepView({ MyLevel: SignatureLevel.StepUp })));
    jest.mocked(api.signStep).mockRejectedValueOnce(problemStepUp());
    requestStepUp.mockResolvedValueOnce(false);
    await render(<SignatureStepScreen />);
    await waitFor(() => expect(screen.getByTestId('signature-sign')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('signature-sign'));

    await waitFor(() => expect(screen.getByTestId('signature-outcome')).toHaveTextContent('signatures.outcome.step_up_cancelled'));
    expect(api.signStep).toHaveBeenCalledTimes(1);
  });

  it('shows the server’s refusals as readable messages', async () => {
    jest.mocked(api.getSignatureStep).mockResolvedValue(ok(stepView()));
    jest.mocked(api.getMyPendingSignatures).mockResolvedValue(ok([]));
    jest.mocked(api.signStep).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 400, data: { Data: { Succeeded: false, Refusal: 'PasskeyRequired' } } }));
    await render(<SignatureStepScreen />);
    await waitFor(() => expect(screen.getByTestId('signature-sign')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('signature-sign'));
    await waitFor(() => expect(screen.getByTestId('signature-outcome')).toHaveTextContent('signatures.outcome.passkey_required'));

    jest.mocked(api.signStep).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 409, data: { Data: { Succeeded: false, Refusal: 'RevisionChanged' } } }));
    await fireEvent.press(screen.getByTestId('signature-sign'));
    await waitFor(() => expect(screen.getByTestId('signature-outcome')).toHaveTextContent('signatures.outcome.artifact_changed'));
  });

  it('says why the member cannot sign, with no sign or decline', async () => {
    jest.mocked(api.getSignatureStep).mockResolvedValue(ok(stepView({ CanSign: false, Blocked: 'NotYourTurn' })));
    await render(<SignatureStepScreen />);

    await waitFor(() => expect(screen.getByTestId('signature-blocked')).toHaveTextContent('signatures.blocked.not_your_turn'));
    expect(screen.queryByTestId('signature-sign')).toBeNull();
    expect(screen.queryByTestId('signature-decline')).toBeNull();
  });
});

describe('SignaturePointSheet', () => {
  it('reads the point when it opens and signs at level 2 through the step-up on SignPoint’s `{ error }` refusal', async () => {
    const onSigned = jest.fn();
    jest.mocked(api.getSignaturePoint).mockResolvedValue(ok(point()));
    jest.mocked(api.signPoint).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 403, code: 'step_up_required', data: { error: 'step_up_required' } }));
    jest.mocked(api.signPoint).mockResolvedValueOnce(ok(point({ SignedByMember: true, CanSign: false })));
    requestStepUp.mockResolvedValueOnce(true);
    await render(<SignaturePointSheet kind={42} subjectId="wo-3" isOpen onClose={jest.fn()} onSigned={onSigned} />);

    await waitFor(() => expect(screen.getByTestId('signature-point-sheet-statement', hidden)).toHaveTextContent('I approve this spend.'));
    expect(api.getSignaturePoint).toHaveBeenCalledWith(expect.anything(), { kind: 42, subjectId: 'wo-3' });
    expect(screen.getByTestId('signature-point-sheet-code', hidden)).toHaveTextContent(/signatures\.content_code:P4X1/);
    expect(screen.getByTestId('signature-point-sheet-step-up-hint', hidden)).toBeTruthy();

    jest.mocked(api.getSignaturePoint).mockResolvedValue(ok(point({ SignedByMember: true, CanSign: false })));
    await fireEvent.press(screen.getByTestId('signature-point-sheet-sign', hidden));

    await waitFor(() => expect(onSigned).toHaveBeenCalledWith(expect.objectContaining({ SignedByMember: true })));
    expect(api.signPoint).toHaveBeenCalledTimes(2);
    expect(api.signPoint).toHaveBeenLastCalledWith(expect.anything(), { Kind: 42, SubjectId: 'wo-3', ArtifactSha256: 'hash-p' });
    expect(requestStepUp.mock.calls[0]?.[0]).toMatchObject({ area: 'signatures' });
    expect(screen.getByTestId('signature-point-sheet-signed', hidden)).toBeTruthy();
  });

  it('says there is nothing to sign when the subject has no point for this member', async () => {
    jest.mocked(api.getSignaturePoint).mockRejectedValue(new ApiError({ kind: 'http', status: 404 }));
    await render(<SignaturePointSheet kind={42} subjectId="wo-9" isOpen onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByTestId('signature-point-sheet-none', hidden)).toBeTruthy());
  });

  it('says the point could not be loaded (offline, 5xx, 403) with a retry, never a spinner that never ends', async () => {
    jest.mocked(api.getSignaturePoint).mockRejectedValueOnce(new ApiError({ kind: 'network', message: 'Network error' }));
    await render(<SignaturePointSheet kind={42} subjectId="wo-5" isOpen onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByTestId('signature-point-sheet-failed', hidden)).toHaveTextContent(/signatures\.sheet_load_failed/));
    expect(screen.queryByTestId('signature-point-sheet-loading', hidden)).toBeNull();

    jest.mocked(api.getSignaturePoint).mockResolvedValueOnce(ok(point({ SubjectId: 'wo-5' })));
    await fireEvent.press(screen.getByTestId('signature-point-sheet-failed-retry', hidden));
    await waitFor(() => expect(screen.getByTestId('signature-point-sheet-statement', hidden)).toBeTruthy());
    expect(screen.queryByTestId('signature-point-sheet-failed', hidden)).toBeNull();
  });

  it('shows why the member cannot sign, as the server says', async () => {
    jest.mocked(api.getSignaturePoint).mockResolvedValue(ok(point({ CanSign: false, CannotSignReason: 'Only the work order lead approves spend.' })));
    await render(<SignaturePointSheet kind={42} subjectId="wo-3" isOpen onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByTestId('signature-point-sheet-cannot', hidden)).toHaveTextContent('Only the work order lead approves spend.'));
    expect(screen.queryByTestId('signature-point-sheet-sign', hidden)).toBeNull();
  });
});

describe('PaperSignatureSheet', () => {
  it('records the name as the member’s attestation, bound to the revision shown', async () => {
    const onRecorded = jest.fn();
    jest.mocked(api.recordPaperSignature).mockResolvedValueOnce(ok({ Succeeded: true, Error: null, SignatureRecordId: 77 }));
    await render(<PaperSignatureSheet kind={6} subjectId="tr-9" isOpen onClose={jest.fn()} onRecorded={onRecorded} />);

    await waitFor(() => expect(screen.getByTestId('paper-signature-sheet-record', hidden)).toBeDisabled());
    await fireEvent.changeText(screen.getByTestId('paper-signature-sheet-name', hidden), 'Pat Doe');
    expect(screen.getByTestId('paper-signature-sheet-attest', hidden)).toHaveTextContent('signatures.paper.attestation:Pat Doe');
    await fireEvent.press(screen.getByTestId('paper-signature-sheet-record', hidden));

    await waitFor(() => expect(onRecorded).toHaveBeenCalled());
    expect(api.recordPaperSignature).toHaveBeenCalledWith(expect.anything(), { Kind: 6, SubjectId: 'tr-9', SignerName: 'Pat Doe', BoundRevisionSha256: 'rev-1' });
    expect(screen.getByTestId('paper-signature-sheet-outcome', hidden)).toHaveTextContent('signatures.outcome.recorded');
  });

  it('says the item could not be loaded (offline, 5xx, 403) with a retry, never a spinner that never ends', async () => {
    jest.mocked(api.getSubjectSignatures).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 503 }));
    await render(<PaperSignatureSheet kind={6} subjectId="tr-7" isOpen onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByTestId('paper-signature-sheet-failed', hidden)).toHaveTextContent(/signatures\.sheet_load_failed/));
    expect(screen.queryByTestId('paper-signature-sheet-loading', hidden)).toBeNull();

    await fireEvent.press(screen.getByTestId('paper-signature-sheet-failed-retry', hidden));
    await waitFor(() => expect(screen.getByTestId('paper-signature-sheet-name', hidden)).toBeTruthy());
    expect(screen.queryByTestId('paper-signature-sheet-failed', hidden)).toBeNull();
  });

  it('shows the attestation that stands instead of the form, and says when the item takes none', async () => {
    const attested = { SignatureRecordId: 9, SignerName: 'Alex Crew', Level: 1, Method: 0, SignedOn: '2026-12-07T10:00:00Z', ArtifactSha256: 'rev-1', State: 0 };
    jest.mocked(api.getSubjectSignatures).mockResolvedValue(ok(subject({ PaperAttestations: [attested] })));
    const view = await render(<PaperSignatureSheet kind={6} subjectId="tr-9" isOpen onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByTestId('paper-signature-sheet-recorded', hidden)).toHaveTextContent(/signatures\.paper\.recorded_by:Alex Crew/));
    expect(screen.queryByTestId('paper-signature-sheet-name', hidden)).toBeNull();

    jest.mocked(api.getSubjectSignatures).mockResolvedValue(ok(subject({ SubjectId: 'tr-10', PaperAvailable: false })));
    await act(async () => view.rerender(<PaperSignatureSheet kind={6} subjectId="tr-10" isOpen onClose={jest.fn()} />));
    await waitFor(() => expect(screen.getByTestId('paper-signature-sheet-unavailable', hidden)).toHaveTextContent('signatures.outcome.paper_unavailable'));
  });
});
