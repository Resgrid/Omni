import * as api from '@resgrid/api';
import { ApiError } from '@resgrid/api';
import { type ShiftLogDetail, type ShiftLogEntryView, ShiftLogState, type ShiftLogSummary } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';
import { createTestPayloadCipher } from '@resgrid/offline/testing';

import { createDataTestRuntime, type DataTestRuntime, deferred, flush, httpError, networkError, ok, persisted, scopeA } from '../../__tests__/helpers';
import { entryAlreadyAdded, isShiftLogsUnavailable, SHIFT_LOG_DETAILS_MAX, SHIFT_LOG_ENTRY_EVENT, shiftLogOrderKey, useShiftLogsStore } from '../shift-logs-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    getShiftLogAccess: jest.fn(),
    getShiftLogs: jest.fn(),
    getShiftLog: jest.fn(),
    addShiftLogEntry: jest.fn(),
    signShiftLogHandover: jest.fn(),
    acknowledgeShiftLogHandover: jest.fn(),
    finalizeShiftLog: jest.fn(),
  };
});

const summary = (overrides: Partial<ShiftLogSummary> = {}): ShiftLogSummary => ({
  Id: 'l1',
  RecordId: 'rec1',
  RecordNumber: 'SL-2026-0001',
  AnchorId: 'a1',
  AnchorKind: 1,
  GroupId: 4,
  GroupName: 'Station 4',
  WindowStartUtc: '2026-10-31T07:00:00',
  WindowEndUtc: '2026-11-01T07:00:00',
  State: ShiftLogState.Open,
  IsCurrent: true,
  CrewCount: 3,
  Revision: 1,
  ...overrides,
});

const entry = (overrides: Partial<ShiftLogEntryView> = {}): ShiftLogEntryView => ({
  RowKey: 'e1',
  TimeUtc: '2026-10-31T12:00:00',
  Category: 'general',
  Text: 'Engine 4 back in service',
  TextWithheld: false,
  AuthorUserId: 'user-a',
  ...overrides,
});

const detail = (overrides: Partial<ShiftLogDetail> = {}): ShiftLogDetail => ({
  Log: summary(),
  CrewUserIds: ['user-a', 'user-b'],
  Names: { 'user-a': 'Alex Crew' },
  Entries: [],
  HandoverSummary: 'Hydrant 12 leaking',
  SummaryWithheld: false,
  Categories: [{ Key: 'general', Value: 'General' }],
  Can: { CanAddEntry: true, CanEditSummary: true, CanSignHandover: true, CanAcknowledge: false, CanFinalize: false, CanReopen: false },
  RecordRowVersion: 3,
  ...overrides,
});

let runtime: DataTestRuntime;

const reset = async () => defaultResetRegistry.getStoreResets().get('data.shift-logs')?.('logout');

beforeEach(async () => {
  runtime = await createDataTestRuntime({ variant: 'responder', cipher: createTestPayloadCipher() });
  await reset();
});

describe('shift log rules', () => {
  it('recognizes an entry an earlier attempt already added: same author, time (to the second), category and text', () => {
    const payload = { logId: 'l1', timeUtc: '2026-10-31T12:00:00.000Z', category: 'general', text: 'Engine 4 back in service' };
    expect(entryAlreadyAdded(detail({ Entries: [entry()] }), payload, 'user-a')).toBe(true);
    expect(entryAlreadyAdded(detail({ Entries: [entry({ TimeUtc: '2026-10-31T12:00:05' })] }), payload, 'user-a')).toBe(false);
    expect(entryAlreadyAdded(detail({ Entries: [entry({ AuthorUserId: 'user-b' })] }), payload, 'user-a')).toBe(false);
    expect(entryAlreadyAdded(detail({ Entries: [entry({ Text: null, TextWithheld: true })] }), payload, 'user-a')).toBe(true);
    expect(entryAlreadyAdded(detail({ Entries: [entry({ Category: null })] }), { ...payload, category: null }, 'user-a')).toBe(true);
  });
});

