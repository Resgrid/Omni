// Push on the web and desktop editions (push-notification.web.ts), ported from Unit's push-notification.web tests and
// generalized to every push subject: a browser mints an FCM web token, Electron gets one from its main process through
// the preload bridge, either registers as Platform 3; every SDK/IPC step has its own timeout; a registration never
// outlives its session.
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { configureNotificationSounds } from '../notification-sound';
import { usePushNotificationModalStore } from '../push-modal-store';
import * as web from '../push-notification.web';
import { onPushReceived, resetPushReceivedListenersForTests } from '../push-received';
import { getPushRegistrationStatus, resetPushRegistrationStatus } from '../push-status';
import { onPushTokenRegistered, resetPushTokenListenersForTests } from '../push-token-listeners';
import type { PushRegistrationTrigger } from '../push-types';
import { PUSH_REGISTRATION_CHECK_INTERVAL_MS, PUSH_REGISTRATION_REFRESH_MS } from '../registration-refresh';
import { PENDING_SIGN_OUT_MAX_AGE_MS } from '../registration-storage';
import { BASE_API_URL, configureForTest, defaultSession, flush, flushAll, selectVariant, type TestContext } from './helpers';
import { routerPushWithRetry } from './mocks/core';
import * as audio from './mocks/expo-audio';

const mockFirebaseGetToken = jest.fn(async (..._args: unknown[]) => 'browser-token');
const mockFirebaseDeleteToken = jest.fn(async (..._args: unknown[]) => true);

jest.mock('firebase/app', () => ({ getApps: () => [], initializeApp: (_config: unknown, name: string) => ({ name }) }));

jest.mock('firebase/messaging', () => ({
  isSupported: async () => true,
  getMessaging: () => 'messaging',
  getToken: (...args: unknown[]) => mockFirebaseGetToken(...args),
  deleteToken: (...args: unknown[]) => mockFirebaseDeleteToken(...args),
}));

const rn = jest.requireMock('react-native') as { Platform: { OS: string } };
const globals = globalThis as unknown as Record<string, unknown>;

const firebaseConfig = { apiKey: 'api-key', projectId: 'resgrid-web', messagingSenderId: '343968022249', appId: '1:343968022249:web:abc', vapidKey: 'BVapid' };

let ctx: TestContext;
let webConfig: typeof firebaseConfig | null;
let storage: Map<string, string>;
let worker: { scriptURL: string; postMessage: jest.Mock };
let serviceWorkerListeners: ((event: { data: unknown }) => void)[];
let permission: NotificationPermission;
let requestPermission: jest.Mock;
let clickListeners: Set<() => void>;
let visibilityListeners: Set<() => void>;

/** The page's visibility as the fake document reports it. */
let pageVisibility: 'visible' | 'hidden';
let fetchMock: jest.Mock;
let getWorkerRegistrations: jest.Mock;

const registrations = () => ctx.api.requests.filter((request) => request.url.startsWith('/Devices/Register'));
const webUnregistrations = () => ctx.api.requests.filter((request) => request.url === '/Devices/UnRegisterWebPush');
const clickPage = () => [...clickListeners].forEach((listener) => listener());
const modal = () => usePushNotificationModalStore.getState();

interface PendingSignOutView {
  id: string;
  accessToken: string | null;
  registration?: { token: string; unitId?: string } | null;
}

const pendingSignOuts = (): PendingSignOutView[] | null => JSON.parse(storage.get(web.WEB_PUSH_PENDING_SIGN_OUT_KEY) ?? 'null');

/** Core's answer to UnRegisterWebPush: HTTP 200 either way, the outcome in `Status`. */
const webUnregisterAnswer = (status: 'Success' | 'Failure') => ({ ok: true, status: 200, json: async () => ({ Status: status }) });

function holdNextMint(): () => Promise<(token: string) => void> {
  const held: { release?: (token: string) => void } = {};
  mockFirebaseGetToken.mockImplementationOnce(() => new Promise<string>((resolve) => (held.release = resolve)));

  return async () => {
    while (!held.release) await flush();

    return held.release;
  };
}

function installBrowser(): void {
  storage = new Map();
  worker = { scriptURL: 'https://app.test/service-worker.js', postMessage: jest.fn() };
  serviceWorkerListeners = [];
  permission = 'default';
  requestPermission = jest.fn(async () => permission);
  const registration = { active: worker, pushManager: { getSubscription: async () => null } };
  getWorkerRegistrations = jest.fn(async () => [registration]);
  globals.window = globalThis;
  globals.isSecureContext = true;
  globals.PushManager = function PushManager() {};

  globals.Notification = {
    get permission() {
      return permission;
    },
    requestPermission: () => requestPermission(),
  };
  globals.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  };
  clickListeners = new Set();
  visibilityListeners = new Set();

  const documentListeners = new Map<string, Set<() => void>>([
    ['click', clickListeners],
    ['visibilitychange', visibilityListeners],
  ]);

  pageVisibility = 'visible';
  globals.document = {
    get visibilityState() {
      return pageVisibility;
    },
    hasFocus: () => true,
    addEventListener: (type: string, listener: () => void) => documentListeners.get(type)?.add(listener),
    removeEventListener: (type: string, listener: () => void) => documentListeners.get(type)?.delete(listener),
  };
  globals.electronAPI = undefined;
  globals.__ELECTRON__ = undefined;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      userAgent: 'Mozilla/5.0',
      serviceWorker: {
        controller: null,
        ready: Promise.resolve(registration),
        register: jest.fn(async () => registration),
        getRegistrations: getWorkerRegistrations,
        addEventListener: (_type: string, listener: (event: { data: unknown }) => void) => serviceWorkerListeners.push(listener),
        removeEventListener: jest.fn(),
      },
    },
  });
}

