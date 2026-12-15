// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { useNetInfo } from '@react-native-community/netinfo';
import { featureFlagsStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { type ShiftLogCommand, type ShiftLogEntryDraft, useShiftLogsStore, type WriteResult } from '@resgrid/data';
import { type ShiftLogDetail, type ShiftLogModuleAccess, type ShiftLogPermissions, ShiftLogState, type ShiftLogSummary } from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import { shiftLogsVisibility } from '../hooks/use-shift-logs-visibility';
import { digestLineRoute, digestSourceKey, shiftLogErrorCode } from '../lib/shift-log-format';
import { shiftLogRoutes } from '../routes';
import MyCrewLogsScreen from '../screens/my-crew-logs';
import ShiftLogDetailScreen from '../screens/shift-log-detail';

const mockReveal = jest.fn(async () => undefined);

jest.mock('@resgrid/features/data-protection', () => ({
  ...jest.requireActual('@resgrid/features/data-protection'),
  useProtectedReveal: () => ({ isRevealed: false, isRequesting: false, reveal: () => mockReveal(), conceal: jest.fn() }),
}));

const FLAGS = { 'Workforce.Pro': { enabled: true }, 'Workforce.ShiftLog': { enabled: true } };

const summary = (overrides: Partial<ShiftLogSummary> = {}): ShiftLogSummary => ({
  Id: 'l1',
  RecordId: 'rec1',
  RecordNumber: 'SL-2026-0001',
  AnchorId: 'a1',
  AnchorKind: 1,
  GroupId: 4,
  GroupName: 'Station 4',
  ShiftName: 'A shift',
  WindowStartUtc: '2026-11-28T07:00:00',
  WindowEndUtc: '2026-11-29T07:00:00',
  State: ShiftLogState.Open,
  IsCurrent: true,
  CrewCount: 3,
  Revision: 1,
  ...overrides,
});

const can = (overrides: Partial<ShiftLogPermissions> = {}): ShiftLogPermissions => ({
  CanAddEntry: false,
  CanEditSummary: false,
  CanSignHandover: false,
  CanAcknowledge: false,
  CanFinalize: false,
  CanReopen: false,
  ...overrides,
});

const detail = (overrides: Partial<ShiftLogDetail> = {}): ShiftLogDetail => ({
  Log: summary(),
  CrewUserIds: ['user-a', 'user-b'],
  Names: { 'user-a': 'Alex Crew', 'user-b': 'Sam Lead' },
  Entries: [{ RowKey: 'e1', TimeUtc: '2026-11-28T09:00:00', Category: 'equipment', CategoryLabel: 'Equipment', Text: 'Hose 3 replaced', TextWithheld: false, AuthorUserId: 'user-a', AuthorName: 'Alex Crew' }],
  HandoverSummary: 'Hydrant 12 leaking',
  SummaryWithheld: false,
  Activity: {
    RecordId: 'rec1',
    Kind: 'shift-log.activity',
    Frozen: false,
    WindowStartUtc: '2026-11-28T07:00:00',
    WindowEndUtc: '2026-11-29T07:00:00',
    ComputedOn: '2026-11-28T10:00:00',
    Sections: [
      { Source: 'calls', Count: 7, Unavailable: false, Lines: [{ Source: 'calls', Id: '991', Label: 'C-2026-991 Structure fire', Time: '2026-11-28T08:00:00', Path: '/User/Dispatch/ViewCall?callId=991' }] },
      { Source: 'training-sessions', Count: 1, Unavailable: false, Lines: [{ Source: 'training-sessions', Id: '5', Label: 'Pump ops', Path: '/User/LmsClasses/Session/5' }] },
      { Source: 'inventory-usage', Count: 0, Unavailable: true, Lines: [] },
    ],
  },
  Categories: [
    { Key: 'general', Value: 'General' },
    { Key: 'equipment', Value: 'Equipment' },
  ],
  Can: can({ CanAddEntry: true, CanEditSummary: true, CanSignHandover: true }),
  RecordRowVersion: 3,
  ...overrides,
});

const access = (overrides: Partial<ShiftLogModuleAccess> = {}): ShiftLogModuleAccess => ({
  Offered: true,
  Writable: true,
  ReadOnly: false,
  InDunningGrace: false,
  HoldsSeat: true,
  IsDepartmentAdmin: false,
  IsManager: false,
  ...overrides,
});

const store = {
  fetchAccess: jest.fn(async () => null),
  fetchLogs: jest.fn(async () => undefined),
  fetchLog: jest.fn(async () => null),
  addEntry: jest.fn(async (_logId: string, _draft: ShiftLogEntryDraft): Promise<WriteResult> => ({ outcome: 'queued', id: 'evt-1' })),
  saveSummary: jest.fn(async (_logId: string, _summary: string | null) => true),
  runCommand: jest.fn(async (_logId: string, _command: ShiftLogCommand, _statement?: string | null) => true),
};

const setOnline = (online: boolean) => {
  // SAFETY: the shared test setup mocks useNetInfo; isNetInfoOnline reads only these two fields of the state.
  jest.mocked(useNetInfo).mockReturnValue({ isConnected: online, isInternetReachable: online } as never);
};

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  mockReveal.mockClear();
  jest.mocked(router.push).mockClear();
  jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
  setOnline(true);
  featureFlagsStore.setState({ flags: FLAGS, isLoaded: true });
  useShiftLogsStore.setState({
    ...store,
    availability: 'available',
    access: access(),
    logs: [summary(), summary({ Id: 'l0', IsCurrent: false, State: ShiftLogState.Finalized, RecordNumber: 'SL-2026-0000' })],
    detailsById: { l1: detail() },
    queued: {},
    pendingEntries: {},
    actionError: null,
    loading: {},
    errors: {},
  });
});

