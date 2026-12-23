import '../../calls/__tests__/test-setup';

import { featureFlagsStore, useAuthStore } from '@resgrid/auth';
import { getActiveVariant } from '@resgrid/config';
import { useCalOesMarsStore, useOperationsStore, useSignaturesStore } from '@resgrid/data';
import { useDepartmentConfigStore } from '@resgrid/features/department-config';
import {
  type Deployment,
  DeploymentFinanceMode,
  type Expense,
  type SignaturePointData,
  SignatureSubjectKind,
  type SubjectSignaturesData,
  type TimeEntry,
  type TimeReport,
  TimeReportScope,
  TimeReportStatus,
  TimeSubjectType,
} from '@resgrid/models';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { router, usePreventRemove } from 'expo-router';
import React from 'react';

import { activateVariant, hidden } from '../../calls/__tests__/test-utils';
import { setOtherDayDepartment } from '../../department-config/__tests__/other-day-zone';
import { ExpensesPanel } from '../components/expenses-panel';
import { useTimeWorkspace } from '../hooks/use-time-workspace';
import { resolveOperationsCapabilities } from '../lib/operations-capabilities';
import { applyToCrew, availableScopes, defaultScope, endLocalFor, entryHours, operationsErrorKey, reportForScope, scopeSubjects, sumHours, validateEntries } from '../lib/time';
import { operationsDeployment } from '../routes';
import OperationsDeploymentScreen from '../screens/operations-deployment';
import OperationsListScreen from '../screens/operations-list';

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(async () => ({ canceled: false, assets: [{ base64: 'AAA', mimeType: 'image/jpeg' }] })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
}));

const entry = (subjectType: number, id: string, extra: Partial<TimeEntry> = {}): TimeEntry => ({
  Id: `e-${id}`,
  SubjectType: subjectType,
  DeploymentPersonnelId: subjectType === TimeSubjectType.Personnel ? id : null,
  DeploymentUnitId: subjectType === TimeSubjectType.Unit ? id : null,
  DeploymentEquipmentId: null,
  EntryType: 0,
  StartLocal: '2026-10-31T08:00',
  EndLocal: '2026-10-31T18:00',
  PaidBreakMinutes: 0,
  UnpaidBreakMinutes: 30,
  AgencySuppliedMeals: false,
  AgencySuppliedAccommodation: false,
  SortOrder: 0,
  ...extra,
});

const deployment = (extra: Partial<Deployment> = {}): Deployment => ({
  Id: 'd1',
  Name: 'Ridge Fire strike team',
  Status: 2,
  FinanceMode: DeploymentFinanceMode.CostRecovery,
  IncidentNumber: 'CA-1',
  Units: [{ Id: 'du1', UnitId: 41, UnitName: 'Engine 41', IsActive: true }],
  Personnel: [
    { Id: 'dp1', UserId: 'u1', Name: 'Pat Boss', DeploymentUnitId: 'du1', IsActive: true },
    { Id: 'dp2', UserId: 'u2', Name: 'Sam Crew', DeploymentUnitId: 'du1', IsActive: true },
  ],
  Equipment: [],
  TimeAccess: { CanManage: false, CanApprove: true, PersonnelId: 'dp1', CrewUnitIds: ['du1'], WritableSubjectIds: ['du1', 'dp1', 'dp2'] },
  ...extra,
});

const report = (extra: Partial<TimeReport> = {}): TimeReport => ({
  Id: 'tr1',
  DeploymentId: 'd1',
  ReportNumber: 3,
  ReportDate: '2026-10-31T00:00:00',
  Scope: TimeReportScope.Crew,
  DeploymentUnitId: 'du1',
  CanAct: true,
  Status: TimeReportStatus.Draft,
  Entries: [entry(TimeSubjectType.Unit, 'du1'), entry(TimeSubjectType.Personnel, 'dp1', { SortOrder: 1 })],
  ...extra,
});

const OTHER_DAY_REPORTS = [report({ Id: 'tr9', ReportDate: '2026-10-01T00:00:00' })];

