import { getActiveCalls, getAllCallPriorities, getAllCallTypes, getAllPendingScheduledCalls, getCall, getCallExtraData, getCallLocationHistory, getNewCallData, getPendingCalls, saveCall } from '@resgrid/api';
import type { CallResultData } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, type DataTestRuntime, flush, httpError, manifest, networkError, notFound, ok, persisted } from '../../__tests__/helpers';
import { setDataStorage } from '../../core/persist';
import { setDataVariant } from '../../core/runtime';
import { CALL_CREATE_EVENT, CALL_EXTRAS_PREFETCH_CONCURRENCY, configureCallsCachePolicy, selectActiveCalls, selectCallListWithQueued, selectUnacknowledgedSyncedCalls, useCallsStore } from '../calls-store';

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  getActiveCalls: jest.fn(),
  getAllCallPriorities: jest.fn(),
  getAllCallTypes: jest.fn(),
  getCallExtraData: jest.fn(),
  getNewCallData: jest.fn(),
  getPendingCalls: jest.fn(),
  getAllPendingScheduledCalls: jest.fn(),
  saveCall: jest.fn(),
  getCall: jest.fn(),
  getCallLocationHistory: jest.fn(),
}));

const call = (CallId: string, overrides: Partial<CallResultData> = {}): CallResultData =>
  ({ CallId, Name: `Call ${CallId}`, State: 0, Number: `C-${CallId}`, LoggedOnUtc: '2026-10-31T11:00:00Z', ...overrides }) as CallResultData;

const request = { name: 'Structure fire', nature: 'Smoke showing', priority: 2, latitude: 39.1, longitude: -104.8, address: '1 Main St' };

let runtime: DataTestRuntime;

beforeEach(async () => {
  jest.mocked(getActiveCalls).mockResolvedValue(ok([call('1'), call('2')]) as never);
  jest.mocked(getAllCallPriorities).mockResolvedValue(ok([{ Id: 1, Name: 'High' }]) as never);
  jest.mocked(getAllCallTypes).mockResolvedValue(ok([{ Id: 'a', Name: 'Fire' }]) as never);
  jest.mocked(getCallExtraData).mockResolvedValue(ok({ Dispatches: [] }) as never);
  jest.mocked(getCallLocationHistory).mockResolvedValue(ok({ Calls: [] }) as never);
  configureCallsCachePolicy(null);
  runtime = await createDataTestRuntime({ variant: 'unit' });
  await defaultResetRegistry.getStoreResets().get('data.calls')?.('logout');
});

