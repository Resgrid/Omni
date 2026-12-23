import { ApiError, V4FailureError } from '@resgrid/api';
import { DurableKv } from '@resgrid/offline';
import { createMemoryKvBackend } from '@resgrid/offline/testing';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { httpError, networkError } from '../../__tests__/helpers';
import { assertV4Success, unwrapItem, unwrapList } from '../envelope';
import { isConnectivityError, toDataError } from '../errors';
import { createKeyedFlight } from '../keyed-flight';
import { classifyDataWriteError } from '../outbox';
import { dataPersistOptions, registerPersistedStore, setDataStorage } from '../persist';
import { DataNotConfiguredError, defaultIdGenerator, getDataApiContext, resetDataRuntimeForTests, setDataLocationProvider } from '../runtime';
import { createSliceRunner, emptySliceMeta, type SliceMeta } from '../slices';
import { gpsFields, statusTimestamps } from '../status-fields';

afterEach(() => resetDataRuntimeForTests());

describe('envelope helpers', () => {
  it('maps not_found to empty and failure to V4FailureError', () => {
    expect(unwrapList({ Data: [1], Status: 'success' })).toEqual([1]);
    expect(unwrapList({ Data: [1], Status: 'not_found' })).toEqual([]);
    expect(unwrapList(null)).toEqual([]);
    expect(unwrapItem({ Data: { a: 1 }, Status: 'NotFound' })).toBeNull();
    expect(() => unwrapList({ Data: [], Status: 'failure' })).toThrow(V4FailureError);
    expect(() => assertV4Success({ Status: 'failure' })).toThrow(V4FailureError);
    expect(assertV4Success({ Status: 'created', Id: '1' })).toEqual({ Status: 'created', Id: '1' });
  });
});

describe('errors and classification', () => {
  it('maps API errors to translatable codes without bodies', () => {
    expect(toDataError(networkError())).toEqual({ code: 'network', messageKey: 'errors.data.network' });
    expect(toDataError(httpError(403))).toMatchObject({ code: 'forbidden', status: 403 });
    expect(toDataError(httpError(409)).code).toBe('conflict');
    expect(toDataError(httpError(503)).code).toBe('server');
    expect(toDataError(new V4FailureError({ Status: 'failure' })).code).toBe('rejected');
    expect(toDataError(new DataNotConfiguredError('api')).code).toBe('not_configured');
    expect(isConnectivityError(toDataError(networkError()))).toBe(true);
  });

  it('classifies writes: network waits, 401 refreshes auth, 4xx dead-letters, 5xx/429 retry', () => {
    expect(classifyDataWriteError(networkError())).toBe('network');
    expect(classifyDataWriteError(httpError(401))).toBe('auth');
    expect(classifyDataWriteError(httpError(400))).toBe('permanent');
    // Core refusing the action itself (a controller's `Unauthorized()`): no refresh changes it, and it must not hold up the queue.
    const refusedAction = 'https://tools.ietf.org/html/rfc9110#section-15.5.2';

    expect(classifyDataWriteError(new ApiError({ kind: 'http', status: 401, problemType: refusedAction, data: { type: refusedAction, status: 401 } }))).toBe('permanent');
    // A session that ended, a verification or a shared-session lock is fixed by signing in, verifying or unlocking: the write waits.
    expect(classifyDataWriteError(new ApiError({ kind: 'http', status: 401, problemType: 'session_revoked', data: { type: 'session_revoked' } }))).toBe('auth');
    expect(classifyDataWriteError(new ApiError({ kind: 'http', status: 401, code: 'shared_session_locked', data: { error: 'shared_session_locked' } }))).toBe('auth');
    // A department lock ends by itself: wait without spending attempts.
    expect(classifyDataWriteError(new ApiError({ kind: 'http', status: 423, problemType: 'department_locked' }))).toBe('network');
    expect(classifyDataWriteError(httpError(429))).toBe('retry');
    expect(classifyDataWriteError(httpError(500))).toBe('retry');
    expect(classifyDataWriteError(new V4FailureError({ Status: 'failure' }))).toBe('permanent');
  });

  it('throws a typed error when the API context is not configured', () => {
    expect(() => getDataApiContext()).toThrow(DataNotConfiguredError);
  });
});

