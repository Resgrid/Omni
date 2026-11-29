import * as api from '@resgrid/api';
import { ApiError } from '@resgrid/api';
import { FireWatchObservation, FireWatchRoundMethod, type FireWatchSummary, type FireWatchView } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, type DataTestRuntime, flush, httpError, networkError, ok } from '../../__tests__/helpers';
import { FIRE_WATCH_ROUND_EVENT, FIRE_WATCH_VIEWS_MAX, fireWatchRoundOrderKey, isFireProtectionUnavailable, retainById, useFireProtectionStore } from '../fire-protection-store';
import { addScanToDraft, buildRoundInput, coveredCheckpointIds, emptyRoundDraft, OFFLINE_ROUND_DELAY_MS, roundInputForSend, unscannedLabelledCheckpoints, watchAfterRound } from '../round-payload';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return { ...actual, getFireProtectionBoard: jest.fn(), getMyFireWatches: jest.fn(), getFireWatch: jest.fn(), recordFireWatchRound: jest.fn(), acceptFireWatch: jest.fn(), closeFireWatch: jest.fn() };
});

const watch = (Id = 'w1', overrides: Partial<FireWatchView['Watch']> = {}): FireWatchView['Watch'] => ({
  Id,
  Title: 'Hot work, bay 3',
  Kind: 1,
  Source: 1,
  State: 1,
  StartedOn: '2026-10-31T11:00:00',
  MinimumEndOn: '2026-10-31T12:00:00',
  MonitoringEndOn: '2026-10-31T15:00:00',
  RoundIntervalMinutes: 15,
  GraceMinutes: 5,
  StepMinutes: 5,
  NextRoundDueOn: '2026-10-31T12:15:00',
  EscalationStep: 0,
  Rounds: 4,
  MissedRounds: 0,
  RequireScan: false,
  Revision: 3,
  ...overrides,
});

const view = (overrides: Partial<FireWatchView> = {}): FireWatchView => ({
  Watch: watch(),
  Watchers: [{ Id: 'ww1', UserId: 'user-a', AcceptedOn: '2026-10-31T11:00:00' }],
  Checkpoints: [
    { Id: 'cp1', Sequence: 1, Name: 'North door', LabelId: 'l1' },
    { Id: 'cp2', Sequence: 2, Name: 'Loading dock', LabelId: 'l2' },
    { Id: 'cp3', Sequence: 3, Name: 'Roof hatch', LabelId: null },
  ],
  Rounds: [],
  Events: [],
  CanManage: false,
  IsWatcher: true,
  HasPendingAssignment: false,
  CanRecord: true,
  CanClose: false,
  Overdue: false,
  Names: { 'user-a': 'Alex Crew' },
  LabelCodes: { l1: '7K3M9QXA2B', l2: 'AB1C2D3E4F' },
  ...overrides,
});

const summary = (overrides: Partial<FireWatchSummary> = {}): FireWatchSummary => ({ Watch: watch(), Watchers: ['Alex Crew'], Overdue: false, Mine: true, PendingForMe: false, ...overrides });

let runtime: DataTestRuntime;

beforeEach(async () => {
  runtime = await createDataTestRuntime({ variant: 'responder' });
  await defaultResetRegistry.getStoreResets().get('data.fire-protection')?.('logout');
});