describe('shift logs store: reads and availability', () => {
  it('reads access and the logs, and hides the module when not offered or on 404 ShiftLogUnavailable (never on a missing log)', async () => {
    jest.mocked(api.getShiftLogAccess).mockResolvedValueOnce(ok({ Offered: true, Writable: true, ReadOnly: false, InDunningGrace: false, HoldsSeat: true, IsDepartmentAdmin: false, IsManager: false }));
    await useShiftLogsStore.getState().fetchAccess();
    expect(useShiftLogsStore.getState().availability).toBe('available');
    jest.mocked(api.getShiftLogs).mockResolvedValueOnce(ok([summary(), summary({ Id: 'l0', IsCurrent: false, State: ShiftLogState.Finalized })]));
    await useShiftLogsStore.getState().fetchLogs();
    expect(useShiftLogsStore.getState().logs.map((log) => log.Id)).toEqual(['l1', 'l0']);

    jest.mocked(api.getShiftLogs).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 404, problemType: 'shift_log_ShiftLogUnavailable' }));
    await useShiftLogsStore.getState().fetchLogs({ bypassCache: true });
    expect(useShiftLogsStore.getState()).toMatchObject({ availability: 'unavailable', logs: [] });

    await reset();
    jest.mocked(api.getShiftLog).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 404, problemType: 'shift_log_LogNotFound' }));
    expect(await useShiftLogsStore.getState().fetchLog('gone')).toBeNull();
    expect(useShiftLogsStore.getState().availability).toBe('unknown');
    expect(isShiftLogsUnavailable({ code: 'network', messageKey: '' })).toBe(false);
  });

  it('never writes entry text or the handover summary to the device', async () => {
    jest.mocked(api.getShiftLog).mockResolvedValueOnce(ok(detail({ Entries: [entry()] })));
    await useShiftLogsStore.getState().fetchLog('l1');
    expect(useShiftLogsStore.getState().detailsById.l1.Entries[0].Text).toBe('Engine 4 back in service');
    await flush();
    const stored = persisted(runtime.kv, 'omni-shift-logs-storage')?.state;
    expect(stored).toMatchObject({ detailsById: { l1: { HandoverSummary: null, Entries: [{ RowKey: 'e1', Text: null }] } } });
  });
});

describe('shift logs store: entries through the encrypted outbox', () => {
  it('queues an entry offline with its time fixed, encrypted and ordered per log, and shows it as waiting', async () => {
    runtime.connectivity.setOnline(false);
    const result = await useShiftLogsStore.getState().addEntry('l1', { text: ' Hose 3 replaced ', category: 'equipment' });
    expect(result.outcome).toBe('queued');
    const rows = await runtime.rows();
    expect(rows.map((row) => [row.type, row.orderKey])).toEqual([[SHIFT_LOG_ENTRY_EVENT, shiftLogOrderKey('l1')]]);
    expect(String(rows[0].payloadEncoding)).toMatch(/^cipher:/);
    expect(Object.values(useShiftLogsStore.getState().pendingEntries)).toEqual([{ logId: 'l1', timeUtc: new Date(runtime.clock.now()).toISOString(), category: 'equipment', text: 'Hose 3 replaced' }]);
    expect(Object.values(useShiftLogsStore.getState().queued)).toEqual([expect.objectContaining({ logId: 'l1', state: 'queued' })]);
    expect(api.addShiftLogEntry).not.toHaveBeenCalled();
  });

  it('replays idempotently: when the first attempt landed (answer lost), the resend finds the entry in the log and is not sent twice', async () => {
    jest.mocked(api.addShiftLogEntry).mockRejectedValueOnce(networkError());
    const first = await useShiftLogsStore.getState().addEntry('l1', { text: 'Engine 4 back in service', category: 'general', timeUtc: '2026-10-31T12:00:00.000Z' });
    expect(first.outcome).toBe('queued');

    jest.mocked(api.getShiftLog).mockResolvedValue(ok(detail({ Entries: [entry()] })));
    runtime.clock.advance(60_000);
    await runtime.outbox.drain();
    await flush();

    expect(api.addShiftLogEntry).toHaveBeenCalledTimes(1);
    expect(jest.mocked(api.addShiftLogEntry).mock.calls[0][1]).toEqual({ LogId: 'l1', TimeUtc: '2026-10-31T12:00:00.000Z', Category: 'general', Text: 'Engine 4 back in service' });
    expect(await runtime.rows()).toHaveLength(0);
    expect(useShiftLogsStore.getState().pendingEntries).toEqual({});
    expect(useShiftLogsStore.getState().detailsById.l1.Entries).toHaveLength(1);
  });

  it('dead-letters an entry the server refuses (log finalized) and keeps it as not sent', async () => {
    jest.mocked(api.addShiftLogEntry).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 409, problemType: 'shift_log_LogFinalized' }));
    const result = await useShiftLogsStore.getState().addEntry('l1', { text: 'Late note' });
    expect(result.outcome).toBe('rejected');
    expect(Object.values(useShiftLogsStore.getState().queued)).toEqual([expect.objectContaining({ state: 'rejected' })]);
    expect(useShiftLogsStore.getState().actionError?.problemType).toBe('shift_log_LogFinalized');
  });

  it('without a payload cipher (web) sends the entry online only and never queues it', async () => {
    runtime = await createDataTestRuntime({ variant: 'responder' });
    await reset();
    jest.mocked(api.addShiftLogEntry).mockResolvedValueOnce(ok(detail({ Entries: [entry()] })));
    const result = await useShiftLogsStore.getState().addEntry('l1', { text: 'Engine 4 back in service' });
    expect(result.outcome).toBe('sent');
    expect(await runtime.rows()).toHaveLength(0);
    expect(useShiftLogsStore.getState().detailsById.l1.Entries).toHaveLength(1);
  });
});