beforeEach(() => {
  rn.Platform.OS = 'web';
  selectVariant('unit');
  installBrowser();
  web.resetWebPushForTests();
  resetPushRegistrationStatus();
  usePushNotificationModalStore.setState({ isOpen: false, notification: null });
  mockFirebaseGetToken.mockImplementation(async () => 'browser-token');
  routerPushWithRetry.mockImplementation(async () => undefined);
  webConfig = { ...firebaseConfig };
  ctx = configureForTest({ getWebPushConfig: () => webConfig, getAccessToken: () => 'access-token' });
  fetchMock = jest.fn(async () => ({ ok: true }));
  globals.fetch = fetchMock;
});

afterEach(() => {
  jest.useRealTimers();
});

describe('browser', () => {
  it('registers nothing, and never asks, while Core has no Firebase web app configured', async () => {
    webConfig = null;
    permission = 'granted';
    await web.syncWebPush();
    web.askForPermissionOnce();
    expect(clickListeners.size).toBe(0);
    expect(registrations()).toEqual([]);
  });

  it('registers its FCM web token on the active unit as Platform 3 once the browser has permission', async () => {
    permission = 'granted';
    await web.syncWebPush();
    expect(registrations()).toEqual([expect.objectContaining({ url: '/Devices/RegisterUnitDevice', data: { Platform: 3, Token: 'browser-token', DeviceUuid: 'device-uuid', Prefix: 'DEPT', UnitId: '12' } })]);
    expect(mockFirebaseGetToken).toHaveBeenCalledWith('messaging', expect.objectContaining({ vapidKey: 'BVapid' }));
    expect(web.pushNotificationService.getPushToken()).toBe('browser-token');
  });

  it.each([
    ['responder', '/Devices/RegisterDevice', { Platform: 3, Token: 'browser-token', DeviceUuid: 'device-uuid', Prefix: 'DEPT' }],
    ['ic', '/Devices/RegisterDevice', { Platform: 3, Token: 'browser-token', DeviceUuid: 'device-uuid', Prefix: 'DEPT', Source: 'IC' }],
    ['dispatch', '/Devices/RegisterDevice', { Platform: 3, Token: 'browser-token', DeviceUuid: 'device-uuid', Prefix: 'DEPT', Source: 'Dispatch' }],
    ['bigboard', '/Devices/RegisterDevice', { Platform: 3, Token: 'browser-token', DeviceUuid: 'device-uuid', Prefix: 'DEPT', Source: 'BigBoard' }],
  ] as const)('registers the %s subject', async (variant, url, data) => {
    selectVariant(variant);
    permission = 'granted';
    await web.syncWebPush();
    expect(registrations()).toEqual([expect.objectContaining({ url, data })]);
  });

  // Settings → Notifications and the Sentry `push` context read the same status as on the phones.
  it('records why the browser is not registered, then the registration the server took', async () => {
    selectVariant('responder');
    permission = 'denied';
    await web.syncWebPush();
    expect(getPushRegistrationStatus()).toEqual(expect.objectContaining({ permission: 'denied', blocked: 'permission', registeredAt: null }));

    permission = 'granted';
    await web.syncWebPush();
    expect(getPushRegistrationStatus()).toEqual(expect.objectContaining({ permission: 'granted', blocked: null, tokenSuffix: 'browser-token'.slice(-6) }));

    await web.pushNotificationService.clearLocalState();
    expect(getPushRegistrationStatus().registeredAt).toBeNull();
  });

  it('records a server that has no Firebase web app as push being unavailable here', async () => {
    webConfig = null;
    await web.syncWebPush();
    expect(getPushRegistrationStatus()).toEqual(expect.objectContaining({ permission: 'unsupported', blocked: 'unsupported' }));
  });

  it('sends the registration again on Register again, asking for a permission never answered', async () => {
    selectVariant('responder');
    permission = 'granted';
    await web.syncWebPush();
    await web.syncWebPush();
    expect(registrations()).toHaveLength(1);

    web.pushNotificationService.resetRegistration();
    await web.pushNotificationService.registerForPushNotifications({ requestPermission: true });
    expect(registrations()).toHaveLength(2);
    expect(requestPermission).not.toHaveBeenCalled();

    permission = 'default';
    requestPermission.mockImplementationOnce(async () => {
      permission = 'granted';

      return permission;
    });
    web.pushNotificationService.resetRegistration();
    await web.pushNotificationService.registerForPushNotifications({ requestPermission: true });
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(registrations()).toHaveLength(3);
  });

  it('asks for permission once, on the first click after sign-in, then registers', async () => {
    web.askForPermissionOnce();
    web.askForPermissionOnce();
    expect(clickListeners.size).toBe(1);
    permission = 'granted';
    clickPage();
    await flushAll();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(registrations()).toHaveLength(1);
  });

  it('waits a week before asking again after the prompt is dismissed', async () => {
    web.askForPermissionOnce();
    clickPage();
    await flushAll();
    web.askForPermissionOnce();
    expect(clickListeners.size).toBe(0);

    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + web.ASK_AGAIN_AFTER_MS + 1);
    web.askForPermissionOnce();
    expect(clickListeners.size).toBe(1);
  });

  it('neither asks nor registers once notifications are blocked', async () => {
    permission = 'denied';
    web.askForPermissionOnce();
    await web.syncWebPush();
    expect(clickListeners.size).toBe(0);
    expect(registrations()).toEqual([]);
  });

  it('re-registers an unchanged token only once it is due', async () => {
    permission = 'granted';
    await web.syncWebPush();
    await web.syncWebPush();
    expect(registrations()).toHaveLength(1);
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + web.REREGISTER_AFTER_MS + 1);
    await web.syncWebPush();
    expect(registrations()).toHaveLength(2);
  });

  it('takes the device off the previous unit and rotates the token before registering another', async () => {
    permission = 'granted';
    await web.syncWebPush();
    ctx.state.unitId = '15';
    mockFirebaseGetToken.mockResolvedValue('new-token');
    await web.syncWebPush();
    expect(webUnregistrations()).toEqual([expect.objectContaining({ data: { Token: 'browser-token', Prefix: 'DEPT', UnitId: '12' } })]);
    expect(mockFirebaseDeleteToken).toHaveBeenCalledTimes(1);
    expect(registrations()[1].data).toMatchObject({ UnitId: '15', Token: 'new-token' });
  });

  it('unregisters straight to the server and kills the token at sign-out, reading the server before any switch', async () => {
    permission = 'granted';
    await web.syncWebPush();
    const signOut = web.pushNotificationService.unregisterAtSignOut('access-token');
    ctx.state.baseUrl = 'https://new.test/api/v4';
    await signOut;
    expect(fetchMock).toHaveBeenCalledWith(
      `${BASE_API_URL}/Devices/UnRegisterWebPush`,
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer access-token', 'X-Resgrid-Client': 'test' }),
        body: JSON.stringify({ Token: 'browser-token', Prefix: 'DEPT', UnitId: '12' }),
      })
    );
    expect(mockFirebaseDeleteToken).toHaveBeenCalledTimes(1);
    expect(web.pushNotificationService.getPushToken()).toBeNull();
  });

  it("sends the IC Source when taking an IC user's browser off", async () => {
    selectVariant('ic');
    permission = 'granted';
    await web.syncWebPush();
    await web.pushNotificationService.unregisterAtSignOut('access-token');
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: JSON.stringify({ Token: 'browser-token', Prefix: 'DEPT', Source: 'IC' }) }));
  });

  it("sends Dispatch's Source when taking a Dispatch browser or desktop off", async () => {
    selectVariant('dispatch');
    permission = 'granted';
    await web.syncWebPush();
    await web.pushNotificationService.unregisterAtSignOut('access-token');
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: JSON.stringify({ Token: 'browser-token', Prefix: 'DEPT', Source: 'Dispatch' }) }));
  });

  describe('a Dispatch registration stored before Dispatch had its own Source', () => {
    const storeWithoutSource = (): void => {
      expect(JSON.parse(storage.get(web.WEB_PUSH_REGISTRATION_KEY) ?? '{}')).toMatchObject({ source: 'Dispatch' });
      // JSON.stringify leaves out an undefined field: the record as a build from before the Source wrote it.
      storage.set(web.WEB_PUSH_REGISTRATION_KEY, JSON.stringify({ ...JSON.parse(storage.get(web.WEB_PUSH_REGISTRATION_KEY) ?? '{}'), source: undefined }));
    };

    beforeEach(async () => {
      selectVariant('dispatch');
      permission = 'granted';
      await web.syncWebPush();
      storeWithoutSource();
    });

    it('is taken off at sign-out as it was made, without a Source', async () => {
      await web.pushNotificationService.unregisterAtSignOut('access-token');
      expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: JSON.stringify({ Token: 'browser-token', Prefix: 'DEPT' }) }));
    });

    it('is moved onto the Source at the next sync: taken off without one, then registered with it', async () => {
      await web.syncWebPush();
      expect(webUnregistrations()).toEqual([expect.objectContaining({ data: { Token: 'browser-token', Prefix: 'DEPT' } })]);
      expect(registrations()).toHaveLength(2);
      expect(registrations()[1].data).toMatchObject({ Token: 'browser-token', Source: 'Dispatch' });
      expect(JSON.parse(storage.get(web.WEB_PUSH_REGISTRATION_KEY) ?? '{}')).toMatchObject({ source: 'Dispatch' });
    });
  });

  it('still kills the token when the sign-out call fails', async () => {
    permission = 'granted';
    await web.syncWebPush();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await web.pushNotificationService.unregisterAtSignOut('access-token');
    expect(mockFirebaseDeleteToken).toHaveBeenCalledTimes(1);
  });

  it('keeps a record of the sign-out until its cleanup has run', async () => {
    permission = 'granted';
    await web.syncWebPush();
    let answer: (value: { ok: boolean }) => void = () => undefined;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const signOut = web.pushNotificationService.unregisterAtSignOut('access-token');
    expect(pendingSignOuts()).toEqual([{ id: expect.any(String), accessToken: 'access-token', apiUrl: BASE_API_URL, signedOutAt: expect.any(Number) }]);

    while (fetchMock.mock.calls.length === 0) await flush();
    answer({ ok: true });
    await signOut;
    expect(storage.has(web.WEB_PUSH_PENDING_SIGN_OUT_KEY)).toBe(false);
  });

  it('keeps the sign-out, with its registration, while neither the token was killed nor the server took it off', async () => {
    permission = 'granted';
    await web.syncWebPush();
    getWorkerRegistrations.mockRejectedValueOnce(new Error('worker unavailable'));
    fetchMock.mockResolvedValueOnce(webUnregisterAnswer('Failure'));
    await web.pushNotificationService.unregisterAtSignOut('access-token');
    expect(pendingSignOuts()).toEqual([expect.objectContaining({ accessToken: 'access-token', registration: expect.objectContaining({ token: 'browser-token', unitId: '12' }) })]);
    expect(storage.has(web.WEB_PUSH_REGISTRATION_KEY)).toBe(false);

    // The next load finishes it from the record (the registration's own slot is empty by now).
    web.resetWebPushForTests();
    ctx.state.signedIn = false;
    fetchMock.mockResolvedValueOnce(webUnregisterAnswer('Success'));
    await web.pushNotificationService.initialize();

    while (storage.has(web.WEB_PUSH_PENDING_SIGN_OUT_KEY)) await flush();

    expect(fetchMock).toHaveBeenLastCalledWith(
      `${BASE_API_URL}/Devices/UnRegisterWebPush`,
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer access-token' }), body: JSON.stringify({ Token: 'browser-token', Prefix: 'DEPT', UnitId: '12' }) })
    );
  });

  it('keeps the registration in its slot when storage refuses to move it into the sign-out record', async () => {
    permission = 'granted';
    await web.syncWebPush();
    const workingStorage = globals.localStorage;
    globals.localStorage = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (key === web.WEB_PUSH_PENDING_SIGN_OUT_KEY && value.includes('"registration"')) throw new Error('QuotaExceededError');

        storage.set(key, value);
      },
      removeItem: (key: string) => storage.delete(key),
    };

    getWorkerRegistrations.mockRejectedValueOnce(new Error('worker unavailable'));
    fetchMock.mockResolvedValueOnce(webUnregisterAnswer('Failure'));

    await web.pushNotificationService.unregisterAtSignOut('access-token');

    expect(JSON.parse(storage.get(web.WEB_PUSH_REGISTRATION_KEY) ?? 'null')).toEqual(expect.objectContaining({ token: 'browser-token', unitId: '12' }));
    expect(pendingSignOuts()).toEqual([expect.not.objectContaining({ registration: expect.anything() })]);

    // The next load reads it from its slot again, takes it off and frees the slot.
    globals.localStorage = workingStorage;
    web.resetWebPushForTests();
    ctx.state.signedIn = false;
    fetchMock.mockResolvedValueOnce(webUnregisterAnswer('Success'));
    await web.pushNotificationService.initialize();

    while (storage.has(web.WEB_PUSH_PENDING_SIGN_OUT_KEY)) await flush();

    expect(storage.has(web.WEB_PUSH_REGISTRATION_KEY)).toBe(false);
  });

  it('frees the slot a cleanup stopped between recording its registration and freeing it, but never a newer registration', async () => {
    permission = 'granted';
    await web.syncWebPush();
    const registration: { registeredAt: number } = JSON.parse(storage.get(web.WEB_PUSH_REGISTRATION_KEY) ?? 'null');
    const leftBehind = (id: string) => storage.set(web.WEB_PUSH_PENDING_SIGN_OUT_KEY, JSON.stringify([{ id, accessToken: 'ended-token', apiUrl: BASE_API_URL, signedOutAt: Date.now(), registration }]));

    const nextLoad = async () => {
      web.resetWebPushForTests();
      ctx.state.signedIn = false;
      await web.pushNotificationService.initialize();

      while (storage.has(web.WEB_PUSH_PENDING_SIGN_OUT_KEY)) await flush();
    };

    fetchMock.mockImplementation(async () => webUnregisterAnswer('Success'));

    leftBehind('stopped');
    await nextLoad();
    expect(storage.has(web.WEB_PUSH_REGISTRATION_KEY)).toBe(false);

    const newer = { ...registration, registeredAt: registration.registeredAt + 1 };
    storage.set(web.WEB_PUSH_REGISTRATION_KEY, JSON.stringify(newer));
    leftBehind('stopped-again');
    await nextLoad();
    expect(JSON.parse(storage.get(web.WEB_PUSH_REGISTRATION_KEY) ?? 'null')).toEqual(newer);
  });

  it('keeps a registration Core accepted as the session ended for the queued cleanup when taking it off fails', async () => {
    permission = 'granted';
    let signOut: Promise<void> = Promise.resolve();
    ctx.api.respond.mockImplementationOnce(async () => {
      ctx.state.signedIn = false;
      signOut = web.pushNotificationService.unregisterAtSignOut('access-token');

      return { Status: 'Queued' };
    });
    getWorkerRegistrations.mockRejectedValue(new Error('worker unavailable'));
    fetchMock.mockImplementation(async () => webUnregisterAnswer('Failure'));

    await web.syncWebPush();
    await signOut;

    expect(pendingSignOuts()).toEqual([expect.objectContaining({ accessToken: 'access-token', registration: expect.objectContaining({ token: 'browser-token', unitId: '12' }) })]);
  });

  it('keeps a second sign-out recorded until its own cleanup has run', async () => {
    permission = 'granted';
    await web.syncWebPush();
    let answer: (value: { ok: boolean }) => void = () => undefined;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const first = web.pushNotificationService.unregisterAtSignOut('first-token');

    while (fetchMock.mock.calls.length === 0) await flush();

    // Signed in and out again while the first cleanup still waits on the server; the second kill is held.
    let releaseKill: (value: boolean) => void = () => undefined;
    mockFirebaseDeleteToken.mockImplementationOnce(() => new Promise<boolean>((resolve) => (releaseKill = resolve)));
    const second = web.pushNotificationService.unregisterAtSignOut('second-token');
    answer({ ok: true });
    await first;

    while (mockFirebaseDeleteToken.mock.calls.length < 2) await flush();

    expect(pendingSignOuts()).toEqual([expect.objectContaining({ accessToken: 'second-token' })]);

    releaseKill(true);
    await second;
    expect(storage.has(web.WEB_PUSH_PENDING_SIGN_OUT_KEY)).toBe(false);
  });

  it('never registers the next session with a token the ended session still holds, and registers once that is cleaned up', async () => {
    permission = 'granted';
    await web.syncWebPush();
    getWorkerRegistrations.mockRejectedValue(new Error('worker unavailable'));
    fetchMock.mockRejectedValue(new Error('offline'));
    await web.pushNotificationService.unregisterAtSignOut('access-token');

    ctx.state.session = { ...defaultSession(), userId: 'user-2' };
    await web.syncWebPush();
    expect(registrations()).toHaveLength(1);
    expect(pendingSignOuts()).toHaveLength(1);

    // The cleanup works on the next sync, before it registers.
    getWorkerRegistrations.mockImplementation(async () => []);
    fetchMock.mockImplementation(async () => webUnregisterAnswer('Success'));
    await web.syncWebPush();
    expect(pendingSignOuts()).toBeNull();
    expect(registrations()).toHaveLength(2);
  });

  it('never registers the next session with a token the ended session still holds when storage refused to record the sign-out', async () => {
    permission = 'granted';
    await web.syncWebPush();
    const workingStorage = globals.localStorage;
    globals.localStorage = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (key === web.WEB_PUSH_PENDING_SIGN_OUT_KEY) throw new Error('QuotaExceededError');

        storage.set(key, value);
      },
      removeItem: (key: string) => storage.delete(key),
    };
    getWorkerRegistrations.mockRejectedValue(new Error('worker unavailable'));
    fetchMock.mockRejectedValue(new Error('offline'));
    await web.pushNotificationService.unregisterAtSignOut('access-token');
    expect(pendingSignOuts()).toBeNull();

    ctx.state.session = { ...defaultSession(), userId: 'user-2' };
    await web.syncWebPush();
    expect(registrations()).toHaveLength(1);

    // Storage takes it again and the cleanup works: recorded, finished, and the next session registers.
    globals.localStorage = workingStorage;
    getWorkerRegistrations.mockImplementation(async () => []);
    fetchMock.mockImplementation(async () => webUnregisterAnswer('Success'));
    await web.syncWebPush();
    // At sign-out, before the next session's first sync and before its second: each time as the ended session.
    expect(fetchMock.mock.calls.filter(([url]: [string]) => url === `${BASE_API_URL}/Devices/UnRegisterWebPush`)).toHaveLength(3);
    expect(fetchMock).toHaveBeenLastCalledWith(`${BASE_API_URL}/Devices/UnRegisterWebPush`, expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer access-token' }) }));
    expect(pendingSignOuts()).toBeNull();
    expect(registrations()).toHaveLength(2);
  });

  it('keeps the sign-outs already recorded when their list cannot be read as another is added', async () => {
    permission = 'granted';
    await web.syncWebPush();
    const earlier = { id: 'earlier', accessToken: 'earlier-token', apiUrl: BASE_API_URL, signedOutAt: Date.now(), registration: { key: 'unit:9:DEPT', token: 'old-token', prefix: 'DEPT', registeredAt: 0, unitId: '9' } };
    storage.set(web.WEB_PUSH_PENDING_SIGN_OUT_KEY, JSON.stringify([earlier]));
    let unreadable = true;
    const workingStorage = globals.localStorage;
    globals.localStorage = {
      getItem: (key: string) => {
        if (key === web.WEB_PUSH_PENDING_SIGN_OUT_KEY && unreadable) {
          unreadable = false;
          throw new Error('SecurityError');
        }

        return storage.get(key) ?? null;
      },
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    };
    fetchMock.mockImplementation(async () => webUnregisterAnswer('Success'));

    await web.pushNotificationService.unregisterAtSignOut('access-token');
    globals.localStorage = workingStorage;

    expect(pendingSignOuts()).toEqual([expect.objectContaining({ id: 'earlier', accessToken: 'earlier-token' })]);
  });

  it('waits to register while the stored sign-outs cannot be read, and registers once they can', async () => {
    permission = 'granted';
    await web.syncWebPush();
    getWorkerRegistrations.mockRejectedValue(new Error('worker unavailable'));
    fetchMock.mockRejectedValue(new Error('offline'));
    await web.pushNotificationService.unregisterAtSignOut('access-token');
    expect(pendingSignOuts()).toHaveLength(1);

    // The next session, on a new load (nothing held in memory), while the stored list cannot be read.
    web.resetWebPushForTests();
    const workingStorage = globals.localStorage;
    globals.localStorage = {
      getItem: (key: string) => {
        if (key === web.WEB_PUSH_PENDING_SIGN_OUT_KEY) throw new Error('SecurityError');

        return storage.get(key) ?? null;
      },
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    };
    ctx.state.session = { ...defaultSession(), userId: 'user-2' };
    await web.syncWebPush();
    expect(registrations()).toHaveLength(1);
    expect(pendingSignOuts()).toHaveLength(1);

    // Readable again: the ended session's cleanup runs first, then this session registers.
    globals.localStorage = workingStorage;
    getWorkerRegistrations.mockImplementation(async () => []);
    fetchMock.mockImplementation(async () => webUnregisterAnswer('Success'));
    await web.syncWebPush();
    expect(pendingSignOuts()).toBeNull();
    expect(registrations()).toHaveLength(2);
  });

  it('gives each window its own sign-out record, even two signing out in the same millisecond', async () => {
    const loadWindow = (): typeof web => {
      let copy: typeof web | undefined;
      jest.isolateModules(() => {
        copy = jest.requireActual<typeof web>('../push-notification.web');
      });

      if (!copy) throw new Error('push-notification.web did not load');

      return copy;
    };

    // A fresh load of the module reads the page's address (axios' browser detection).
    const previousLocation = globals.location;
    globals.location = { href: 'https://app.test/', origin: 'https://app.test', protocol: 'https:', host: 'app.test', hostname: 'app.test' };
    const sameMillisecond = jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);

    try {
      const first = loadWindow();
      const second = loadWindow();
      getWorkerRegistrations.mockRejectedValue(new Error('worker unavailable'));

      // Each records its sign-out before anything is awaited; neither may replace the other's record.
      const cleanups = [first.pushNotificationService.unregisterAtSignOut('first-token'), second.pushNotificationService.unregisterAtSignOut('second-token')];
      const recorded = pendingSignOuts() ?? [];

      expect(recorded.map((record) => record.accessToken)).toEqual(['first-token', 'second-token']);
      expect(new Set(recorded.map((record) => record.id)).size).toBe(2);

      await Promise.all(cleanups);
    } finally {
      sameMillisecond.mockRestore();
      globals.location = previousLocation;
    }
  });

  describe('a tab closed during sign-out', () => {
    const leftByClosedTab = async (signedOutAt: number): Promise<void> => {
      permission = 'granted';
      await web.syncWebPush();
      storage.set(web.WEB_PUSH_PENDING_SIGN_OUT_KEY, JSON.stringify([{ id: 'closed-tab', accessToken: 'ended-token', apiUrl: BASE_API_URL, signedOutAt }]));
      // The next load: nobody signed in, no department config yet.
      web.resetWebPushForTests();
      ctx.state.signedIn = false;
      webConfig = null;
    };

    it('kills the token and takes it off as the ended session on the next load', async () => {
      await leftByClosedTab(Date.now());
      await web.pushNotificationService.initialize();

      while (storage.has(web.WEB_PUSH_PENDING_SIGN_OUT_KEY)) await flush();

      expect(fetchMock).toHaveBeenCalledWith(
        `${BASE_API_URL}/Devices/UnRegisterWebPush`,
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer ended-token' }), body: JSON.stringify({ Token: 'browser-token', Prefix: 'DEPT', UnitId: '12' }) })
      );
      expect(web.pushNotificationService.getPushToken()).toBeNull();
    });

    it('no longer sends the ended token after its lifetime, but still forgets the registration here', async () => {
      await leftByClosedTab(Date.now() - PENDING_SIGN_OUT_MAX_AGE_MS - 1);
      await web.pushNotificationService.initialize();

      while (storage.has(web.WEB_PUSH_PENDING_SIGN_OUT_KEY)) await flush();

      expect(fetchMock).not.toHaveBeenCalled();
      expect(web.pushNotificationService.getPushToken()).toBeNull();
    });
  });

  it('takes off the registration a sync in flight at sign-out was still writing', async () => {
    permission = 'granted';
    const reachedMint = holdNextMint();
    const sync = web.syncWebPush();
    const release = await reachedMint();
    const signOut = web.pushNotificationService.unregisterAtSignOut('access-token');
    release('browser-token');
    await Promise.all([sync, signOut]);
    // The mint finished for the still-signed-in session, registered, then the queued cleanup took it off.
    expect(registrations()).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: JSON.stringify({ Token: 'browser-token', Prefix: 'DEPT', UnitId: '12' }) }));
    expect(web.pushNotificationService.getPushToken()).toBeNull();
  });

  it('registers nothing for a session that ended while its token was minted', async () => {
    permission = 'granted';
    const reachedMint = holdNextMint();
    const sync = web.syncWebPush();
    const release = await reachedMint();
    ctx.state.signedIn = false;
    release('browser-token');
    await sync;
    expect(registrations()).toEqual([]);
  });

  it('takes a registration off at once when the subject changed while Core was accepting it', async () => {
    permission = 'granted';
    ctx.api.respond.mockImplementationOnce(async () => {
      ctx.state.unitId = '15';

      return { Status: 'Queued' };
    });
    await web.syncWebPush();
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: JSON.stringify({ Token: 'browser-token', Prefix: 'DEPT', UnitId: '12' }) }));
    expect(mockFirebaseDeleteToken).toHaveBeenCalledTimes(1);
    expect(web.pushNotificationService.getPushToken()).toBeNull();
  });

  it('neither keeps nor hands out a registration Core answered but refused, and tries it again on the next sync', async () => {
    permission = 'granted';
    resetPushTokenListenersForTests();
    const heard = jest.fn();
    const stop = onPushTokenRegistered(heard);
    ctx.api.respond.mockImplementationOnce(async () => ({ Status: 'Failure' }));

    try {
      await web.syncWebPush();
      expect(heard).not.toHaveBeenCalled();

      await web.syncWebPush();
      expect(registrations()).toHaveLength(2);
      expect(heard).toHaveBeenCalledWith({ token: 'browser-token', platform: 3 });
    } finally {
      stop();
    }
  });

  it('retries a failed registration instead of treating its cleanup record as registered', async () => {
    permission = 'granted';
    ctx.api.respond.mockRejectedValueOnce(new Error('offline'));
    await expect(web.syncWebPush()).rejects.toThrow();
    await web.syncWebPush();
    expect(registrations()).toHaveLength(2);
  });

  describe('per-step timeouts', () => {
    it('releases a hung token mint so sign-out removes the old registration and the next sign-in can sync', async () => {
      jest.useFakeTimers({ doNotFake: ['setImmediate'] });
      permission = 'granted';
      await web.syncWebPush();
      const reachedMint = holdNextMint();
      // Force a re-mint by expiring the stored registration.
      storage.set(web.WEB_PUSH_REGISTRATION_KEY, JSON.stringify({ ...JSON.parse(storage.get(web.WEB_PUSH_REGISTRATION_KEY) ?? '{}'), registeredAt: 0 }));
      const sync = web.syncWebPush();
      const failedSync = expect(sync).rejects.toThrow('timed out');
      const releaseToken = await reachedMint();
      const signOut = web.pushNotificationService.unregisterAtSignOut('access-token');

      await jest.advanceTimersByTimeAsync(web.PUSH_OPERATION_TIMEOUT_MS + 1);
      await failedSync;
      await signOut;
      expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: JSON.stringify({ Token: 'browser-token', Prefix: 'DEPT', UnitId: '12' }) }));
      expect(web.pushNotificationService.getPushToken()).toBeNull();

      ctx.state.unitId = '15';
      mockFirebaseGetToken.mockResolvedValue('next-token');
      await web.syncWebPush();
      releaseToken('late-token');
      await flush();
      expect(registrations().at(-1)?.data).toMatchObject({ UnitId: '15', Token: 'next-token' });
      expect(web.pushNotificationService.getPushToken()).toBe('next-token');
    });

    it('does not mint a token when service-worker readiness arrives after its timeout', async () => {
      jest.useFakeTimers({ doNotFake: ['setImmediate'] });
      permission = 'granted';
      const held: { ready?: (registration: object) => void } = {};
      const registration = { active: null };
      const sw = (globalThis.navigator as unknown as { serviceWorker: { register: jest.Mock } }).serviceWorker;
      sw.register.mockResolvedValueOnce(registration);
      Object.defineProperty(sw, 'ready', { value: new Promise((resolve) => (held.ready = resolve)), configurable: true });
      const sync = web.syncWebPush();
      const failedSync = expect(sync).rejects.toThrow('service worker readiness timed out');
      await jest.advanceTimersByTimeAsync(web.PUSH_OPERATION_TIMEOUT_MS + 1);
      await failedSync;
      held.ready?.(registration);
      await flush();
      expect(mockFirebaseGetToken).not.toHaveBeenCalled();
    });

    it('aborts a hung device registration and leaves its token for sign-out to remove', async () => {
      jest.useFakeTimers({ doNotFake: ['setImmediate'] });
      permission = 'granted';
      ctx.api.respond.mockImplementationOnce(() => new Promise(() => undefined));
      const sync = web.syncWebPush();
      const failedSync = expect(sync).rejects.toThrow('register device timed out');

      while (registrations().length === 0) await flush();
      const signal = registrations()[0].signal;
      const signOut = web.pushNotificationService.unregisterAtSignOut('access-token');
      await jest.advanceTimersByTimeAsync(web.PUSH_OPERATION_TIMEOUT_MS + 1);
      await Promise.all([failedSync, signOut]);
      expect(signal?.aborted).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: JSON.stringify({ Token: 'browser-token', Prefix: 'DEPT', UnitId: '12' }) }));
      expect(mockFirebaseDeleteToken).toHaveBeenCalledTimes(1);
    });

    it('aborts a stalled sign-out request so the next session can register', async () => {
      jest.useFakeTimers({ doNotFake: ['setImmediate'] });
      permission = 'granted';
      await web.syncWebPush();
      let signal: AbortSignal | undefined;
      fetchMock.mockImplementationOnce((_url: string, init: { signal: AbortSignal }) => {
        signal = init.signal;

        return new Promise(() => undefined);
      });
      const signOut = web.pushNotificationService.unregisterAtSignOut('access-token');
      ctx.state.unitId = '15';
      const next = web.syncWebPush();
      await jest.advanceTimersByTimeAsync(web.PUSH_OPERATION_TIMEOUT_MS + 1);
      await Promise.all([signOut, next]);
      expect(signal?.aborted).toBe(true);
      expect(registrations().at(-1)?.data).toMatchObject({ UnitId: '15' });
    });
  });
});