describe('round payload', () => {
  it('adds a scanned checkpoint label once (any case, dashes and look-alike letters) and refuses another watch’s', () => {
    const fresh = emptyRoundDraft(FireWatchObservation.AllClear);
    const first = addScanToDraft(fresh, view(), 'https://resgrid.example/R/7k3m-9qxa-2b?x=1');
    expect(first.outcome).toEqual({ kind: 'added', checkpointId: 'cp1' });
    expect(first.draft.scannedCodes).toEqual(['7K3M9QXA2B']);

    expect(addScanToDraft(first.draft, view(), '7K3M9QXA2B').outcome).toEqual({ kind: 'duplicate', checkpointId: 'cp1' });
    expect(addScanToDraft(first.draft, view(), 'ZZZZZZZZZZ').outcome).toEqual({ kind: 'not_on_watch' });
    expect(addScanToDraft(fresh, view(), 'ab1c2d3e4f').outcome).toEqual({ kind: 'added', checkpointId: 'cp2' });
  });

  it('builds a Scan round from scans, keeps hand-confirmed checkpoints the scans do not cover, and an Attestation without scans', () => {
    const draft = { scannedCodes: ['7K3M9QXA2B'], confirmedCheckpointIds: ['cp1', 'cp3', 'unknown'], observation: FireWatchObservation.IssueFound };
    const input = buildRoundInput('w1', draft, view(), { requestId: 'req-1', recordedOn: '2026-10-31T12:10:00.000Z', offline: false, location: { latitude: 45.1, longitude: -75.2 } });

    expect(input).toEqual({
      WatchId: 'w1',
      RequestId: 'req-1',
      Method: FireWatchRoundMethod.Scan,
      Observation: FireWatchObservation.IssueFound,
      LabelCodes: ['7K3M9QXA2B'],
      CheckpointIds: ['cp3'],
      DeviceRecordedOn: '2026-10-31T12:10:00.000Z',
      RecordedOffline: false,
      Latitude: 45.1,
      Longitude: -75.2,
    });
    expect([...coveredCheckpointIds(draft, view())].sort()).toEqual(['cp1', 'cp3']);
    expect(unscannedLabelledCheckpoints(draft, view())).toEqual(['cp2']);

    const attested = buildRoundInput('w1', { ...draft, scannedCodes: [] }, view(), { requestId: 'req-2', recordedOn: '2026-10-31T12:10:00.000Z', offline: true });
    expect(attested).toMatchObject({ Method: FireWatchRoundMethod.Attestation, LabelCodes: [], CheckpointIds: ['cp1', 'cp3'], RecordedOffline: true, Latitude: null, Longitude: null });
  });

  it('marks a round that waited in the outbox as recorded offline, never changing its request id or device time', () => {
    const input = buildRoundInput('w1', emptyRoundDraft(FireWatchObservation.AllClear), view(), { requestId: 'req-3', recordedOn: '2026-10-31T12:00:00.000Z', offline: false });
    const recorded = Date.parse(input.DeviceRecordedOn);

    expect(roundInputForSend(input, recorded + 1000)).toBe(input);
    expect(roundInputForSend(input, recorded + OFFLINE_ROUND_DELAY_MS + 1)).toEqual({ ...input, RecordedOffline: true });
    expect(roundInputForSend({ ...input, RecordedOffline: true }, recorded)).toMatchObject({ RecordedOffline: true, RequestId: 'req-3', DeviceRecordedOn: '2026-10-31T12:00:00.000Z' });
  });
});

describe('watchAfterRound (the next round, as Core computes it)', () => {
  it('moves the next round one interval after the round, clears a miss, and stops at the monitoring end', () => {
    const moved = watchAfterRound(watch('w1', { MissedSince: '2026-10-31T12:20:00', EscalationStep: 2, LastRoundOn: '2026-10-31T11:55:00' }), '2026-10-31T12:30:00.000Z');

    expect(moved).toMatchObject({ LastRoundOn: '2026-10-31T12:30:00.000Z', NextRoundDueOn: '2026-10-31T12:45:00.000Z', MissedSince: null, EscalationStep: 0 });
    expect(watchAfterRound(watch(), '2026-10-31T14:50:00.000Z').NextRoundDueOn).toBeNull();
    expect(watchAfterRound(watch('w1', { MonitoringEndOn: null }), '2026-10-31T14:50:00.000Z').NextRoundDueOn).toBe('2026-10-31T15:05:00.000Z');
  });

  it('leaves the watch alone for a round older than its last one', () => {
    const current = watch('w1', { LastRoundOn: '2026-10-31T12:30:00' });

    expect(watchAfterRound(current, '2026-10-31T12:10:00.000Z')).toBe(current);
  });
});