describe('calls store: fetch', () => {
  it('loads calls, priorities and types into separate slices', async () => {
    await useCallsStore.getState().init();
    const state = useCallsStore.getState();
    // Logged at the same time: the newer (higher) call id first.
    expect(state.calls.map((c) => c.CallId)).toEqual(['2', '1']);
    expect(state.callPriorities).toHaveLength(1);
    expect(state.callTypes).toHaveLength(1);
    expect(state.loading.calls).toBe(false);
    expect(state.errors.calls).toBeNull();
    expect(state.fetchedAt.calls).toBe(runtime.clock.now());
  });

  it('keeps Core’s "No Type" placeholder out of the call types, whichever endpoint filled them', async () => {
    const fire = { Id: '26', Name: 'Structure Fire' };
    // SAFETY: a GetAllCallTypes envelope with only the fields the store reads.
    jest.mocked(getAllCallTypes).mockResolvedValue(ok([{ Id: '0', Name: 'No Type' }, fire]) as never);
    await useCallsStore.getState().fetchCallTypes();
    expect(useCallsStore.getState().callTypes).toEqual([fire]);
  });

  it('keeps the active calls newest first whatever order the server sends (every call list and picker reads this order)', async () => {
    // SAFETY: a GetActiveCalls envelope with only the fields the order reads.
    jest.mocked(getActiveCalls).mockResolvedValue(ok([call('7', { LoggedOnUtc: '2026-10-31T08:00:00Z' }), call('9', { LoggedOnUtc: '2026-10-31T10:00:00' }), call('8', { LoggedOnUtc: '2026-10-31T09:00:00Z' })]) as never);
    await useCallsStore.getState().fetchCalls();
    expect(useCallsStore.getState().calls.map((c) => c.CallId)).toEqual(['9', '8', '7']);
    expect(selectActiveCalls(useCallsStore.getState()).map((c) => c.CallId)).toEqual(['9', '8', '7']);
  });

  it('places a synced queued call by its logged time, not at the top', async () => {
    await useCallsStore.getState().fetchCalls();
    useCallsStore
      .getState()
      .replaceQueuedCall('local-1', call('3', { LoggedOnUtc: '2026-10-31T10:00:00Z' }), { localId: 'local-1', callId: '3', number: 'C-3', syncedAt: runtime.clock.now(), possibleDuplicate: false, duplicateCallIds: [] });
    expect(useCallsStore.getState().calls.map((c) => c.CallId)).toEqual(['2', '1', '3']);
  });

  it('records a translatable error code per slice and keeps the other slices', async () => {
    jest.mocked(getAllCallTypes).mockRejectedValue(networkError());
    await useCallsStore.getState().init();
    const state = useCallsStore.getState();
    expect(state.calls).toHaveLength(2);
    expect(state.errors.types).toEqual({ code: 'network', messageKey: 'errors.data.network' });
    expect(state.errors.calls).toBeNull();
  });

  it('treats a not_found envelope as an empty list, not an error', async () => {
    jest.mocked(getActiveCalls).mockResolvedValue(notFound([]) as never);
    await useCallsStore.getState().fetchCalls();
    expect(useCallsStore.getState().calls).toEqual([]);
    expect(useCallsStore.getState().errors.calls).toBeNull();
  });

  it('turns a failure envelope into a rejected error', async () => {
    jest.mocked(getActiveCalls).mockResolvedValue({ Data: [], Status: 'failure' } as never);
    await useCallsStore.getState().fetchCalls();
    expect(useCallsStore.getState().errors.calls?.code).toBe('rejected');
  });

  it('passes bypassCache to the cached endpoint as forceRefresh (realtime pings)', async () => {
    await useCallsStore.getState().fetchCalls({ bypassCache: true });
    expect(getActiveCalls).toHaveBeenLastCalledWith(expect.anything(), { forceRefresh: true });
    await useCallsStore.getState().fetchCalls();
    expect(getActiveCalls).toHaveBeenLastCalledWith(expect.anything(), { forceRefresh: false });
  });

  it('always bypasses the cache on the Dispatch console variant', async () => {
    setDataVariant(manifest('dispatch'));
    await useCallsStore.getState().fetchCalls();
    expect(getActiveCalls).toHaveBeenLastCalledWith(expect.anything(), { forceRefresh: true });
  });

  it('loads Unit/IC new-call form data and dedupes per-call dispatches (IC)', async () => {
    jest.mocked(getNewCallData).mockResolvedValue(ok({ Priorities: [{ Id: 9 }], CallTypes: [], DestinationPois: [{ PoiId: 3 }], PoiTypes: [{ PoiTypeId: 1 }] }) as never);
    jest.mocked(getCallExtraData).mockResolvedValue(
      ok({
        Dispatches: [
          { Id: 'u1', Name: 'Engine 1' },
          { Id: 'u1', Name: 'Engine 1' },
        ],
      }) as never
    );
    await useCallsStore.getState().fetchCallFormData();
    await useCallsStore.getState().fetchCallDispatches(['1']);
    const state = useCallsStore.getState();
    expect(state.destinationPois).toHaveLength(1);
    expect(state.callPriorities[0].Id).toBe(9);
    expect(state.callDispatches['1']).toHaveLength(1);
  });

  it('does not cache a failed dispatch fetch as empty (Unit)', async () => {
    jest.mocked(getCallExtraData).mockRejectedValue(networkError());
    await useCallsStore.getState().fetchCallDispatches(['1']);
    expect(useCallsStore.getState().callDispatches['1']).toBeUndefined();
  });

  it('reads each open call once, a few at a time, into both the dispatches and the extras', async () => {
    const ids = Array.from({ length: 12 }, (_, index) => `${index + 1}`);
    let inFlight = 0;
    let peak = 0;

    jest.mocked(getCallExtraData).mockClear();
    jest.mocked(getCallExtraData).mockImplementation(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await flush();
      inFlight -= 1;

      // SAFETY: a GetCallExtraData envelope with only the field the store reads.
      return ok({ Dispatches: [{ Id: 'u1', Name: 'Engine 1' }] }) as never;
    });
    await useCallsStore.getState().fetchCallDispatches(ids, { bypassCache: true });

    expect(getCallExtraData).toHaveBeenCalledTimes(12);
    expect(peak).toBeLessThanOrEqual(CALL_EXTRAS_PREFETCH_CONCURRENCY);
    expect(Object.keys(useCallsStore.getState().callDispatches)).toHaveLength(12);
    expect(Object.keys(useCallsStore.getState().callExtrasById)).toHaveLength(12);
  });

  it('shows a unit added after the first extras read: a later read replaces dispatches and extras together', async () => {
    // SAFETY: GetCallExtraData envelopes with only the field the store reads.
    jest.mocked(getCallExtraData).mockResolvedValue(ok({ Dispatches: [{ Id: 'u1', Name: 'Engine 1' }] }) as never);
    await useCallsStore.getState().fetchCallExtraData('1');
    // SAFETY: as above.
    jest.mocked(getCallExtraData).mockResolvedValue(
      ok({
        Dispatches: [
          { Id: 'u1', Name: 'Engine 1' },
          { Id: 'u2', Name: 'Medic 2' },
        ],
      }) as never
    );
    runtime.clock.advance(1000);
    await useCallsStore.getState().fetchCallDispatches(['1'], { bypassCache: true });

    expect(useCallsStore.getState().callDispatches['1']).toHaveLength(2);
    expect(useCallsStore.getState().callExtrasById['1'].Dispatches).toHaveLength(2);
  });

  it('evicts per-call extras for calls that are no longer open', async () => {
    await useCallsStore.getState().fetchCalls();
    await useCallsStore.getState().fetchCallDispatches(['1', '2']);
    expect(Object.keys(useCallsStore.getState().callExtrasById)).toEqual(['1', '2']);
    jest.mocked(getActiveCalls).mockResolvedValue(ok([call('2')]) as never);
    await useCallsStore.getState().fetchCalls();
    expect(Object.keys(useCallsStore.getState().callExtrasById)).toEqual(['2']);
  });

  it('refreshes the pending list always and the scheduled list only once loaded (Dispatch)', async () => {
    jest.mocked(getPendingCalls).mockResolvedValue(ok([call('p', { State: 8 })]) as never);
    jest.mocked(getAllPendingScheduledCalls).mockResolvedValue(ok([call('s')]) as never);
    await useCallsStore.getState().refreshQueuedCallLists();
    expect(getAllPendingScheduledCalls).not.toHaveBeenCalled();
    await useCallsStore.getState().fetchScheduledCalls();
    await useCallsStore.getState().refreshQueuedCallLists();
    expect(getAllPendingScheduledCalls).toHaveBeenCalledTimes(2);
    expect(useCallsStore.getState().pendingCalls).toHaveLength(1);
  });
});