describe('keyed flight', () => {
  it('shares an in-flight request and queues one trailing run for realtime pings', async () => {
    const flight = createKeyedFlight();
    let calls = 0;
    let release: () => void = () => undefined;

    const fn = () =>
      new Promise<number>((resolve) => {
        calls++;
        const n = calls;
        release = () => resolve(n);
      });

    const a = flight.run('k', fn);
    const b = flight.run('k', fn);
    const c = flight.run('k', fn, { trailing: true });
    const d = flight.run('k', fn, { trailing: true });
    expect(a).toBe(b);
    expect(c).toBe(d);
    release();
    await expect(a).resolves.toBe(1);
    await new Promise((resolve) => setImmediate(resolve));
    release();
    await expect(c).resolves.toBe(2);
    expect(calls).toBe(2);
  });
});

describe('slice runner race lanes', () => {
  type State = SliceMeta<'items'> & { applied: string[] };

  const deferred = () => {
    let resolve: (value: string) => void = () => undefined;

    const promise = new Promise<string>((done) => {
      resolve = done;
    });

    return { promise, resolve };
  };

  const setup = () => {
    const store = create<State>(() => ({ ...emptySliceMeta<'items'>(), applied: [] }));
    const runner = createSliceRunner<'items', State>('test', store.setState);

    const run = (fetched: Promise<string>, options: { flightKey: string; raceKey?: string }) =>
      runner.run(
        'items',
        () => fetched,
        (value, current) => ({ applied: [...current.applied, value] }),
        options
      );

    return { applied: () => store.getState().applied, run };
  };

  it('drops an older answer in the same lane, and keeps one in its own lane', async () => {
    const { applied, run } = setup();
    const page = deferred();
    const refresh = deferred();
    const sameLane = run(page.promise, { flightKey: 'page', raceKey: 'items' });
    const newer = run(refresh.promise, { flightKey: 'refresh', raceKey: 'items' });

    page.resolve('page');
    refresh.resolve('refresh');
    await expect(sameLane).resolves.toEqual({ ok: false, stale: true });
    await newer;
    expect(applied()).toEqual(['refresh']);

    const ownLanePage = deferred();
    const laterRefresh = deferred();
    // The flight key is the lane unless one is named, so ids fetched together never drop each other.
    const ownLane = run(ownLanePage.promise, { flightKey: 'older' });
    const refreshed = run(laterRefresh.promise, { flightKey: 'refresh' });

    ownLanePage.resolve('older page');
    laterRefresh.resolve('refresh 2');
    await expect(ownLane).resolves.toEqual({ ok: true, value: 'older page' });
    await refreshed;
    expect(applied()).toEqual(['refresh', 'older page', 'refresh 2']);
  });
});

describe('late-bound persistence', () => {
  it('writes nothing before storage is set, then rehydrates every registered store from it', async () => {
    const useStore = create<{ value: number; loading: boolean; bump: () => void }>()(
      persist((set) => ({ value: 0, loading: false, bump: () => set((s) => ({ value: s.value + 1, loading: true })) }), dataPersistOptions({ name: 'omni-test', partialize: (s) => ({ value: s.value }) }))
    );

    registerPersistedStore('omni-test', useStore);
    const kv = new DurableKv(createMemoryKvBackend('persist-test'));
    kv.set('omni-test', JSON.stringify({ state: { value: 41 }, version: 0 }));
    useStore.getState().bump();
    expect(kv.getString('omni-test')).toContain('41');
    await setDataStorage(kv);
    expect(useStore.getState().value).toBe(41);
    useStore.getState().bump();
    expect(JSON.parse(kv.getString('omni-test') ?? '{}')).toEqual({ state: { value: 42 }, version: 0 });
    await setDataStorage(null);
  });
});

describe('status fields', () => {
  it('stamps the moment of the status and fills GPS from the location provider, never 0,0', () => {
    expect(statusTimestamps(Date.UTC(2026, 9, 31, 12))).toEqual({ Timestamp: '2026-10-31T12:00:00.000Z', TimestampUtc: 'Sat, 31 Oct 2026 12:00:00 GMT' });
    expect(gpsFields().Latitude).toBe('');
    setDataLocationProvider(() => ({ latitude: 39.5, longitude: -104.9, accuracy: 5 }));
    expect(gpsFields()).toMatchObject({ Latitude: '39.5', Longitude: '-104.9', Accuracy: '5', Speed: '' });
    expect(gpsFields({ latitude: 0, longitude: 0 }).Latitude).toBe('');
  });

  it('generates RFC 4122 v4 ids', () => {
    expect(defaultIdGenerator()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