describe('fire protection store: rounds through the outbox', () => {
  const input = (requestId: string) => buildRoundInput('w1', emptyRoundDraft(FireWatchObservation.AllClear), view(), { requestId, recordedOn: new Date(runtime.clock.now()).toISOString(), offline: true });

  it('queues each round offline as its own entry keyed by its RequestId (no coalescing) and shows it as recorded offline', async () => {
    runtime.connectivity.setOnline(false);
    const first = await useFireProtectionStore.getState().recordRound(input('11111111-1111-4111-8111-111111111111'));
    const second = await useFireProtectionStore.getState().recordRound(input('22222222-2222-4222-8222-222222222222'));

    expect(first).toEqual({ outcome: 'queued', id: '11111111-1111-4111-8111-111111111111' });
    expect(second.outcome).toBe('queued');
    const rows = await runtime.rows();
    expect(rows.map((row) => [row.id, row.type, row.orderKey, row.coalesceKey ?? null])).toEqual([
      ['11111111-1111-4111-8111-111111111111', FIRE_WATCH_ROUND_EVENT, fireWatchRoundOrderKey('w1'), null],
      ['22222222-2222-4222-8222-222222222222', FIRE_WATCH_ROUND_EVENT, fireWatchRoundOrderKey('w1'), null],
    ]);
    expect(Object.values(useFireProtectionStore.getState().queuedRounds).map((round) => [round.id, round.state])).toEqual([
      ['11111111-1111-4111-8111-111111111111', 'queued'],
      ['22222222-2222-4222-8222-222222222222', 'queued'],
    ]);
    expect(api.recordFireWatchRound).not.toHaveBeenCalled();
  });

  it('moves the watch’s next round on the device while the round waits (countdown and reminders follow)', async () => {
    useFireProtectionStore.setState({ watchesById: { w1: view() }, myWatches: [summary({ Overdue: true })] });
    runtime.connectivity.setOnline(false);
    await useFireProtectionStore.getState().recordRound(input('66666666-6666-4666-8666-666666666666'));

    const next = new Date(runtime.clock.now() + 15 * 60_000).toISOString();
    expect(useFireProtectionStore.getState().watchesById.w1?.Watch.NextRoundDueOn).toBe(next);
    expect(useFireProtectionStore.getState().myWatches[0]).toMatchObject({ Overdue: false, Watch: { NextRoundDueOn: next } });
  });

  it('stores a resent round once: the same RequestId is a duplicate, and replay sends it with that id', async () => {
    runtime.connectivity.setOnline(false);
    const round = input('33333333-3333-4333-8333-333333333333');
    await useFireProtectionStore.getState().recordRound(round);
    await useFireProtectionStore.getState().recordRound(round);
    expect(await runtime.rows()).toHaveLength(1);

    jest
      .mocked(api.recordFireWatchRound)
      .mockResolvedValue(ok({ Id: round.RequestId, Sequence: 5, PerformedOn: '', Method: 3, Observation: 1, CheckpointsScanned: 0, CheckpointsTotal: 3, RecordedOffline: true, Late: false }));
    jest.mocked(api.getFireWatch).mockResolvedValue(ok(view()));
    jest.mocked(api.getMyFireWatches).mockResolvedValue(ok([summary()]));
    runtime.clock.advance(OFFLINE_ROUND_DELAY_MS * 3);
    runtime.connectivity.setOnline(true);
    await runtime.outbox.drain();
    await flush();

    expect(api.recordFireWatchRound).toHaveBeenCalledTimes(1);
    expect(jest.mocked(api.recordFireWatchRound).mock.calls[0][1]).toMatchObject({ WatchId: 'w1', RequestId: round.RequestId, DeviceRecordedOn: round.DeviceRecordedOn, RecordedOffline: true });
    expect(await runtime.rows()).toHaveLength(0);
    expect(useFireProtectionStore.getState().queuedRounds).toEqual({});
    expect(api.getFireWatch).toHaveBeenCalled();
  });

  it('dead-letters a round the server refuses (watch closed) and keeps it on the watch as not sent', async () => {
    jest.mocked(api.recordFireWatchRound).mockRejectedValue(httpError(409));
    const result = await useFireProtectionStore.getState().recordRound(input('44444444-4444-4444-8444-444444444444'));

    expect(result.outcome).toBe('rejected');
    expect(useFireProtectionStore.getState().queuedRounds['44444444-4444-4444-8444-444444444444']?.state).toBe('rejected');
  });

  it('keeps a round queued when the network drops while sending', async () => {
    jest.mocked(api.recordFireWatchRound).mockRejectedValue(networkError());
    const result = await useFireProtectionStore.getState().recordRound(input('55555555-5555-4555-8555-555555555555'));

    expect(result.outcome).toBe('queued');
    expect(await runtime.rows()).toHaveLength(1);
  });
});