describe('time helpers', () => {
  it('computes hours across midnight and flags overlaps', () => {
    expect(endLocalFor('2026-10-31T20:00', '06:00')).toBe('2026-11-01T06:00');
    expect(entryHours(entry(TimeSubjectType.Unit, 'du1'))).toBe(9.5);
    expect(sumHours([entry(TimeSubjectType.Unit, 'du1'), entry(TimeSubjectType.Personnel, 'dp1')])).toBe(19);
    const overlapping = [entry(TimeSubjectType.Personnel, 'dp1'), entry(TimeSubjectType.Personnel, 'dp1', { StartLocal: '2026-10-31T12:00', EndLocal: '2026-10-31T20:00' })];
    expect(validateEntries(overlapping).map((issue) => issue.code)).toEqual(['overlap']);
  });

  it('offers the scopes TimeAccess grants and opens the crew report the person is seated on', () => {
    const d = deployment();
    expect(availableScopes(d)).toEqual([
      { kind: 'crew', unitId: 'du1' },
      { kind: 'individual', personnelId: 'dp1' },
    ]);
    expect(defaultScope(d, null)).toEqual({ kind: 'crew', unitId: 'du1' });
    expect(scopeSubjects(d, { kind: 'crew', unitId: 'du1' }).map((subject) => subject.id)).toEqual(['du1', 'dp1', 'dp2']);
    expect(reportForScope([report()], '2026-10-31', { kind: 'crew', unitId: 'du1' })?.Id).toBe('tr1');
  });

  it('applies one row to the crew on the same entry type', () => {
    const rows = [entry(TimeSubjectType.Unit, 'du1', { StartLocal: '2026-10-31T07:00' }), entry(TimeSubjectType.Personnel, 'dp2')];
    expect(applyToCrew(rows, 0, () => true)[1].StartLocal).toBe('2026-10-31T07:00');
  });

  it('maps data errors to operations error keys', () => {
    expect(operationsErrorKey({ code: 'forbidden', messageKey: '' })).toBe('denied');
    expect(operationsErrorKey({ code: 'rejected', messageKey: '', problemType: 'protected_data_required' })).toBe('locked');
    expect(operationsErrorKey({ code: 'network', messageKey: '' })).toBe('retry');
    expect(operationsDeployment('a/b')).toBeNull();
  });

  it('derives what each app may do from its capabilities (no per-app fork)', () => {
    const caps = (id: Parameters<typeof activateVariant>[0]) => {
      activateVariant(id);

      return resolveOperationsCapabilities(getActiveVariant().capabilities);
    };

    expect(caps('responder')).toEqual({ editTime: true, recordUsage: true, recordExpenses: true, approveTime: true, draftF42: true, usesActiveUnit: false });
    expect(caps('unit')).toEqual({ editTime: true, recordUsage: true, recordExpenses: true, approveTime: false, draftF42: true, usesActiveUnit: true });
    expect(caps('ic')).toEqual({ editTime: true, recordUsage: false, recordExpenses: false, approveTime: true, draftF42: true, usesActiveUnit: false });
    expect(caps('dispatch')).toEqual({ editTime: false, recordUsage: false, recordExpenses: false, approveTime: false, draftF42: false, usesActiveUnit: false });
  });
});