afterEach(() => useToastStore.getState().clearToasts());

describe('shift log lib', () => {
  const targets = { calls: true, units: true, checklists: true, tasks: true, workOrders: true, fireWatch: true };

  it('opens each activity line in its module’s screen when the app has one, else on the web', () => {
    expect(digestLineRoute({ Source: 'calls', Id: '991' }, targets)).toBe('/call/991');
    expect(digestLineRoute({ Source: 'units-out-of-service', Id: '12' }, targets)).toBe('/units/12');
    expect(digestLineRoute({ Source: 'unit-status-changes', Id: 's9', Path: '/User/Units/ViewEvents?unitId=12' }, targets)).toBe('/units/12');
    expect(digestLineRoute({ Source: 'checklists-done', Id: 'occ1' }, targets)).toBe('/checklists?occurrenceId=occ1');
    expect(digestLineRoute({ Source: 'tasks-open', Id: 't1' }, targets)).toBe('/tasks/t1');
    expect(digestLineRoute({ Source: 'tasks-open', Id: 't1' }, { ...targets, tasks: false })).toBeNull();
    expect(digestLineRoute({ Source: 'work-orders-closed', Id: 'wo1' }, targets)).toBe('/work-orders/wo1');
    expect(digestLineRoute({ Source: 'training-sessions', Id: '5' }, targets)).toBeNull();
    expect(digestLineRoute({ Source: 'fire-watches', Id: '0f4c7b1e-3333-4333-8333-333333333333' }, targets)).toBe('/fire-watches/0f4c7b1e-3333-4333-8333-333333333333');
    expect(digestLineRoute({ Source: 'impairments', Id: '0f4c7b1e-4444-4444-8444-444444444444' }, targets)).toBe('/fire-watches/impairments/0f4c7b1e-4444-4444-8444-444444444444');
    expect(digestLineRoute({ Source: 'impairments', Id: '0f4c7b1e-4444-4444-8444-444444444444' }, { ...targets, fireWatch: false })).toBeNull();
    expect(digestSourceKey('units-out-of-service')).toBe('shift_logs.source.units_out_of_service');
    expect(digestSourceKey('brand-new')).toBe('shift_logs.source.other');
    // A malformed escape in a server path makes the line unopenable here instead of failing the screen.
    expect(digestLineRoute({ Source: 'unit-status-changes', Id: 's9', Path: '/User/Units/ViewEvents?unitId=%E0%A4%A' }, targets)).toBeNull();
  });

  it('maps refusals to Core codes and builds safe routes', () => {
    expect(shiftLogErrorCode({ code: 'forbidden', status: 403, problemType: 'shift_log_CrewLeadRequired', messageKey: '' })).toBe('CrewLeadRequired');
    expect(shiftLogErrorCode({ code: 'conflict', status: 409, problemType: 'shift_log_LogFinalized', messageKey: '' })).toBe('LogFinalized');
    expect(shiftLogErrorCode({ code: 'rejected', status: 402, messageKey: '' })).toBe('WorkforceProRequired');
    expect(shiftLogErrorCode({ code: 'network', messageKey: '' })).toBe('offline');
    expect(shiftLogRoutes.detail('l-1')).toBe('/shift-logs/l-1');
    expect(shiftLogRoutes.detail('../x')).toBeNull();
  });
});