describe('fire protection store: availability', () => {
  it('reads 404 and 402 from the board as the module being unavailable, and clears what it held', async () => {
    jest.mocked(api.getFireProtectionBoard).mockResolvedValueOnce(ok({ Impairments: [], Watches: [summary()], CanManage: false, ImpairedSystems: 0, OverThreshold: 0, OverdueWatches: 0, WatchesWithoutWatcher: 0 }));
    await useFireProtectionStore.getState().fetchBoard();
    expect(useFireProtectionStore.getState().availability).toBe('available');
    expect(useFireProtectionStore.getState().board?.Watches).toHaveLength(1);

    jest.mocked(api.getFireProtectionBoard).mockRejectedValueOnce(httpError(404));
    await useFireProtectionStore.getState().fetchBoard({ bypassCache: true });
    expect(useFireProtectionStore.getState().availability).toBe('unavailable');
    expect(useFireProtectionStore.getState().board).toBeNull();

    jest.mocked(api.getFireProtectionBoard).mockRejectedValueOnce(httpError(402));
    useFireProtectionStore.setState({ availability: 'unknown' });
    await useFireProtectionStore.getState().fetchBoard({ bypassCache: true });
    expect(useFireProtectionStore.getState().availability).toBe('unavailable');
  });

  it('keeps the last answer when the board is not reached (offline is not "unavailable")', async () => {
    jest.mocked(api.getFireProtectionBoard).mockRejectedValueOnce(networkError());
    await useFireProtectionStore.getState().fetchBoard();
    expect(useFireProtectionStore.getState().availability).toBe('unknown');
    expect(isFireProtectionUnavailable({ code: 'network', messageKey: 'errors.data.network' })).toBe(false);
    expect(isFireProtectionUnavailable({ code: 'rejected', status: 402, messageKey: 'errors.data.rejected' })).toBe(true);
  });

  it('keeps Core’s localized refusal title for the screen when a command fails', async () => {
    const refusal = new ApiError({ kind: 'http', status: 403, problemType: 'fire_protection_NotWatcher', data: { status: 403, type: 'fire_protection_NotWatcher', title: 'You are not a watcher on this fire watch.' } });
    jest.mocked(api.closeFireWatch).mockRejectedValue(refusal);
    jest.mocked(api.getFireWatch).mockResolvedValue(ok(view()));

    expect(await useFireProtectionStore.getState().closeWatch('w1', 3)).toBeNull();
    expect(useFireProtectionStore.getState().actionFailure).toMatchObject({ error: { code: 'forbidden' }, message: 'You are not a watcher on this fire watch.' });
  });
});