describe('shift logs store: handover (online)', () => {
  it('signs the handover with its statement and adopts the server’s log', async () => {
    jest.mocked(api.signShiftLogHandover).mockResolvedValueOnce(ok(detail({ Log: summary({ State: ShiftLogState.HandoverSigned, HandoverSignedByUserId: 'user-a' }) })));
    expect(await useShiftLogsStore.getState().runCommand('l1', 'sign', ' I hand over ')).toBe(true);
    expect(api.signShiftLogHandover).toHaveBeenCalledWith(expect.anything(), { LogId: 'l1', Statement: 'I hand over' });
    expect(useShiftLogsStore.getState().detailsById.l1.Log.State).toBe(ShiftLogState.HandoverSigned);
  });

  it('reads the log again on 409 and turns the module read only on 402', async () => {
    useShiftLogsStore.setState({ access: { Offered: true, Writable: true, ReadOnly: false, InDunningGrace: false, HoldsSeat: true, IsDepartmentAdmin: false, IsManager: false } });
    jest.mocked(api.acknowledgeShiftLogHandover).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 409, problemType: 'shift_log_AlreadyAcknowledged' }));
    jest.mocked(api.getShiftLog).mockResolvedValue(ok(detail({ Log: summary({ State: ShiftLogState.HandoverAcknowledged }) })));
    expect(await useShiftLogsStore.getState().runCommand('l1', 'acknowledge')).toBe(false);
    await flush();
    expect(api.getShiftLog).toHaveBeenCalledWith(expect.anything(), { id: 'l1' });
    expect(useShiftLogsStore.getState().detailsById.l1.Log.State).toBe(ShiftLogState.HandoverAcknowledged);

    jest.mocked(api.acknowledgeShiftLogHandover).mockRejectedValueOnce(httpError(402));
    expect(await useShiftLogsStore.getState().runCommand('l1', 'acknowledge')).toBe(false);
    expect(useShiftLogsStore.getState().access).toMatchObject({ Writable: false, ReadOnly: true });
  });

  it('keeps saying why when a step is refused because shift logs were turned off (404), and clears what it held', async () => {
    useShiftLogsStore.setState({ logs: [summary()], detailsById: { l1: detail() } });
    jest.mocked(api.signShiftLogHandover).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 404, problemType: 'shift_log_ShiftLogUnavailable' }));

    expect(await useShiftLogsStore.getState().runCommand('l1', 'sign', 'I hand over')).toBe(false);
    expect(useShiftLogsStore.getState()).toMatchObject({ availability: 'unavailable', logs: [], detailsById: {}, actionError: { status: 404, problemType: 'shift_log_ShiftLogUnavailable' } });
  });

  it('never lets a read that was out before a finalize put the open log back', async () => {
    useShiftLogsStore.setState({ logs: [summary()], detailsById: { l1: detail() } });
    const before = deferred<ReturnType<typeof ok<ShiftLogDetail>>>();
    jest.mocked(api.getShiftLog).mockReturnValueOnce(before.promise);
    jest.mocked(api.finalizeShiftLog).mockResolvedValueOnce(ok(detail({ Log: summary({ State: ShiftLogState.Finalized }) })));

    const read = useShiftLogsStore.getState().fetchLog('l1', { bypassCache: true });
    expect(await useShiftLogsStore.getState().runCommand('l1', 'finalize')).toBe(true);
    before.settle(ok(detail()));
    await read;

    expect(useShiftLogsStore.getState().detailsById.l1.Log.State).toBe(ShiftLogState.Finalized);
    expect(useShiftLogsStore.getState().logs[0].State).toBe(ShiftLogState.Finalized);
  });
});

