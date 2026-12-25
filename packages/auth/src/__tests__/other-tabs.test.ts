import { CONTRACT_KEYS } from '@resgrid/offline';

import { runExclusively, WEB_LOCK_WAIT_MS } from '../runtime/web-lock';
import { refreshEngine, useAuthStore } from '../session/auth-store';
import { followOtherTabs, followStoredSession } from '../session/other-tabs';
import { __setPlatformOS } from './fakes/react-native';
import { flush, type Harness, setupHarness } from './helpers/harness';
import { accessToken, idToken, tokenResponse } from './helpers/jwt';

const inAnHour = (): number => Math.floor(Date.now() / 1000) + 3600;

interface StoredSession {
  accessToken: string | null;
  refreshToken: string | null;
  userId: string | null;
}

describe('tabs that share one stored session (web)', () => {
  let h: Harness;

  const authKv = () => h.storage.instances.get(CONTRACT_KEYS.authStore) ?? h.storage.main;
  // SAFETY: every test stores a session under this key before reading it back.
  const stored = (): StoredSession => (authKv().getJSON<{ state: StoredSession }>(CONTRACT_KEYS.authStore) as { state: StoredSession }).state;

  /** What another tab of this site writes. */
  const otherTabStores = (session: Partial<StoredSession>): void => {
    authKv().setJSON(CONTRACT_KEYS.authStore, { state: { accessToken: null, refreshToken: null, userId: null, status: 'signedIn', ...session }, version: 0 });
  };

  beforeEach(async () => {
    __setPlatformOS('web');
    h = setupHarness('unit');
    h.server.on('POST', '/connect/token', { data: tokenResponse() });
    await useAuthStore.getState().login({ username: 'member', password: 'pw' });
  });

  afterEach(() => {
    __setPlatformOS('ios');
    refreshEngine.endSession();
  });

  it('takes over the tokens another tab refreshed, for the same member', () => {
    const restart = jest.fn();
    otherTabStores({ accessToken: accessToken(inAnHour()), refreshToken: 'refresh-2', userId: 'user-1' });
    followStoredSession(restart);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', refreshToken: 'refresh-2' });
    expect(refreshEngine.isScheduled()).toBe(true);
    expect(restart).not.toHaveBeenCalled();
  });

  it('restarts when the member signed out in another tab, or someone else signed in there', () => {
    const restart = jest.fn();
    otherTabStores({});
    followStoredSession(restart);
    otherTabStores({ accessToken: accessToken(inAnHour(), 'user-2'), refreshToken: 'refresh-b', userId: 'user-2' });
    followStoredSession(restart);
    expect(restart).toHaveBeenCalledTimes(2);
  });

  it('never stores its tokens over another member’s session', () => {
    otherTabStores({ accessToken: accessToken(inAnHour(), 'user-2'), refreshToken: 'refresh-b', userId: 'user-2' });
    useAuthStore.setState({ accessToken: accessToken(inAnHour()), refreshToken: 'refresh-late' });
    expect(stored()).toMatchObject({ refreshToken: 'refresh-b', userId: 'user-2' });
  });

  it('never puts its session back after another tab signed out, until a member signs in on it', async () => {
    otherTabStores({});
    useAuthStore.setState({ accessToken: accessToken(inAnHour()), refreshToken: 'refresh-late' });
    expect(stored().refreshToken).toBeNull();
    authKv().delete(CONTRACT_KEYS.authStore);
    useAuthStore.setState({ refreshToken: 'refresh-later' });
    expect(authKv().contains(CONTRACT_KEYS.authStore)).toBe(false);

    await useAuthStore.getState().login({ username: 'member', password: 'pw' });
    expect(stored().userId).toBe('user-1');
  });

  it('a signed-out tab’s login page does not clear another tab’s session, and signing in there replaces it', async () => {
    await useAuthStore.getState().logout();
    expect(stored().refreshToken).toBeNull();
    otherTabStores({ accessToken: accessToken(inAnHour(), 'user-2'), refreshToken: 'refresh-b', userId: 'user-2' });
    useAuthStore.setState({ status: 'loading' });
    useAuthStore.setState({ status: 'error', error: 'invalid_credentials' });
    expect(stored().refreshToken).toBe('refresh-b');

    h.server.on('POST', '/connect/token', { data: tokenResponse({ refresh_token: 'refresh-c', id_token: idToken('user-3') }) });
    await useAuthStore.getState().login({ username: 'third', password: 'pw' });
    expect(stored()).toMatchObject({ refreshToken: 'refresh-c', userId: 'user-3' });
  });

  it('uses the token another tab already renewed instead of spending the old refresh token again', async () => {
    const before = h.server.requestsTo('POST', '/connect/token').length;
    otherTabStores({ accessToken: accessToken(inAnHour()), refreshToken: 'refresh-2', userId: 'user-1' });
    await expect(useAuthStore.getState().refreshAccessToken()).resolves.toBe(true);
    expect(h.server.requestsTo('POST', '/connect/token')).toHaveLength(before);
    expect(useAuthStore.getState().refreshToken).toBe('refresh-2');
  });

  it('refreshes with the newer refresh token when the access token stored with it has lapsed too', async () => {
    otherTabStores({ accessToken: accessToken(1), refreshToken: 'refresh-2', userId: 'user-1' });
    h.server.on('POST', '/connect/token', { data: tokenResponse({ refresh_token: 'refresh-3' }) });
    await expect(useAuthStore.getState().refreshAccessToken()).resolves.toBe(true);
    expect(h.server.requestsTo('POST', '/connect/token').slice(-1)[0].body.refresh_token).toBe('refresh-2');
    expect(stored().refreshToken).toBe('refresh-3');
  });

  it('listens to this site’s storage only on the web', () => {
    const listeners = new Map<string, (event: { key: string | null }) => void>();
    const target = { addEventListener: jest.fn((name: string, listener: (event: { key: string | null }) => void) => listeners.set(name, listener)), removeEventListener: jest.fn() };
    const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', { value: target, configurable: true });

    try {
      const restart = jest.fn();
      const stop = followOtherTabs(restart);
      otherTabStores({});
      listeners.get('storage')?.({ key: 'ResgridUnit\\calls-storage' });
      expect(restart).not.toHaveBeenCalled();
      listeners.get('storage')?.({ key: `ResgridUnit\\${CONTRACT_KEYS.authStore}` });
      expect(restart).toHaveBeenCalledTimes(1);
      stop();
      expect(target.removeEventListener).toHaveBeenCalled();

      __setPlatformOS('android');
      target.addEventListener.mockClear();
      followOtherTabs(restart);
      expect(target.addEventListener).not.toHaveBeenCalled();
    } finally {
      if (original) Object.defineProperty(globalThis, 'window', original);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  });
});

describe('runExclusively (Web Locks)', () => {
  type Grant = (name: string, options: { signal: AbortSignal }, task: () => Promise<string>) => Promise<string>;

  const withLocks = async (request: Grant, body: () => Promise<void>): Promise<void> => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { value: { locks: { request } }, configurable: true });

    try {
      await body();
    } finally {
      if (original) Object.defineProperty(globalThis, 'navigator', original);
      else Reflect.deleteProperty(globalThis, 'navigator');
    }
  };

  beforeEach(() => __setPlatformOS('web'));

  afterEach(() => {
    __setPlatformOS('ios');
    jest.useRealTimers();
  });

  it('runs one tab’s task at a time', async () => {
    let queue: Promise<unknown> = Promise.resolve();
    const order: string[] = [];

    const task = (name: string) => async (): Promise<string> => {
      order.push(`${name} starts`);
      await flush(3);
      order.push(`${name} ends`);

      return name;
    };

    await withLocks(
      (_name, _options, run) => {
        const turn = queue.then(run);
        queue = turn;

        return turn;
      },
      async () => {
        await expect(Promise.all([runExclusively('refresh', task('a')), runExclusively('refresh', task('b'))])).resolves.toEqual(['a', 'b']);
      }
    );
    expect(order).toEqual(['a starts', 'a ends', 'b starts', 'b ends']);
  });

  it('goes ahead when the tab holding the lock has hung, and runs the task once', async () => {
    jest.useFakeTimers();
    const task = jest.fn(async () => 'done');

    await withLocks(
      (_name, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
      async () => {
        const running = runExclusively('refresh', task);
        await jest.advanceTimersByTimeAsync(WEB_LOCK_WAIT_MS - 1);
        expect(task).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(1);
        await expect(running).resolves.toBe('done');
      }
    );
    expect(task).toHaveBeenCalledTimes(1);
  });
});