describe('retention', () => {
  it('keeps the watches in use and the newest others up to the cap', () => {
    const record = { a: 1, b: 2, c: 3, d: 4 };
    expect(Object.keys(retainById(record, new Set(['a']), ['d', 'c'], 3)).sort()).toEqual(['a', 'c', 'd']);
    expect(retainById(record, new Set(), [], 10)).toBe(record);
  });

  it('drops the least recently read watch view at the cap, not one read a moment ago', async () => {
    jest.mocked(api.getFireWatch).mockImplementation(async (_ctx, query) => ok(view({ Watch: watch(query.id) })));

    for (let index = 1; index <= FIRE_WATCH_VIEWS_MAX; index++) await useFireProtectionStore.getState().fetchWatch(`w${index}`);
    // w1 is read again (from the device), then a new watch fills the cap.
    await useFireProtectionStore.getState().fetchWatch('w1');
    await useFireProtectionStore.getState().fetchWatch('w-new');

    const kept = Object.keys(useFireProtectionStore.getState().watchesById);
    expect(kept).toHaveLength(FIRE_WATCH_VIEWS_MAX);
    expect(kept).toEqual(expect.arrayContaining(['w-new', 'w1', `w${FIRE_WATCH_VIEWS_MAX}`]));
    expect(kept).not.toContain('w2');
  });
});

const deferred = <T>() => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: Error) => void = () => undefined;

  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });

  return { promise, resolve, reject };
};

const resetStore = async () => {
  await defaultResetRegistry.getStoreResets().get('data.fire-protection')?.('logout');
};

describe('fire protection store: answers from before a sign-out', () => {
  it('a board 404 that lands after a reset does not mark the next session’s module unavailable', async () => {
    const late = deferred<never>();
    jest.mocked(api.getFireProtectionBoard).mockReturnValueOnce(late.promise);
    const reading = useFireProtectionStore.getState().fetchBoard({ bypassCache: true });

    await resetStore();
    useFireProtectionStore.setState({ availability: 'available', myWatches: [summary()] });
    late.reject(httpError(404));
    await reading;

    expect(useFireProtectionStore.getState().availability).toBe('available');
    expect(useFireProtectionStore.getState().myWatches).toHaveLength(1);
  });

  it('a command answered after a reset neither stores its watch nor reads the next session’s watches', async () => {
    const late = deferred<Awaited<ReturnType<typeof api.acceptFireWatch>>>();
    jest.mocked(api.acceptFireWatch).mockReturnValueOnce(late.promise);
    jest.mocked(api.getMyFireWatches).mockClear();
    const accepting = useFireProtectionStore.getState().acceptWatch('w1');

    await resetStore();
    late.resolve(ok(view()));

    await expect(accepting).resolves.toBeNull();
    await flush();
    expect(useFireProtectionStore.getState().watchesById).toEqual({});
    expect(api.getMyFireWatches).not.toHaveBeenCalled();
  });

  it('a command refused after a reset leaves no failure and reads nothing', async () => {
    const late = deferred<never>();
    jest.mocked(api.closeFireWatch).mockReturnValueOnce(late.promise);
    jest.mocked(api.getFireWatch).mockClear();
    const closing = useFireProtectionStore.getState().closeWatch('w1', 3);

    await resetStore();
    late.reject(httpError(403));

    await expect(closing).resolves.toBeNull();
    await flush();
    expect(useFireProtectionStore.getState().actionFailure).toBeNull();
    expect(api.getFireWatch).not.toHaveBeenCalled();
  });
});