describe('desktop (Electron bridge)', () => {
  let bridge: {
    isElectron: boolean;
    pushStart: jest.Mock;
    pushStop: jest.Mock;
    pushTakePendingClick: jest.Mock;
    onPushReceived: jest.Mock;
    onPushNotificationClick: jest.Mock;
    received?: (payload: web.WebPushPayload) => void;
    clicked?: (payload: web.WebPushPayload) => void;
  };

  beforeEach(() => {
    bridge = {
      isElectron: true,
      pushStart: jest.fn(async () => ({ token: 'desktop-token' })),
      pushStop: jest.fn(async () => undefined),
      pushTakePendingClick: jest.fn(async () => null),
      onPushReceived: jest.fn((callback: (payload: web.WebPushPayload) => void) => {
        bridge.received = callback;

        return () => undefined;
      }),
      onPushNotificationClick: jest.fn((callback: (payload: web.WebPushPayload) => void) => {
        bridge.clicked = callback;

        return () => undefined;
      }),
    };
    globals.__ELECTRON__ = true;
    globals.electronAPI = bridge;
  });

  it('registers the token its main process hands back, without asking (the OS handles permission)', async () => {
    await web.syncWebPush();
    web.askForPermissionOnce();
    expect(bridge.pushStart).toHaveBeenCalledWith(firebaseConfig);
    expect(registrations()).toEqual([expect.objectContaining({ data: expect.objectContaining({ Platform: 3, Token: 'desktop-token', UnitId: '12' }) })]);
    expect(clickListeners.size).toBe(0);
    expect(mockFirebaseGetToken).not.toHaveBeenCalled();
  });

  it('forgets its credentials at sign-out', async () => {
    await web.syncWebPush();
    await web.pushNotificationService.unregisterAtSignOut('access-token');
    expect(bridge.pushStop).toHaveBeenCalledWith(true);
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: JSON.stringify({ Token: 'desktop-token', Prefix: 'DEPT', UnitId: '12' }) }));
  });

  it('stops a hung desktop start after its timeout and ignores its late token', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    const held: { release?: (value: { token: string }) => void } = {};
    bridge.pushStart.mockImplementationOnce(() => new Promise((resolve) => (held.release = resolve)));
    const sync = web.syncWebPush();
    const failed = expect(sync).rejects.toThrow('start desktop receiver timed out');
    await jest.advanceTimersByTimeAsync(web.PUSH_OPERATION_TIMEOUT_MS + 1);
    await failed;
    held.release?.({ token: 'late' });
    await flush();
    expect(registrations()).toEqual([]);
  });

  it('registers nothing when the main process could not start', async () => {
    bridge.pushStart.mockResolvedValueOnce({ error: 'no fcm' });
    await web.syncWebPush();
    expect(registrations()).toEqual([]);
  });

  it('uses the browser path when the variant has desktop push off', async () => {
    selectVariant('unit', { desktopPush: false });
    permission = 'granted';
    await web.syncWebPush();
    expect(bridge.pushStart).not.toHaveBeenCalled();
  });

  it('routes a notification click the main process kept for the page, and later clicks', async () => {
    bridge.pushTakePendingClick.mockResolvedValueOnce({ title: 'Call', body: 'Fire', eventCode: 'C:77' });
    web.attachWebPushListeners();
    await flushAll();
    expect(ctx.resolveRoute).toHaveBeenCalledWith({ kind: 'call', id: '77' });
    bridge.clicked?.({ title: 'Chat', body: 'Hi', eventCode: 'g:9' });
    await flushAll();
    expect(ctx.resolveRoute).toHaveBeenCalledWith({ kind: 'chat', id: '9', chatType: 'group' });
  });

  it('shows a push for a focused window as the in-app alert with its sound', async () => {
    configureNotificationSounds({ moderncallemergency: 'file://emergency.wav' });
    web.attachWebPushListeners();
    bridge.received?.({ title: 'Call', body: 'Fire', eventCode: 'C:77', type: '7' });
    await flushAll();
    expect(modal().notification).toMatchObject({ kind: 'call', title: 'Call' });
    expect(audio.mockAudioState.played).toContain('file://emergency.wav');
  });
});