describe('operations screens', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 9, 31, 9, 0, 0));
    activateVariant('responder');
    featureFlagsStore.setState({ flags: { 'Operations.Deployments': { enabled: true } }, isLoaded: true });
    useAuthStore.setState({ userId: 'u1' });
    (router.push as jest.Mock).mockClear();
    useOperationsStore.setState({
      access: { Enabled: true, CanManage: false, CanApproveTimeReports: true, ContractorBilling: false },
      costAccess: { Enabled: true, CanViewInternalCosts: false, CanRecordUsage: true },
      deployments: [deployment()],
      deploymentsById: { d1: deployment() },
      timeReportsByDeployment: { d1: [report()] },
      expensesByDeployment: { d1: [] },
      queuedTimeEntries: {},
      queuedExpenses: {},
      usageByDeployment: { d1: [] },
      loading: {},
      errors: {},
      actionError: null,
      loadAccess: jest.fn(async () => undefined),
      loadDeployments: jest.fn(async () => undefined),
      loadDeployment: jest.fn(async () => undefined),
      loadTimeReports: jest.fn(async () => undefined),
      loadExpenses: jest.fn(async () => undefined),
      loadUsage: jest.fn(async () => undefined),
      saveTimeEntries: jest.fn(async () => ({ outcome: 'queued' as const, id: 'w1' })),
      submitTimeReport: jest.fn(async () => true),
      approveTimeReport: jest.fn(async () => true),
      signTimeReport: jest.fn(async () => false),
      addExpense: jest.fn(async () => ({ outcome: 'sent' as const, id: 'x1' })),
      addUsage: jest.fn(async () => true),
      openTimeReport: jest.fn(async () => null),
    });
    useCalOesMarsStore.setState({
      access: null,
      queue: [{ Id: 'w9', DeploymentId: 'd1', RecordType: 1, LocalState: 1, ErrorCount: 0, WarningCount: 1, IsMine: true }],
      validation: null,
      loadAccess: jest.fn(async () => {
        useCalOesMarsStore.setState({ access: { Enabled: true, CanView: true, CanManage: true, CanSubmit: false } });

        return useCalOesMarsStore.getState().access;
      }),
      loadQueue: jest.fn(async () => useCalOesMarsStore.getState().queue),
      draftF42: jest.fn(async () => true),
      validate: jest.fn(async () => true),
    });
  });

  afterEach(async () => {
    await act(() => jest.runOnlyPendingTimers());
    jest.useRealTimers();
  });

  it('lists deployments, switches to all and opens one', async () => {
    useOperationsStore.setState({ deployments: [deployment({ RequestNumber: 'R-7', StartOn: '2026-10-30T08:00:00', EndOn: '2026-11-04T00:00:00' })] });
    await render(<OperationsListScreen />);
    await waitFor(() => expect(useOperationsStore.getState().loadDeployments).toHaveBeenCalledWith(false));
    const card = screen.getByTestId('operations-deployment-d1');
    expect(card).toHaveTextContent(/Ridge Fire strike team/);
    expect(card).toHaveTextContent(/CA-1 · R-7/);
    expect(card).toHaveTextContent(/Oct 30, 2026 – Nov 4, 2026/);
    expect(screen.getByTestId('operations-deployment-status-d1')).toHaveTextContent('operations.status.2');
    await fireEvent.press(screen.getByTestId('operations-filter-all'));
    await waitFor(() => expect(useOperationsStore.getState().loadDeployments).toHaveBeenLastCalledWith(true));
    await fireEvent.press(card);
    expect(router.push).toHaveBeenCalledWith('/operations/d1');
  });

  it('explains an empty open list and switches to all from it', async () => {
    useOperationsStore.setState({ deployments: [] });
    await render(<OperationsListScreen />);
    expect(await screen.findByTestId('operations-empty')).toHaveTextContent(/operations\.empty\.openTitle/);
    expect(screen.getByTestId('operations-empty')).toHaveTextContent(/operations\.empty\.openDescription/);
    await fireEvent.press(screen.getByTestId('operations-empty-show-all'));
    await waitFor(() => expect(useOperationsStore.getState().loadDeployments).toHaveBeenLastCalledWith(true));
    expect(await screen.findByText('operations.empty.allTitle')).toBeTruthy();
    expect(screen.getByText('operations.empty.allDescription')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('operations-empty-refresh'));
    await waitFor(() => expect(useOperationsStore.getState().loadDeployments).toHaveBeenCalledTimes(3));
  });

  it('tells a manager what lands in an empty department list', async () => {
    useOperationsStore.setState({ deployments: [], access: { Enabled: true, CanManage: true, CanApproveTimeReports: true, ContractorBilling: false } });
    await render(<OperationsListScreen />);
    await fireEvent.press(screen.getByTestId('operations-filter-all'));
    expect(await screen.findByText('operations.empty.allDescriptionManager')).toBeTruthy();
  });

  it('offers a retry when the first load fails, and keeps a cached list under an inline error', async () => {
    useOperationsStore.setState({ deployments: [], errors: { deployments: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<OperationsListScreen />);
    expect(screen.getByTestId('operations-error')).toHaveTextContent(/operations\.loadFailed/);
    expect(screen.getByTestId('operations-error')).toHaveTextContent(/operations\.errors\.retry/);
    await fireEvent.press(screen.getByTestId('operations-retry'));
    await waitFor(() => expect(useOperationsStore.getState().loadDeployments).toHaveBeenCalledTimes(2));

    await act(() => useOperationsStore.setState({ deployments: [deployment()] }));
    expect(screen.queryByTestId('operations-error')).toBeNull();
    expect(screen.getByTestId('operations-error-inline')).toHaveTextContent('operations.errors.retry');
    expect(screen.getByTestId('operations-deployment-d1')).toBeTruthy();
  });

  it('shows the disabled state when the department has deployments off', async () => {
    featureFlagsStore.setState({ flags: { 'Operations.Deployments': { enabled: false } }, isLoaded: true });
    await render(<OperationsListScreen />);
    expect(screen.getByTestId('operations-disabled')).toBeTruthy();
  });

  it('shows the disabled state when the server answers that deployments are off', async () => {
    useOperationsStore.setState({ access: { Enabled: false, CanManage: false, CanApproveTimeReports: false, ContractorBilling: false } });
    await render(<OperationsListScreen />);
    expect(screen.getByTestId('operations-access-disabled')).toBeTruthy();
    expect(screen.queryByTestId('operations-filter-open')).toBeNull();
  });

  it('opens the crew report for the day, edits it and saves through the outbox', async () => {
    await render(<OperationsDeploymentScreen deploymentId="d1" />);
    await waitFor(() => expect(screen.getByTestId('operations-time-report')).toBeTruthy());
    expect(screen.getByTestId('operations-total-hours')).toHaveTextContent('operations.time.total:19');
    expect(screen.getByTestId('operations-save-entries')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('operations-entry-break-1'), '60');
    await fireEvent.press(screen.getByTestId('operations-save-entries'));
    await waitFor(() => expect(useOperationsStore.getState().saveTimeEntries).toHaveBeenCalledWith('d1', expect.objectContaining({ TimeReportId: 'tr1' })));
    const saved = jest.mocked(useOperationsStore.getState().saveTimeEntries).mock.calls[0][1];
    expect(saved.Entries?.[1]).toEqual(expect.objectContaining({ UnpaidBreakMinutes: 60, StartLocal: '2026-10-31T08:00' }));
    expect(saved.Entries?.[1]).not.toHaveProperty('StartTime');
    expect(screen.getByTestId('operations-message')).toHaveTextContent('operations.time.queued');
  });

  it('asks before another day discards unsaved entries, and keeps them when the person stays', async () => {
    await render(<OperationsDeploymentScreen deploymentId="d1" />);
    await waitFor(() => expect(screen.getByTestId('operations-time-report')).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('operations-entry-break-1'), '60');
    await fireEvent.press(screen.getByTestId('operations-day-next'));
    await fireEvent.press(screen.getByTestId('operations-discard-entries-cancel', hidden));
    expect(screen.getByTestId('operations-entry-break-1').props.value).toBe('60');
    await fireEvent.press(screen.getByTestId('operations-day-next'));
    await fireEvent.press(screen.getByTestId('operations-discard-entries-confirm', hidden));
    expect(screen.queryByTestId('operations-entry-break-1')).toBeNull();
  });

  it('asks before Back discards unsaved entries, then replays it', async () => {
    let blocked: Parameters<typeof usePreventRemove>[1];

    jest.mocked(usePreventRemove).mockImplementation((prevent, callback) => {
      blocked = prevent ? callback : undefined;

      return jest.fn();
    });
    await render(<OperationsDeploymentScreen deploymentId="d1" />);
    await waitFor(() => expect(screen.getByTestId('operations-time-report')).toBeTruthy());
    expect(blocked).toBeUndefined();
    await fireEvent.changeText(screen.getByTestId('operations-entry-break-1'), '60');
    const repeat = jest.fn();

    await act(async () => blocked?.({ data: { action: { type: 'GO_BACK' } }, repeat }));
    expect(repeat).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('operations-discard-entries-confirm', hidden));
    expect(repeat).toHaveBeenCalledTimes(1);
  });

  it('shows entries and expenses saved offline after a reload, and holds submitting and signing until they are sent', async () => {
    const { Entries } = report();
    useOperationsStore.setState({
      queuedTimeEntries: { w1: { timeReportId: 'tr1', entries: Entries.map((row) => ({ ...row, UnpaidBreakMinutes: 90 })) } },
      queuedExpenses: { x1: { deploymentId: 'd1', expense: { Id: 'x1', DeploymentId: 'd1', ExpenseDate: '2026-10-31', ExpenseType: 4, Amount: 12.5, PreApproved: false, Billable: false } } },
    });
    await render(<OperationsDeploymentScreen deploymentId="d1" />);
    await waitFor(() => expect(screen.getByTestId('operations-entries-unsent')).toBeTruthy());
    // The report list lands again from the server, still without them.
    await act(() => useOperationsStore.setState({ timeReportsByDeployment: { d1: [report()] } }));
    expect(screen.getByTestId('operations-entry-break-1').props.value).toBe('90');
    expect(screen.getByTestId('operations-submit-report')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('operations-section-expenses'));
    expect(screen.getByTestId('operations-expense-waiting-x1')).toBeTruthy();
    expect(screen.queryByTestId('operations-expense-remove-x1')).toBeNull();
  });

  it('opens on the department’s day', async () => {
    const day = setOtherDayDepartment();
    useOperationsStore.setState({ timeReportsByDeployment: { d1: [report({ ReportDate: `${day}T00:00:00` })] } });
    const { result } = await renderHook(() => useTimeWorkspace(deployment(), [], null));
    expect(result.current.dateKey).toBe(day);
    useDepartmentConfigStore.setState({ config: null });
  });

  it('does not open a started report on a deployment opened while it was being created, and keeps the day while it runs', async () => {
    let created: (value: TimeReport | null) => void = () => undefined;
    useOperationsStore.setState({ openTimeReport: jest.fn(() => new Promise<TimeReport | null>((resolve) => (created = resolve))) });
    const first = deployment();
    const second = deployment({ Id: 'd2' });
    const { result, rerender } = await renderHook(({ current }: { current: Deployment }) => useTimeWorkspace(current, OTHER_DAY_REPORTS, null), { initialProps: { current: first } });
    let starting: Promise<void> = Promise.resolve();
    await act(async () => {
      starting = result.current.start();
    });
    const day = result.current.dateKey;
    await act(() => result.current.selectDay('2026-01-01'));
    expect(result.current.dateKey).toBe(day);
    await rerender({ current: second });
    await act(async () => {
      created(OTHER_DAY_REPORTS[0]);
      await starting;
    });
    expect(result.current.report).toBeNull();
  });

  it('surfaces a refused legal step as a coded error', async () => {
    useOperationsStore.setState({ submitTimeReport: jest.fn(async () => false) });
    await render(<OperationsDeploymentScreen deploymentId="d1" />);
    await waitFor(() => expect(screen.getByTestId('operations-submit-report')).toBeTruthy());
    useOperationsStore.setState({ actionError: { code: 'forbidden', messageKey: 'errors.data.forbidden' } });
    await fireEvent.press(screen.getByTestId('operations-submit-report'));
    await waitFor(() => expect(screen.getByTestId('operations-message')).toHaveTextContent('operations.errors.denied'));
  });

  describe('signatures on a time report (typed signer names retired)', () => {
    const contractorPoint = (extra: Partial<SignaturePointData> = {}): SignaturePointData => ({
      Kind: SignatureSubjectKind.TimeReportContractorSignature,
      SubjectId: 'tr1',
      UseKey: 'time-report-contractor-signature',
      Title: 'DTR 3',
      StatementText: 'I certify this time report.',
      RevisionId: 'r1',
      ArtifactSha256: 'hash-c',
      ContentCode: 'C0D3',
      RequiredLevel: 2,
      CanSign: true,
      CannotSignReason: null,
      SignedByMember: false,
      Signatures: [],
      ...extra,
    });

    const summary = (extra: Partial<SubjectSignaturesData> = {}): SubjectSignaturesData => ({
      Kind: 6,
      SubjectId: 'tr1',
      CurrentRevisionSha256: 'rev-1',
      RemoteAvailable: false,
      SealedDocumentId: null,
      Requests: [],
      Signatures: [],
      PaperAvailable: true,
      PaperAttestations: [],
      ...extra,
    });

    const signPoint = jest.fn(async () => ({ ok: true, code: 'signed' as const }));
    const recordPaperSignature = jest.fn(async () => ({ ok: true, code: 'recorded' as const }));

    beforeEach(() => {
      signPoint.mockClear();
      recordPaperSignature.mockClear();
      useSignaturesStore.setState({
        pointsByKey: { [`${SignatureSubjectKind.TimeReportContractorSignature}:tr1`]: contractorPoint() },
        subjectsByKey: { '6:tr1': summary() },
        loading: {},
        errors: {},
        fetchPoint: jest.fn(async () => contractorPoint()),
        fetchSubjectSignatures: jest.fn(async () => summary()),
        signPoint,
        recordPaperSignature,
      });
    });

    it('signs as crew boss at the contractor signature point, never through the retired typed call', async () => {
      await render(<OperationsDeploymentScreen deploymentId="d1" />);
      await waitFor(() => expect(screen.getByTestId('operations-sign-crew-boss')).toBeTruthy());
      expect(screen.queryByTestId('operations-sign-customer-name', hidden)).toBeNull();

      await fireEvent.press(screen.getByTestId('operations-sign-crew-boss'));
      expect(useSignaturesStore.getState().fetchPoint).toHaveBeenCalledWith(45, 'tr1', { bypassCache: true });
      expect(screen.getByTestId('operations-contractor-signature-step-up-hint', hidden)).toBeTruthy();
      await fireEvent.press(screen.getByTestId('operations-contractor-signature-sign', hidden));

      await waitFor(() => expect(signPoint).toHaveBeenCalledWith(expect.objectContaining({ Kind: 45, SubjectId: 'tr1', ArtifactSha256: 'hash-c' })));
      await waitFor(() => expect(useOperationsStore.getState().loadTimeReports).toHaveBeenCalledWith('d1', { bypassCache: true }));
      expect(useOperationsStore.getState().signTimeReport).not.toHaveBeenCalled();
    });

    it('records the agency signer as signed on paper, bound to the revision shown', async () => {
      await render(<OperationsDeploymentScreen deploymentId="d1" />);
      await waitFor(() => expect(screen.getByTestId('operations-sign-paper')).toBeTruthy());

      await fireEvent.press(screen.getByTestId('operations-sign-paper'));
      expect(screen.getByTestId('operations-paper-signature-record', hidden)).toBeDisabled();
      await fireEvent.changeText(screen.getByTestId('operations-paper-signature-name', hidden), 'Pat Doe');
      expect(screen.getByTestId('operations-paper-signature-attest', hidden)).toHaveTextContent('signatures.paper.attestation:Pat Doe');
      await fireEvent.press(screen.getByTestId('operations-paper-signature-record', hidden));

      await waitFor(() => expect(recordPaperSignature).toHaveBeenCalledWith({ Kind: 6, SubjectId: 'tr1', SignerName: 'Pat Doe', BoundRevisionSha256: 'rev-1' }));
      await waitFor(() => expect(useOperationsStore.getState().loadTimeReports).toHaveBeenCalledWith('d1', { bypassCache: true }));
      expect(useOperationsStore.getState().signTimeReport).not.toHaveBeenCalled();
    });

    it('offers no paper action where the report takes none', async () => {
      useSignaturesStore.setState({ subjectsByKey: { '6:tr1': summary({ PaperAvailable: false }) } });
      await render(<OperationsDeploymentScreen deploymentId="d1" />);
      await waitFor(() => expect(screen.getByTestId('operations-sign-crew-boss')).toBeTruthy());
      expect(screen.queryByTestId('operations-sign-paper')).toBeNull();
    });

    it('labels an agency signer recorded on paper as signed on paper', async () => {
      const attested = { SignatureRecordId: 9, SignerName: 'Alex Crew', Level: 1, Method: 0, SignedOn: '2026-10-31T12:00:00Z', ArtifactSha256: 'rev-1', State: 0 };
      useSignaturesStore.setState({ subjectsByKey: { '6:tr1': summary({ PaperAttestations: [attested] }) } });
      useOperationsStore.setState({ timeReportsByDeployment: { d1: [report({ CustomerSignedOn: '2026-10-31T12:00:00Z', CustomerSignerName: 'Pat Doe' })] } });
      await render(<OperationsDeploymentScreen deploymentId="d1" />);
      await waitFor(() => expect(screen.getByTestId('operations-customer-signature')).toHaveTextContent('operations.sign.customerSignedOnPaper:Pat Doe'));
      expect(screen.queryByTestId('operations-sign-paper')).toBeNull();
    });
  });

  it('gives an approver the submitted queue and approves the opened report', async () => {
    useOperationsStore.setState({ timeReportsByDeployment: { d1: [report({ Status: TimeReportStatus.Submitted, ReportDate: '2026-10-30T00:00:00' })] } });
    await render(<OperationsDeploymentScreen deploymentId="d1" />);
    await waitFor(() => expect(screen.getByTestId('operations-awaiting-tr1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('operations-awaiting-tr1'));
    await waitFor(() => expect(screen.getByTestId('operations-approve-report')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('operations-approve-report'));
    await waitFor(() => expect(useOperationsStore.getState().approveTimeReport).toHaveBeenCalledWith('tr1', 'd1'));
  });

  it('shows usage, expenses and the F-42 sections only where the app and the server allow them', async () => {
    await render(<OperationsDeploymentScreen deploymentId="d1" />);
    await waitFor(() => expect(screen.getByTestId('operations-section-mars')).toBeTruthy());
    expect(screen.getByTestId('operations-section-usage')).toBeTruthy();
    expect(screen.getByTestId('operations-section-expenses')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('operations-section-mars'));
    await fireEvent.press(screen.getByTestId('operations-mars-draft'));
    expect(useCalOesMarsStore.getState().draftF42).toHaveBeenCalledWith('d1');
    await fireEvent.press(screen.getByTestId('operations-section-usage'));
    await fireEvent.changeText(screen.getByTestId('operations-usage-engine'), '4.5');
    await fireEvent.press(screen.getByTestId('operations-usage-add'));
    await waitFor(() => expect(useOperationsStore.getState().addUsage).toHaveBeenCalledWith(expect.objectContaining({ DeploymentId: 'd1', UnitId: 41, EngineHours: 4.5 })));
  });

  it('is read-only in Dispatch: no start, no usage, no F-42', async () => {
    activateVariant('dispatch');
    useOperationsStore.setState({ timeReportsByDeployment: { d1: [] } });
    await render(<OperationsDeploymentScreen deploymentId="d1" />);
    await waitFor(() => expect(screen.getByTestId('operations-no-report')).toBeTruthy());
    expect(screen.queryByTestId('operations-start-report')).toBeNull();
    expect(screen.queryByTestId('operations-section-usage')).toBeNull();
    expect(screen.queryByTestId('operations-section-mars')).toBeNull();
  });
});

describe('ExpensesPanel', () => {
  const expense = (Id: string, AddedByUserId: string): Expense => ({ Id, DeploymentId: 'd1', ExpenseDate: '2026-10-31', ExpenseType: 4, Amount: 42.5, PreApproved: false, Billable: false, AddedByUserId });

  it('validates the amount, attaches a receipt and reports a queued save', async () => {
    const onAdd = jest.fn(async () => 'queued' as const);
    await render(<ExpensesPanel dateKey="2026-10-31" currency="USD" expenses={[]} reportId="tr1" userId="u1" canManage={false} canAdd busy={false} onAdd={onAdd} onRemove={jest.fn()} />);

    for (const text of ['abc', '1,234']) {
      await fireEvent.changeText(screen.getByTestId('operations-expense-amount'), text);
      await fireEvent.press(screen.getByTestId('operations-expense-save'));
      await waitFor(() => expect(screen.getByTestId('operations-expense-message')).toHaveTextContent('operations.expenses.amountInvalid'));
    }

    expect(onAdd).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('operations-expense-camera'));
    await waitFor(() => expect(screen.getByText('operations.expenses.receiptAttached')).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('operations-expense-amount'), '12,50');
    await fireEvent.press(screen.getByTestId('operations-expense-save'));
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ Amount: 12.5, ReceiptData: 'AAA', TimeReportId: 'tr1', Currency: 'USD' })));
    expect(screen.getByTestId('operations-expense-message')).toHaveTextContent('operations.expenses.queued');
  });

  it('lets a member remove only their own expenses, after confirming', async () => {
    const onRemove = jest.fn(async () => true);
    await render(
      <ExpensesPanel dateKey="2026-10-31" expenses={[expense('x1', 'u1'), expense('x2', 'u2')]} reportId={null} userId="u1" canManage={false} canAdd={false} busy={false} onAdd={jest.fn()} onRemove={onRemove} />
    );
    expect(screen.queryByTestId('operations-expense-remove-x2')).toBeNull();
    await fireEvent.press(screen.getByTestId('operations-expense-remove-x1'));
    expect(onRemove).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('operations-expense-confirm-remove-x1'));
    expect(onRemove).toHaveBeenCalledWith('x1');
  });
});