describe('fire protection store: a refused round', () => {
  it('takes back the round’s move of the next round even when the reads after the refusal fail', async () => {
    jest.mocked(api.getFireWatch).mockResolvedValueOnce(ok(view({ Overdue: true })));
    jest.mocked(api.getMyFireWatches).mockResolvedValueOnce(ok([summary({ Overdue: true })]));
    await useFireProtectionStore.getState().fetchWatch('w1', { bypassCache: true });
    await useFireProtectionStore.getState().fetchMyWatches({ bypassCache: true });

    runtime.connectivity.setOnline(false);

    const round = buildRoundInput('w1', emptyRoundDraft(FireWatchObservation.AllClear), view(), {
      requestId: '77777777-7777-4777-8777-777777777777',
      recordedOn: new Date(runtime.clock.now()).toISOString(),
      offline: true,
    });

    await useFireProtectionStore.getState().recordRound(round);
    expect(useFireProtectionStore.getState().myWatches[0]?.Overdue).toBe(false);

    jest.mocked(api.recordFireWatchRound).mockRejectedValue(httpError(409));
    jest.mocked(api.getFireWatch).mockRejectedValue(networkError());
    jest.mocked(api.getMyFireWatches).mockRejectedValue(networkError());
    runtime.connectivity.setOnline(true);
    await runtime.outbox.drain();
    await flush();

    const state = useFireProtectionStore.getState();
    expect(state.queuedRounds[round.RequestId]?.state).toBe('rejected');
    expect(state.watchesById.w1).toMatchObject({ Overdue: true, Watch: { NextRoundDueOn: '2026-10-31T12:15:00', LastRoundOn: null } });
    expect(state.myWatches[0]).toMatchObject({ Overdue: true, Watch: { NextRoundDueOn: '2026-10-31T12:15:00' } });
  });

  it('keeps an accepted round’s timing when a later round is refused before any read of the watch succeeds', async () => {
    jest.mocked(api.getFireWatch).mockResolvedValueOnce(ok(view({ Overdue: true })));
    jest.mocked(api.getMyFireWatches).mockResolvedValueOnce(ok([summary({ Overdue: true })]));
    await useFireProtectionStore.getState().fetchWatch('w1', { bypassCache: true });
    await useFireProtectionStore.getState().fetchMyWatches({ bypassCache: true });

    runtime.connectivity.setOnline(false);
    const roundAt = (requestId: string) => buildRoundInput('w1', emptyRoundDraft(FireWatchObservation.AllClear), view(), { requestId, recordedOn: new Date(runtime.clock.now()).toISOString(), offline: true });
    const accepted = roundAt('88888888-8888-4888-8888-888888888888');

    await useFireProtectionStore.getState().recordRound(accepted);
    runtime.clock.advance(5 * 60_000);
    const refused = roundAt('99999999-9999-4999-8999-999999999999');

    await useFireProtectionStore.getState().recordRound(refused);

    jest
      .mocked(api.recordFireWatchRound)
      .mockResolvedValueOnce(ok({ Id: accepted.RequestId, Sequence: 5, PerformedOn: accepted.DeviceRecordedOn, Method: 3, Observation: 1, CheckpointsScanned: 0, CheckpointsTotal: 3, RecordedOffline: true, Late: false }))
      .mockRejectedValueOnce(httpError(409));
    jest.mocked(api.getFireWatch).mockRejectedValue(networkError());
    jest.mocked(api.getMyFireWatches).mockRejectedValue(networkError());
    runtime.connectivity.setOnline(true);
    await runtime.outbox.drain();
    await flush();

    const state = useFireProtectionStore.getState();
    const next = new Date(Date.parse(accepted.DeviceRecordedOn) + 15 * 60_000).toISOString();
    expect(api.recordFireWatchRound).toHaveBeenCalledTimes(2);
    expect(state.queuedRounds[accepted.RequestId]).toBeUndefined();
    expect(state.queuedRounds[refused.RequestId]?.state).toBe('rejected');
    expect(state.watchesById.w1).toMatchObject({ Overdue: false, Watch: { LastRoundOn: new Date(Date.parse(accepted.DeviceRecordedOn)).toISOString(), NextRoundDueOn: next } });
    expect(state.myWatches[0]).toMatchObject({ Overdue: false, Watch: { NextRoundDueOn: next } });
  });
});