describe('service worker clicks and foreground pushes', () => {
  it('opens a call or chat like a tap on the phone, and anything else as the in-app alert', async () => {
    web.attachWebPushListeners();
    await flushAll();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'CLIENT_READY' });

    serviceWorkerListeners.forEach((listener) => listener({ data: { type: 'NOTIFICATION_CLICK', data: { title: 'Call', body: 'x', eventCode: 'C:1' } } }));
    await flushAll();
    expect(routerPushWithRetry).toHaveBeenCalledWith('/call/1', expect.anything());

    ctx.resolveRoute.mockReturnValueOnce(null);
    serviceWorkerListeners.forEach((listener) => listener({ data: { type: 'NOTIFICATION_CLICK', data: { title: 'Note', body: 'x', eventCode: 'N:5' } } }));
    await flushAll();
    expect(modal().notification?.kind).toBe('notification');
  });

  it('refuses an id that would steer the router elsewhere', async () => {
    await web.openWebPush({ title: 'x', body: 'y', eventCode: 'C:../admin' });
    expect(routerPushWithRetry).not.toHaveBeenCalled();
    expect(modal().notification?.target).toBeNull();
  });

  it('falls back to the in-app alert when the route never lands', async () => {
    routerPushWithRetry.mockRejectedValueOnce(new Error('never'));
    await web.openWebPush({ title: 'x', body: 'y', eventCode: 't:abc' });
    expect(modal().notification?.kind).toBe('chat');
  });

  it('shows a pushed message only to a page in front of the person', async () => {
    web.attachWebPushListeners();
    (globals.document as { hasFocus: () => boolean }).hasFocus = () => false;
    serviceWorkerListeners.forEach((listener) => listener({ data: { type: 'PUSH_RECEIVED', data: { title: 'x', body: 'y', eventCode: 'M:1' } } }));
    await flushAll();
    expect(modal().isOpen).toBe(false);
    (globals.document as { hasFocus: () => boolean }).hasFocus = () => true;
    serviceWorkerListeners.forEach((listener) => listener({ data: { type: 'PUSH_RECEIVED', data: { title: 'x', body: 'y', eventCode: 'M:1' } } }));
    await flushAll();
    expect(modal().notification?.kind).toBe('message');
  });

  it('tells the modules that follow server state about a push shown in front of the person', async () => {
    resetPushReceivedListenersForTests();
    const received = jest.fn();
    const stop = onPushReceived(received);
    web.attachWebPushListeners();
    // SAFETY: the test window's document is the plain object this file's setup gave a hasFocus field.
    (globals.document as { hasFocus: () => boolean }).hasFocus = () => true;

    serviceWorkerListeners.forEach((listener) => listener({ data: { type: 'PUSH_RECEIVED', data: { title: 'Call', body: 'Fire', eventCode: 'C:41' } } }));
    await flushAll();
    expect(received).toHaveBeenCalledWith(expect.objectContaining({ eventCode: 'C:41', title: 'Call', body: 'Fire' }));
    stop();
  });

  it('clears the app badge through the Badging API', async () => {
    const clearAppBadge = jest.fn(async () => undefined);
    (globalThis.navigator as unknown as { clearAppBadge: unknown }).clearAppBadge = clearAppBadge;
    await web.pushNotificationService.clearBadge();
    expect(clearAppBadge).toHaveBeenCalled();
  });
});