describe('calls store: persistence and reset', () => {
  it('persists data and sync metadata only (no loading flags or errors)', async () => {
    await useCallsStore.getState().fetchCalls();
    const blob = persisted(runtime.kv, 'calls-storage');
    expect(blob?.version).toBe(1);
    expect(Object.keys(blob?.state ?? {})).toEqual(expect.arrayContaining(['calls', 'queuedCalls', 'fetchedAt']));
    expect(blob?.state).not.toHaveProperty('loading');
    expect(blob?.state).not.toHaveProperty('errors');
  });

  it("migrates IC's v0 calls-storage (lastFetchedAt) on rehydrate", async () => {
    runtime.kv.set('calls-storage', JSON.stringify({ state: { calls: [call('legacy')], callPriorities: [], callTypes: [], callDispatches: {}, lastFetchedAt: 1234 }, version: 0 }));
    await setDataStorage(runtime.kv);
    expect(useCallsStore.getState().calls[0].CallId).toBe('legacy');
    expect(useCallsStore.getState().fetchedAt.calls).toBe(1234);
  });

  it('restores calls a build that kept the server order persisted newest first, with no fetch (offline start)', async () => {
    const calls = [call('5', { LoggedOnUtc: '2026-11-07T08:00:00Z' }), call('7', { LoggedOnUtc: '2026-11-07T10:00:00Z' }), call('6', { LoggedOnUtc: '2026-11-07T09:00:00' })];
    runtime.kv.set('calls-storage', JSON.stringify({ state: { calls, queuedCalls: {}, fetchedAt: { calls: 1234 } }, version: 1 }));
    await setDataStorage(runtime.kv);
    expect(getActiveCalls).not.toHaveBeenCalled();
    expect(useCallsStore.getState().calls.map((c) => c.CallId)).toEqual(['7', '6', '5']);
    expect(useCallsStore.getState().fetchedAt.calls).toBe(1234);
  });

  it('rehydrates an empty store when nothing was persisted', async () => {
    runtime.kv.delete('calls-storage');
    await setDataStorage(runtime.kv);
    expect(useCallsStore.getState().calls).toEqual([]);
    expect(useCallsStore.getState().queuedCalls).toEqual({});
  });

  it('resets on wipe and drops answers that land after the reset', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    jest.mocked(getActiveCalls).mockImplementation(() => new Promise((r) => (resolve = r)) as never);
    const pending = useCallsStore.getState().fetchCalls();
    await defaultResetRegistry.getStoreResets().get('data.calls')?.('logout');
    resolve(ok([call('late')]));
    await pending;
    expect(useCallsStore.getState().calls).toEqual([]);
  });
});