describe('shift logs store: reads and writes in flight', () => {
  it('keeps what a forced read found when an entry was acknowledged while it waited behind a read already out', async () => {
    useShiftLogsStore.setState({ logs: [summary()], detailsById: { l1: detail() } });
    const first = deferred<ReturnType<typeof ok<ShiftLogDetail>>>();
    jest
      .mocked(api.getShiftLog)
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(ok(detail({ Entries: [entry(), entry({ RowKey: 'e2', TimeUtc: '2026-10-31T12:05:00', Text: 'Ladder 2 back' })] })));

    const out = useShiftLogsStore.getState().fetchLog('l1', { bypassCache: true });
    // The first read is already out: a refresh asked for in the same turn would share it.
    await Promise.resolve();
    const forced = useShiftLogsStore.getState().fetchLog('l1', { bypassCache: true });
    // An entry is acknowledged while the forced read waits: it leaves after, so its copy already holds it.
    useShiftLogsStore.getState().applyDetail(detail({ Entries: [entry()] }));
    first.settle(ok(detail()));
    await out;
    await forced;

    expect(api.getShiftLog).toHaveBeenCalledTimes(2);
    expect(useShiftLogsStore.getState().detailsById.l1.Entries.map((row) => row.RowKey)).toEqual(['e1', 'e2']);
  });
});

describe('shift logs store: answers that land after a reset', () => {
  it('ignores a read from before a reset that answers 404 ShiftLogUnavailable', async () => {
    const pending = deferred<never>();
    jest.mocked(api.getShiftLogs).mockReturnValueOnce(pending.promise);

    const read = useShiftLogsStore.getState().fetchLogs();
    await reset();
    useShiftLogsStore.setState({ availability: 'available', logs: [summary({ Id: 'l7' })] });
    pending.fail(new ApiError({ kind: 'http', status: 404, problemType: 'shift_log_ShiftLogUnavailable' }));
    await read;

    expect(useShiftLogsStore.getState()).toMatchObject({ availability: 'available', logs: [{ Id: 'l7' }] });
  });

  it('keeps an entry sent before a session change out of the next session’s logs, and its refusal out of its access', async () => {
    const answer = deferred<ReturnType<typeof ok<ShiftLogDetail>>>();
    jest.mocked(api.addShiftLogEntry).mockReturnValueOnce(answer.promise);

    const sending = useShiftLogsStore.getState().addEntry('l1', { text: 'Engine 4 back in service' });
    await flush();
    await reset();
    runtime.setScope({ ...scopeA, userId: 'user-b' });
    answer.settle(ok(detail({ Entries: [entry()] })));
    await sending;

    expect(useShiftLogsStore.getState().detailsById).toEqual({});

    runtime.setScope(scopeA);
    const refusal = deferred<never>();
    jest.mocked(api.addShiftLogEntry).mockReturnValueOnce(refusal.promise);
    const access = { Offered: true, Writable: true, ReadOnly: false, InDunningGrace: false, HoldsSeat: true, IsDepartmentAdmin: false, IsManager: false };

    const refused = useShiftLogsStore.getState().addEntry('l1', { text: 'Late note' });
    await flush();
    await reset();
    runtime.setScope({ ...scopeA, userId: 'user-b' });
    useShiftLogsStore.setState({ access });
    refusal.fail(httpError(402));
    await refused;

    expect(useShiftLogsStore.getState()).toMatchObject({ access, actionError: null });
  });
});

describe('shift logs store: details kept for offline reading', () => {
  it('keeps room for logs outside the list however many listed logs are held', async () => {
    const listed = Array.from({ length: SHIFT_LOG_DETAILS_MAX }, (_, index) => summary({ Id: `listed-${index}` }));
    useShiftLogsStore.setState({ logs: listed, detailsById: Object.fromEntries(listed.map((log) => [log.Id, detail({ Log: log })])) });

    for (let index = 0; index <= SHIFT_LOG_DETAILS_MAX; index++) {
      jest.mocked(api.getShiftLog).mockResolvedValueOnce(ok(detail({ Log: summary({ Id: `other-${index}`, IsCurrent: false }) })));
      await useShiftLogsStore.getState().fetchLog(`other-${index}`);
    }

    const ids = Object.keys(useShiftLogsStore.getState().detailsById);
    expect(ids.filter((id) => id.startsWith('listed-'))).toHaveLength(SHIFT_LOG_DETAILS_MAX);
    // The newest unlisted logs, up to the cap: the oldest one read made room.
    expect(ids.filter((id) => id.startsWith('other-'))).toHaveLength(SHIFT_LOG_DETAILS_MAX);
    expect(ids).not.toContain('other-0');
    expect(ids).toContain(`other-${SHIFT_LOG_DETAILS_MAX}`);
  });
});