// A dispatch desk, a wall or a Responder tab stays open for days: the hook syncs again while it runs, not only at load.
describe('usePushNotifications (web)', () => {
  let renderer: ReactTestRenderer | null = null;
  const signedIn: PushRegistrationTrigger = { signedIn: true, userId: 'user-1', departmentCode: 'DEPT', webPushConfigured: true };

  function Harness(props: PushRegistrationTrigger): null {
    web.usePushNotifications(props);

    return null;
  }

  const render = async (props: PushRegistrationTrigger) => {
    await act(async () => {
      if (renderer) renderer.update(createElement(Harness, props));
      else renderer = create(createElement(Harness, props));
    });
    await flushAll(20);
  };

  const advance = async (ms: number) => {
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
    await flushAll(20);
  };

  beforeEach(() => {
    selectVariant('responder');
    permission = 'granted';
    jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setImmediate', 'nextTick'] });
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = null;
  });

  it('syncs every interval while open and sends the registration again once it is due', async () => {
    await render(signedIn);
    expect(registrations()).toHaveLength(1);

    await advance(PUSH_REGISTRATION_CHECK_INTERVAL_MS);
    expect(registrations()).toHaveLength(1);

    await advance(PUSH_REGISTRATION_REFRESH_MS - PUSH_REGISTRATION_CHECK_INTERVAL_MS);
    expect(registrations()).toHaveLength(2);
  });

  it('picks up a token the browser replaced at the next check', async () => {
    await render(signedIn);
    mockFirebaseGetToken.mockResolvedValue('replaced-token');
    await advance(PUSH_REGISTRATION_CHECK_INTERVAL_MS);
    expect(registrations().map((request) => request.data?.Token)).toEqual(['browser-token', 'replaced-token']);
  });

  it('syncs when a hidden tab is shown again', async () => {
    await render(signedIn);
    jest.setSystemTime(1_000_000 + PUSH_REGISTRATION_REFRESH_MS);
    pageVisibility = 'hidden';
    visibilityListeners.forEach((listener) => listener());
    await flushAll(20);
    expect(registrations()).toHaveLength(1);

    pageVisibility = 'visible';
    visibilityListeners.forEach((listener) => listener());
    await flushAll(20);
    expect(registrations()).toHaveLength(2);
  });

  it('stops checking once signed out', async () => {
    await render(signedIn);
    await render({ ...signedIn, signedIn: false });
    expect(visibilityListeners.size).toBe(0);
    await advance(PUSH_REGISTRATION_REFRESH_MS * 2);
    expect(registrations()).toHaveLength(1);
  });
});