describe('offline call creation', () => {
  it('online: sends SaveCall with the client GUID as idempotency key and keeps no queued record', async () => {
    jest.mocked(saveCall).mockResolvedValue({ Id: '500', Status: 'success' } as never);
    jest.mocked(getCall).mockResolvedValue(ok(call('500', { Number: '26-500' })) as never);
    jest.mocked(getActiveCalls).mockResolvedValue(ok([call('500', { Number: '26-500' }), call('1')]) as never);
    const result = await useCallsStore.getState().createCall(request);
    expect(result.outcome).toBe('sent');
    expect(saveCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ Name: 'Structure fire', Geolocation: '39.1,-104.8', IdempotencyKey: result.id, ClientCallId: result.id }));
    await flush();
    const state = useCallsStore.getState();
    expect(state.queuedCalls).toEqual({});
    expect(state.calls[0].CallId).toBe('500');
    expect(state.syncedCalls[result.id]).toMatchObject({ callId: '500', number: '26-500', possibleDuplicate: false });
  });

  it('offline: keeps a local "queued" record shown in the call list, then the server call replaces it on drain', async () => {
    runtime.connectivity.setOnline(false);
    await useCallsStore.getState().fetchCalls();
    const result = await useCallsStore.getState().createCall(request);
    expect(result.outcome).toBe('queued');
    expect(saveCall).not.toHaveBeenCalled();

    const list = selectCallListWithQueued(useCallsStore.getState());
    expect(list[0]).toMatchObject({ CallId: result.id, Number: '', Name: 'Structure fire', queued: { localId: result.id, state: 'queued' } });
    expect(persisted(runtime.kv, 'calls-storage')?.state.queuedCalls).toHaveProperty(result.id);

    jest.mocked(saveCall).mockResolvedValue({ Id: '501', Status: 'success' } as never);
    jest.mocked(getCall).mockResolvedValue(ok(call('501', { Number: '26-501' })) as never);
    runtime.connectivity.setOnline(true);
    const drain = await runtime.outbox.drain();
    expect(drain.sent).toEqual([result.id]);
    await flush();

    const state = useCallsStore.getState();
    expect(state.queuedCalls[result.id]).toBeUndefined();
    expect(selectCallListWithQueued(state).some((item) => item.queued)).toBe(false);
    expect(selectUnacknowledgedSyncedCalls(state)).toEqual([expect.objectContaining({ localId: result.id, callId: '501', number: '26-501' })]);
    useCallsStore.getState().acknowledgeSyncedCall(result.id);
    expect(selectUnacknowledgedSyncedCalls(useCallsStore.getState())).toEqual([]);
  });

  it('offline: a queued call shows its location POI, free destination and route as the server would return them (Core M0322)', async () => {
    runtime.connectivity.setOnline(false);

    const result = await useCallsStore
      .getState()
      .createCall({ ...request, locationPoiId: 7, destinationAddress: '12 Main St', destinationGeolocation: { latitude: 39.5, longitude: -119.8 }, destinationWhat3Words: 'a.b.c', routePlanId: 'rp-1' });

    const queued = selectCallListWithQueued(useCallsStore.getState()).find((item) => item.CallId === result.id);

    expect(queued).toMatchObject({
      LocationPoiId: 7,
      DestinationPoiId: null,
      DestinationAddress: '12 Main St',
      DestinationLatitude: 39.5,
      DestinationLongitude: -119.8,
      DestinationGeolocation: '39.5,-119.8',
      DestinationWhat3Words: 'a.b.c',
      RoutePlanId: 'rp-1',
    });
  });

  it('network failure while online keeps the call queued (not rejected)', async () => {
    jest.mocked(saveCall).mockRejectedValue(networkError());
    const result = await useCallsStore.getState().createCall(request);
    expect(result.outcome).toBe('queued');
    expect(useCallsStore.getState().queuedCalls[result.id].state).toBe('queued');
  });

  it('a 409 (Core still saving an earlier send with the same IdempotencyKey) keeps the call queued and retries it', async () => {
    // SAFETY: a SaveCall success envelope; the handler reads only Id and Status.
    jest
      .mocked(saveCall)
      .mockRejectedValueOnce(httpError(409))
      .mockResolvedValue({ Id: '504', Status: 'success' } as never);
    // SAFETY: a GetCall success envelope around the test call fixture; the handler reads only Data.
    jest.mocked(getCall).mockResolvedValue(ok(call('504')) as never);

    const result = await useCallsStore.getState().createCall(request);

    expect(result.outcome).toBe('queued');
    expect(useCallsStore.getState().queuedCalls[result.id].state).toBe('queued');

    runtime.clock.advance(60_000);
    const drain = await runtime.outbox.drain();
    await flush();

    expect(drain.sent).toEqual([result.id]);
    expect(saveCall).toHaveBeenCalledTimes(2);
    expect(saveCall).toHaveBeenNthCalledWith(1, expect.anything(), expect.objectContaining({ IdempotencyKey: result.id }));
    expect(saveCall).toHaveBeenNthCalledWith(2, expect.anything(), expect.objectContaining({ IdempotencyKey: result.id }));
    expect(useCallsStore.getState().queuedCalls[result.id]).toBeUndefined();
  });

  it('a server rejection stays in Pending sync (dead-lettered) with the local record marked rejected, and can be corrected', async () => {
    jest.mocked(saveCall).mockRejectedValue(httpError(400));
    const result = await useCallsStore.getState().createCall(request);
    expect(result.outcome).toBe('rejected');
    expect(useCallsStore.getState().queuedCalls[result.id].state).toBe('rejected');
    const [row] = await runtime.rows();
    expect(row).toMatchObject({ id: result.id, type: CALL_CREATE_EVENT, state: 'dead' });

    jest.mocked(saveCall).mockResolvedValue({ Id: '502', Status: 'success' } as never);
    jest.mocked(getCall).mockResolvedValue(ok(call('502')) as never);
    const corrected = await useCallsStore.getState().correctQueuedCall(result.id, { ...request, name: 'Structure fire (corrected)' });
    expect(corrected).toEqual({ outcome: 'sent', id: result.id });
    await flush();
    expect(saveCall).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ Name: 'Structure fire (corrected)', IdempotencyKey: result.id }));
    expect(useCallsStore.getState().queuedCalls[result.id]).toBeUndefined();
  });

  it('says when the server refuses the corrected call too, and that a call no longer queued cannot be corrected', async () => {
    jest.mocked(saveCall).mockRejectedValue(httpError(422));
    const result = await useCallsStore.getState().createCall(request);
    await expect(useCallsStore.getState().correctQueuedCall(result.id, { ...request, name: 'Still wrong' })).resolves.toEqual({ outcome: 'rejected', id: result.id });
    expect(useCallsStore.getState().queuedCalls[result.id]).toMatchObject({ state: 'rejected', request: { name: 'Still wrong' } });
    await expect(useCallsStore.getState().correctQueuedCall('gone', request)).resolves.toBeNull();
  });

  it('discarding a rejected call from Pending sync removes the local record', async () => {
    jest.mocked(saveCall).mockRejectedValue(httpError(422));
    const result = await useCallsStore.getState().createCall(request);
    await runtime.outbox.discard(result.id, { confirmed: true });
    expect(useCallsStore.getState().queuedCalls[result.id]).toBeUndefined();
  });

  it('flags a possible duplicate after sync (another call at the location within the window)', async () => {
    jest.mocked(saveCall).mockResolvedValue({ Id: '503', Status: 'success' } as never);
    jest.mocked(getCall).mockResolvedValue(ok(call('503')) as never);
    jest.mocked(getCallLocationHistory).mockResolvedValue(
      ok({
        Calls: [
          { CallId: '503', State: 0, LoggedOnUtc: '2026-10-31T12:00:00Z' },
          { CallId: '77', State: 1, LoggedOnUtc: '2026-10-31T11:40:00' },
          { CallId: '12', State: 1, LoggedOnUtc: '2026-10-01T11:40:00Z' },
        ],
      }) as never
    );
    const result = await useCallsStore.getState().createCall(request);
    await flush();
    expect(useCallsStore.getState().syncedCalls[result.id]).toMatchObject({ possibleDuplicate: true, duplicateCallIds: ['77'] });
  });

  it("is never replayed by another user's session", async () => {
    runtime.connectivity.setOnline(false);
    const result = await useCallsStore.getState().createCall(request);
    runtime.setScope({ server: 'https://api.resgrid.com', departmentId: 1, userId: 'user-b' });
    runtime.connectivity.setOnline(true);
    const drain = await runtime.outbox.drain();
    expect(drain.sent).toEqual([]);
    expect(drain.held).toBe(1);
    expect(saveCall).not.toHaveBeenCalled();
    expect(result.outcome).toBe('queued');
  });
});