describe('shift log gating', () => {
  it('decides visibility from the module, both flags and the access answer', () => {
    const base = { hasModule: true, flags: 'enabled' as const, availability: 'available' as const };
    expect(shiftLogsVisibility(base)).toBe('visible');
    expect(shiftLogsVisibility({ ...base, hasModule: false })).toBe('hidden');
    expect(shiftLogsVisibility({ ...base, flags: 'disabled' })).toBe('hidden');
    expect(shiftLogsVisibility({ ...base, availability: 'unknown' })).toBe('loading');
    expect(shiftLogsVisibility({ ...base, availability: 'unavailable' })).toBe('hidden');
    expect(shiftLogsVisibility({ ...base, availability: 'unavailable', rechecking: true })).toBe('loading');
    // A stored "unavailable" waits for the flags (the recheck needs them) instead of sending the member home.
    expect(shiftLogsVisibility({ ...base, flags: 'unknown', availability: 'unavailable' })).toBe('loading');
  });

  it('offers another try when the recheck of a stored "unavailable" fails, instead of sending the member home', async () => {
    store.fetchAccess.mockImplementationOnce(async () => {
      useShiftLogsStore.setState({ errors: { access: { code: 'network', messageKey: 'errors.data.network' } } });

      return null;
    });
    useShiftLogsStore.setState({ availability: 'unavailable' });
    await render(<MyCrewLogsScreen />);

    await waitFor(() => expect(screen.getByTestId('shift-logs-gate-failed')).toBeTruthy());
    expect(screen.queryByTestId('redirect')).toBeNull();

    // Another try is out: the error is cleared when it leaves, and the gate waits for its answer instead of sending the member home.
    store.fetchAccess.mockImplementationOnce(() => {
      useShiftLogsStore.setState({ errors: {}, loading: { access: true } });

      return new Promise<null>(() => undefined);
    });
    await fireEvent.press(screen.getByTestId('shift-logs-gate-failed-retry'));
    await waitFor(() => expect(screen.getByTestId('shift-logs-gate-loading')).toBeTruthy());
    expect(screen.queryByTestId('redirect')).toBeNull();
  });

  it('sends My crew’s log home without Workforce.ShiftLog, reading nothing', async () => {
    featureFlagsStore.setState({ flags: { 'Workforce.Pro': { enabled: true }, 'Workforce.ShiftLog': { enabled: false } }, isLoaded: true });
    await render(<MyCrewLogsScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(store.fetchLogs).not.toHaveBeenCalled();
  });

  it('waits for the first access answer, and offers another try when it failed', async () => {
    useShiftLogsStore.setState({ availability: 'unknown' });
    const { rerender } = await render(<MyCrewLogsScreen />);
    expect(screen.getByTestId('shift-logs-gate-loading')).toBeTruthy();
    await act(() => {
      useShiftLogsStore.setState({ errors: { access: { code: 'network', messageKey: 'errors.data.network' } } });
    });
    await rerender(<MyCrewLogsScreen />);
    expect(screen.getByTestId('shift-logs-gate-failed')).toBeTruthy();
  });
});

describe('MyCrewLogsScreen', () => {
  it('reads the logs, shows current and recent, and opens a log', async () => {
    await render(<MyCrewLogsScreen />);
    await waitFor(() => expect(store.fetchLogs).toHaveBeenCalledWith({ bypassCache: true }));
    expect(screen.getByTestId('shift-logs-current')).toHaveTextContent(/Station 4 · A shift/);
    expect(screen.getByTestId('shift-logs-recent')).toHaveTextContent(/SL-2026-0000/);
    await fireEvent.press(screen.getByTestId('shift-log-row-l1'));
    expect(router.push).toHaveBeenCalledWith('/shift-logs/l1');
  });

  it('shows an empty state with Refresh when the member has no logs', async () => {
    useShiftLogsStore.setState({ logs: [] });
    await render(<MyCrewLogsScreen />);
    expect(screen.getByTestId('shift-logs-empty')).toBeTruthy();
  });

  it('shows progress while an empty list is read again (on focus, a retry)', async () => {
    useShiftLogsStore.setState({ logs: [], loading: { logs: true } });
    await render(<MyCrewLogsScreen />);
    expect(screen.getByTestId('shift-logs-loading')).toBeTruthy();
    expect(screen.queryByTestId('shift-logs-empty')).toBeNull();
  });

  it('says the logs could not be read (with another try) instead of "no logs" when the read failed', async () => {
    useShiftLogsStore.setState({ logs: [], errors: { logs: { code: 'server', status: 503, messageKey: 'errors.data.server' } } });
    await render(<MyCrewLogsScreen />);
    expect(screen.getByTestId('shift-logs-load-failed')).toBeTruthy();
    expect(screen.queryByTestId('shift-logs-empty')).toBeNull();
  });

  it('keeps the logs from before on screen when a refresh fails, and says so with another try', async () => {
    useShiftLogsStore.setState({ errors: { logs: { code: 'server', status: 503, messageKey: 'errors.data.server' } } });
    await render(<MyCrewLogsScreen />);
    expect(screen.getByTestId('shift-logs-refresh-failed')).toHaveTextContent(/shift_logs.load_failed/);
    expect(screen.getByTestId('shift-log-row-l1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('shift-logs-refresh-failed-retry'));
    expect(store.fetchLogs).toHaveBeenCalledWith({ bypassCache: true });
  });
  it('shows the read-only banner after a lapse', async () => {
    useShiftLogsStore.setState({ access: access({ Writable: false, ReadOnly: true }) });
    await render(<MyCrewLogsScreen />);
    expect(screen.getByTestId('shift-logs-read-only')).toBeTruthy();
  });
});

describe('ShiftLogDetailScreen', () => {
  it('shows the window, crew and activity counts; a line opens its screen here or says “on the web”', async () => {
    await render(<ShiftLogDetailScreen logId="l1" />);
    expect(store.fetchLog).toHaveBeenCalledWith('l1', { bypassCache: true });
    expect(screen.getByTestId('shift-log-crew')).toHaveTextContent(/Alex Crew, Sam Lead/);
    expect(screen.getByTestId('shift-log-activity-calls-count')).toHaveTextContent('7');
    expect(screen.getByTestId('shift-log-activity-inventory-usage-count')).toHaveTextContent('shift_logs.digest_unavailable');
    await fireEvent.press(screen.getByTestId('shift-log-line-calls-991'));
    expect(router.push).toHaveBeenCalledWith('/call/991');
    expect(screen.getByTestId('shift-log-line-training-sessions-5')).toHaveTextContent(/shift_logs.open_on_web/);
  });

  it('adds an entry with its category and text', async () => {
    await render(<ShiftLogDetailScreen logId="l1" />);
    await fireEvent.press(screen.getByTestId('shift-log-category-equipment'));
    await fireEvent.changeText(screen.getByTestId('shift-log-entry-text'), 'SCBA 4 out for service');
    await fireEvent.press(screen.getByTestId('shift-log-entry-add'));
    expect(store.addEntry).toHaveBeenCalledWith('l1', { text: 'SCBA 4 out for service', category: 'equipment', timeUtc: null });
    await waitFor(() => expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual(['shift_logs.entry_queued']));
  });

  it('shows an entry waiting to send and withheld text as protected, with the unlock', async () => {
    useShiftLogsStore.setState({
      detailsById: { l1: detail({ Entries: [{ RowKey: 'e2', TimeUtc: '2026-11-28T09:30:00', Category: 'general', Text: null, TextWithheld: true, AuthorName: 'Sam Lead' }] }) },
      queued: { q1: { id: 'q1', logId: 'l1', createdAt: 1, state: 'queued' } },
      pendingEntries: { q1: { logId: 'l1', timeUtc: '2026-11-28T10:00:00.000Z', category: 'general', text: 'Engine 4 refuelled' } },
    });
    await render(<ShiftLogDetailScreen logId="l1" />);
    expect(screen.getByTestId('shift-log-entry-e2-protected')).toBeTruthy();
    expect(screen.getByTestId('shift-log-pending-q1')).toHaveTextContent(/Engine 4 refuelled/);
    expect(screen.getByTestId('shift-log-pending-q1')).toHaveTextContent(/shift_logs.waiting_to_send/);
    await fireEvent.press(screen.getByTestId('shift-log-unlock'));
    expect(mockReveal).toHaveBeenCalled();
  });

  it('offers exactly the handover steps the Can flags allow: the crew lead signs with the statement shown', async () => {
    await render(<ShiftLogDetailScreen logId="l1" />);
    expect(screen.getByTestId('shift-log-sign')).toBeTruthy();
    expect(screen.queryByTestId('shift-log-acknowledge')).toBeNull();
    expect(screen.queryByTestId('shift-log-finalize')).toBeNull();
    await fireEvent.press(screen.getByTestId('shift-log-sign'));
    expect(store.runCommand).toHaveBeenCalledWith('l1', 'sign', 'shift_logs.sign_statement');

    await fireEvent.changeText(screen.getByTestId('shift-log-summary-input'), 'Hydrant 12 leaking; Engine 4 low on foam');
    await fireEvent.press(screen.getByTestId('shift-log-summary-save'));
    expect(store.saveSummary).toHaveBeenCalledWith('l1', 'Hydrant 12 leaking; Engine 4 low on foam');
  });

  it('lets the next crew acknowledge a signed handover and says why a step was refused', async () => {
    store.runCommand.mockResolvedValueOnce(false);
    useShiftLogsStore.setState({
      detailsById: { l1: detail({ Log: summary({ State: ShiftLogState.HandoverSigned, HandoverSignedByUserId: 'user-b', HandoverSignedOn: '2026-11-29T06:50:00' }), Can: can({ CanAcknowledge: true }) }) },
      actionError: { code: 'forbidden', status: 403, problemType: 'shift_log_NextCrewRequired', messageKey: '' },
    });
    await render(<ShiftLogDetailScreen logId="l1" />);
    expect(screen.getByTestId('shift-log-signed')).toHaveTextContent(/Sam Lead/);
    expect(screen.queryByTestId('shift-log-add-entry')).toBeNull();
    await fireEvent.press(screen.getByTestId('shift-log-acknowledge'));
    expect(store.runCommand).toHaveBeenCalledWith('l1', 'acknowledge', null);
    expect(screen.getByTestId('shift-log-handover-error')).toHaveTextContent('shift_logs.errors.NextCrewRequired');
  });

  it('tells a log that could not be read (offline, a server error) from one that does not exist', async () => {
    useShiftLogsStore.setState({ detailsById: {}, errors: { log: { code: 'network', messageKey: 'errors.data.network' } } });
    const { unmount } = await render(<ShiftLogDetailScreen logId="l9" />);
    expect(screen.getByTestId('shift-log-load-failed')).toBeTruthy();
    expect(screen.queryByTestId('shift-log-missing')).toBeNull();
    await unmount();

    useShiftLogsStore.setState({ errors: { log: { code: 'not_found', status: 404, problemType: 'shift_log_LogNotFound', messageKey: '' } } });
    await render(<ShiftLogDetailScreen logId="l9" />);
    expect(screen.getByTestId('shift-log-missing')).toBeTruthy();
  });

  it('saves a summary typed but not saved before signing, so the signed handover holds what is shown', async () => {
    await render(<ShiftLogDetailScreen logId="l1" />);
    await fireEvent.changeText(screen.getByTestId('shift-log-summary-input'), 'Hydrant 12 fixed');
    await fireEvent.press(screen.getByTestId('shift-log-sign'));

    expect(store.saveSummary).toHaveBeenCalledWith('l1', 'Hydrant 12 fixed');
    expect(store.runCommand).toHaveBeenCalledWith('l1', 'sign', 'shift_logs.sign_statement');
    expect(store.saveSummary.mock.invocationCallOrder[0]).toBeLessThan(store.runCommand.mock.invocationCallOrder[0]);
  });

  it('locks the summary while Sign saves and signs it, so the signed text is the one on the screen', async () => {
    let settle: (saved: boolean) => void = () => undefined;
    store.saveSummary.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        settle = resolve;
      })
    );
    await render(<ShiftLogDetailScreen logId="l1" />);
    await fireEvent.changeText(screen.getByTestId('shift-log-summary-input'), 'Hydrant 12 fixed');
    await fireEvent.press(screen.getByTestId('shift-log-sign'));
    // Read only, still announced: the signer can hear the summary being signed.
    expect(screen.getByTestId('shift-log-summary-input').props.editable).toBe(false);

    await act(async () => {
      settle(true);
    });
    expect(store.runCommand).toHaveBeenCalledWith('l1', 'sign', 'shift_logs.sign_statement');
    expect(screen.getByTestId('shift-log-summary-input').props.editable).toBe(true);
  });

  it('signs nothing when saving the typed summary is refused', async () => {
    store.saveSummary.mockResolvedValueOnce(false);
    await render(<ShiftLogDetailScreen logId="l1" />);
    await fireEvent.changeText(screen.getByTestId('shift-log-summary-input'), 'Hydrant 12 fixed');
    await fireEvent.press(screen.getByTestId('shift-log-sign'));

    expect(store.runCommand).not.toHaveBeenCalled();
    expect(screen.getByTestId('shift-log-handover-error')).toBeTruthy();
  });

  it('keeps summary text typed while a save was out, and takes a newer copy only when nothing new was typed', async () => {
    let settle: (saved: boolean) => void = () => undefined;
    store.saveSummary.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        settle = resolve;
      })
    );
    const { rerender } = await render(<ShiftLogDetailScreen logId="l1" />);
    await fireEvent.changeText(screen.getByTestId('shift-log-summary-input'), 'Draft B');
    await fireEvent.press(screen.getByTestId('shift-log-summary-save'));
    await fireEvent.changeText(screen.getByTestId('shift-log-summary-input'), 'Draft C');

    await act(async () => {
      useShiftLogsStore.setState({ detailsById: { l1: detail({ HandoverSummary: 'Draft B' }) } });
      settle(true);
    });
    await rerender(<ShiftLogDetailScreen logId="l1" />);
    expect(screen.getByTestId('shift-log-summary-input').props.value).toBe('Draft C');
  });

  it('lists entries by their instant, whatever the timestamp precision', async () => {
    useShiftLogsStore.setState({
      detailsById: {
        l1: detail({
          Entries: [
            { RowKey: 'late', TimeUtc: '2026-11-28T10:00:00.500Z', Category: 'general', Text: 'Second', TextWithheld: false },
            { RowKey: 'early', TimeUtc: '2026-11-28T10:00:00Z', Category: 'general', Text: 'First', TextWithheld: false },
          ],
        }),
      },
    });
    await render(<ShiftLogDetailScreen logId="l1" />);
    const rows = screen.getAllByTestId(/^shift-log-entry-(early|late)$/).map((row) => row.props.testID);

    expect(rows).toEqual(['shift-log-entry-early', 'shift-log-entry-late']);
  });

  it('keeps an entry typed while the last one was being added', async () => {
    let settle: (result: WriteResult) => void = () => undefined;
    store.addEntry.mockReturnValueOnce(
      new Promise<WriteResult>((resolve) => {
        settle = resolve;
      })
    );
    await render(<ShiftLogDetailScreen logId="l1" />);
    await fireEvent.changeText(screen.getByTestId('shift-log-entry-text'), 'Engine 4 refuelled');
    await fireEvent.press(screen.getByTestId('shift-log-entry-add'));
    await fireEvent.changeText(screen.getByTestId('shift-log-entry-text'), 'Ladder 2 back');

    await act(async () => {
      settle({ outcome: 'sent', id: 'evt-2' });
    });
    expect(screen.getByTestId('shift-log-entry-text').props.value).toBe('Ladder 2 back');
  });

  it('keeps handover steps for a connection and hides writes when read only', async () => {
    setOnline(false);
    const { unmount } = await render(<ShiftLogDetailScreen logId="l1" />);
    expect(screen.getByTestId('shift-log-sign')).toBeDisabled();
    expect(screen.getByTestId('shift-log-handover-offline')).toHaveTextContent('shift_logs.online_only');
    // Entries still go offline (the outbox).
    expect(screen.getByTestId('shift-log-add-entry')).toBeTruthy();
    await unmount();

    setOnline(true);
    useShiftLogsStore.setState({ access: access({ Writable: false, ReadOnly: true }) });
    await render(<ShiftLogDetailScreen logId="l1" />);
    expect(screen.queryByTestId('shift-log-add-entry')).toBeNull();
    expect(screen.queryByTestId('shift-log-commands')).toBeNull();
    expect(screen.getByTestId('shift-logs-read-only')).toBeTruthy();
  });
});
