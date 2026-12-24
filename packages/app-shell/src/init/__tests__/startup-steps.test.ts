import { getConfig } from '@resgrid/api';
import { getBaseApiUrl, switchServer, useAuthStore } from '@resgrid/auth';
import { configureData } from '@resgrid/data';
import { initI18n, loadLanguage } from '@resgrid/i18n';
import { configureLocation, getLocationTransmissionStatus, getRecentLocation } from '@resgrid/location';
import { configureNotifications, ensureLocalNotificationsCancelled, type NotificationsDependencies, pushNotificationService } from '@resgrid/notifications';
import { defaultResetRegistry, PENDING_WIPE_KEY, secureKeyName } from '@resgrid/offline';
import { __resetSecureStoreFake, setItemAsync } from '@resgrid/offline/__tests__/fakes/expo-secure-store';
import { __getMmkvFile, __resetMmkvFake, __seedMmkvFile } from '@resgrid/offline/__tests__/fakes/mmkv';
import { __emitNetInfo, __resetNetInfoFake } from '@resgrid/offline/__tests__/fakes/netinfo';
import { configureRealtime, teardownRealtime, useRealtimeStore } from '@resgrid/realtime';
import { configureVoice, registerVoiceResets } from '@resgrid/voice';

import { activateVariant } from '../../__tests__/helpers/variants';
import { MOCK_PUSH_STATUS_EMPTY, mockPushStatus } from '../../__tests__/mocks/platform';
import { defineRoutes } from '../../routes/define-routes';
import { setRouteContract } from '../../routes/href';
import { resetActiveSession, setActiveCallId, setActiveUnitId } from '../../runtime/active-session';
import { getShellRuntime, resetShellRuntimeForTests } from '../../runtime/runtime-holder';
import { getShellState, resetShellStateForTests } from '../../runtime/shell-state';
import { createAppInit } from '../create-app-init';
import { cachePolicyFor, createStartupSteps, LANGUAGE_LOAD_BUDGET_MS, registerDefaultInitSteps, resetDefaultStepsForTests } from '../default-steps';

jest.mock('@resgrid/api', () => ({ ...jest.requireActual('@resgrid/api'), getConfig: jest.fn(async () => ({ Data: null })) }));

const LEGACY_KEY = '9f066882-5c07-47a4-9bf3-783074b590d5';
const DEVICE_KEY = 'DEVICEKEY0123456';

function startup() {
  const variant = activateVariant('unit');
  const init = createAppInit({ name: 'startup-test', retry: false, steps: createStartupSteps({ variant, i18nResources: undefined }) });

  return { variant, init };
}

const notificationDeps = (): NotificationsDependencies => {
  const calls = (configureNotifications as jest.Mock).mock.calls;

  return calls[calls.length - 1][0] as NotificationsDependencies;
};

describe('startup steps', () => {
  beforeEach(() => {
    __resetMmkvFake();
    __resetNetInfoFake();
    resetShellRuntimeForTests();
    resetShellStateForTests();
    __resetSecureStoreFake();
    resetDefaultStepsForTests();
    defaultResetRegistry.clear();
    setRouteContract(defineRoutes(['home']));
    jest.clearAllMocks();
  });

  afterEach(() => {
    getShellRuntime().offline?.dispose();
  });

  it('runs Sentry → analytics → i18n → storage → preferences → auth → platform packages → push, in order', async () => {
    const { init } = startup();
    const status = await init.run();

    expect(status.state).toBe('ready');
    expect(status.completedSteps).toEqual(['startup.sentry', 'startup.analytics', 'startup.i18n', 'startup.offline', 'startup.preferences', 'startup.auth', 'startup.packages', 'startup.push']);
    expect(initI18n).toHaveBeenCalledWith({ variantResources: undefined });
    expect(getShellRuntime().offline).not.toBeNull();
    expect(getShellRuntime().auth).not.toBeNull();
    expect(configureRealtime).toHaveBeenCalledTimes(1);
    expect(configureLocation).toHaveBeenCalledTimes(1);
    expect(configureVoice).toHaveBeenCalledTimes(1);
    // Voice keeps channels and streams alive in the background: the Android service, and connectivity for reconnects.
    expect(configureVoice).toHaveBeenCalledWith(expect.objectContaining({ foregroundService: expect.any(Object), connectivity: getShellRuntime().offline?.connectivity, restrictCallKit: false }));
    expect(pushNotificationService.initialize).toHaveBeenCalledTimes(1);
  });

  // A push setup that fails (permissions, notifee, a browser without push) used to fail the required packages step and
  // hold the app on its loading screen through every retry.
  it('starts without push when its setup fails', async () => {
    jest.mocked(pushNotificationService.initialize).mockRejectedValueOnce(new Error('notifee unavailable'));
    const { init } = startup();
    const status = await init.run();

    expect(status.state).toBe('ready');
    expect(getShellRuntime().auth).not.toBeNull();
  });

  // Only English is bundled: a language chunk that never arrives (a stalled web request) shows English after a moment
  // instead of holding startup for the step timeout.
  it('waits for the language strings only for a moment', async () => {
    jest.mocked(loadLanguage).mockImplementationOnce(() => new Promise<boolean>(() => undefined));
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });

    try {
      const { init } = startup();
      const running = init.run();

      await jest.advanceTimersByTimeAsync(LANGUAGE_LOAD_BUDGET_MS);
      expect((await running).state).toBe('ready');
    } finally {
      jest.useRealTimers();
    }
  });

  it('opens the frozen MMKV instance with its device key from SecureStore and reads device preferences', async () => {
    await setItemAsync(secureKeyName('ResgridUnit'), DEVICE_KEY);
    __seedMmkvFile('ResgridUnit', DEVICE_KEY, { SELECTED_THEME: 'dark', IS_FIRST_TIME: false, local: 'de' });
    const { init } = startup();

    await init.run();

    expect(getShellRuntime().offline?.storage.keySources.ResgridUnit).toBe('secure');
    expect(getShellRuntime().offline?.storage.reinitialized).toEqual([]);
    expect(getShellState().themeMode).toBe('dark');
    expect(getShellState().onboardingRequired).toBe(false);
    expect(initI18n).toHaveBeenLastCalledWith({ language: 'de', variantResources: undefined });
    expect(__getMmkvFile('ResgridUnit')?.key).toBe(DEVICE_KEY);
  });

  it('starts an upgraded Unit install over: the legacy file is deleted and the user onboards again under a new device key', async () => {
    __seedMmkvFile('ResgridUnit', LEGACY_KEY, { SELECTED_THEME: 'dark', IS_FIRST_TIME: false });
    const { init } = startup();

    await init.run();

    const storage = getShellRuntime().offline?.storage;
    expect(storage?.keySources.ResgridUnit).toBe('secure');
    expect(storage?.reinitialized).toEqual(['ResgridUnit']);
    expect(getShellState().themeMode).toBe('system');
    expect(getShellState().onboardingRequired).toBe(true);
    expect(__getMmkvFile('ResgridUnit')?.key).not.toBe(LEGACY_KEY);
    expect(__getMmkvFile('ResgridUnit')?.data.has('SELECTED_THEME')).toBe(false);
  });

  // A sign-out the app was killed in leaves its wipe pending, and its push registration (with the ended session's
  // token) for the push service to take off. The launch's first act is that wipe: it must keep the push record.
  it('keeps the push sign-out it has not confirmed through the wipe a killed sign-out left', async () => {
    await setItemAsync(secureKeyName('ResgridUnit'), DEVICE_KEY);
    __seedMmkvFile('ResgridUnit', DEVICE_KEY, {
      [PENDING_WIPE_KEY]: 'logout',
      nativePushPendingSignOuts: '[{"id":"1"}]',
      nativePushRegistration: '{"Token":"device-token"}',
      nativePushStaleRegistrations: '[]',
      'calls-storage': '{}',
      local: 'de',
    });
    const variant = activateVariant('unit');
    const init = createAppInit({ name: 'startup-test', retry: false });
    registerDefaultInitSteps(init, createAppInit({ name: 'session-test', retry: false }), { variant, i18nResources: undefined });

    await init.run();
    await getShellRuntime().offline?.settlePendingWipe();

    const main = __getMmkvFile('ResgridUnit')?.data;
    expect(main?.has(PENDING_WIPE_KEY)).toBe(false);
    expect(main?.has('calls-storage')).toBe(false);
    expect(main?.get('nativePushPendingSignOuts')).toBe('[{"id":"1"}]');
    // The registration slots are the notifications teardown's to empty (it keeps what an unstored sign-out still needs).
    expect(main?.get('nativePushRegistration')).toBe('{"Token":"device-token"}');
    expect(main?.get('nativePushStaleRegistrations')).toBe('[]');
    expect(main?.get('local')).toBe('de');
    // The notifications teardown registers after storage opened (startup.packages): it caught up with the wipe, so the
    // ended session's scheduled local notifications, delivered pushes and badge are gone too.
    expect(pushNotificationService.clearLocalState).toHaveBeenCalledTimes(1);
  });

  // A wipe that left data behind must not let this launch read the leaving user's session or stores: the step runs it
  // again at once, and while it still leaves data behind startup stops before preferences and the session are read.
  it('stops before preferences or the session are read while the wipe a killed sign-out left is incomplete', async () => {
    await setItemAsync(secureKeyName('ResgridUnit'), DEVICE_KEY);
    __seedMmkvFile('ResgridUnit', DEVICE_KEY, { [PENDING_WIPE_KEY]: 'logout', 'calls-storage': '{}' });
    const reset = jest.fn().mockRejectedValueOnce(new Error('EBUSY')).mockRejectedValueOnce(new Error('EBUSY')).mockResolvedValue(undefined);
    defaultResetRegistry.registerStoreReset('data.calls', reset);
    const { init } = startup();

    const stopped = await init.run();
    expect(reset).toHaveBeenCalledTimes(2);
    expect(stopped).toMatchObject({ state: 'failed', failedStep: 'startup.offline' });
    expect(stopped.completedSteps).not.toContain('startup.preferences');
    expect(getShellRuntime().auth).toBeNull();
    expect(__getMmkvFile('ResgridUnit')?.data.has(PENDING_WIPE_KEY)).toBe(true);

    const ready = await init.retryNow();
    expect(ready.state).toBe('ready');
    expect(reset).toHaveBeenCalledTimes(3);
    expect(getShellRuntime().auth).not.toBeNull();

    await getShellRuntime().offline?.settlePendingWipe();
    expect(__getMmkvFile('ResgridUnit')?.data.has(PENDING_WIPE_KEY)).toBe(false);
  });

  it('runs no teardown at startup when no wipe was left pending', async () => {
    await setItemAsync(secureKeyName('ResgridUnit'), DEVICE_KEY);
    __seedMmkvFile('ResgridUnit', DEVICE_KEY, { 'calls-storage': '{}' });
    const variant = activateVariant('unit');
    const init = createAppInit({ name: 'startup-test', retry: false });
    registerDefaultInitSteps(init, createAppInit({ name: 'session-test', retry: false }), { variant, i18nResources: undefined });

    await init.run();

    expect(pushNotificationService.clearLocalState).not.toHaveBeenCalled();
    expect(__getMmkvFile('ResgridUnit')?.data.has('calls-storage')).toBe(true);
  });

  it('settles the pending wipe once startup is ready, so nothing registered after sign-in is wiped', async () => {
    await setItemAsync(secureKeyName('ResgridUnit'), DEVICE_KEY);
    __seedMmkvFile('ResgridUnit', DEVICE_KEY, { [PENDING_WIPE_KEY]: 'logout' });
    const variant = activateVariant('unit');
    const init = createAppInit({ name: 'startup-test', retry: false });
    registerDefaultInitSteps(init, createAppInit({ name: 'session-test', retry: false }), { variant, i18nResources: undefined });

    await init.run();

    while (__getMmkvFile('ResgridUnit')?.data.has(PENDING_WIPE_KEY)) await Promise.resolve();

    const afterSignIn = jest.fn();
    defaultResetRegistry.registerStoreReset('registered-after-sign-in', afterSignIn);
    expect(afterSignIn).not.toHaveBeenCalled();
  });

  it('wires notifications deep links to the route contract', async () => {
    const { init } = startup();
    await init.run();
    const deps = notificationDeps();

    expect(deps.resolveRoute?.({ kind: 'call', id: '12' })).toBeNull();
    setRouteContract(defineRoutes(['home', 'callDetail']));
    expect(deps.resolveRoute?.({ kind: 'call', id: '12' })).toBe('/call/12');
    expect(deps.isSignedIn()).toBe(false);
    expect(deps.getDeviceUuid()).toBe(deps.getDeviceUuid());
  });

  it('registers the realtime, voice and notification teardowns with the wipe registry', async () => {
    const { init } = startup();
    await init.run();

    expect([...defaultResetRegistry.getTeardowns().keys()]).toEqual(expect.arrayContaining(['realtime', 'notifications']));
    expect(registerVoiceResets).toHaveBeenCalledWith(defaultResetRegistry);
  });

  // Each local-notification cancel only logs its failure: the teardown checks what is left, so the wipe stays pending.
  it('registers the notifications teardown as removing data, failing while a local notification is still scheduled', async () => {
    const { init } = startup();
    await init.run();

    expect(defaultResetRegistry.teardownRemovesData('notifications')).toBe(true);
    expect(defaultResetRegistry.teardownRemovesData('realtime')).toBe(false);
    jest.mocked(ensureLocalNotificationsCancelled).mockRejectedValueOnce(new Error('still scheduled'));
    await expect(defaultResetRegistry.getTeardowns().get('notifications')?.('logout')).rejects.toThrow('still scheduled');
    expect(pushNotificationService.clearLocalState).toHaveBeenCalledTimes(1);
  });

  // A forced sign-out can happen with the phone in a pocket: a registered device says so after the teardown dismissed
  // the delivered notifications. A sign-out the member chose, or a device that never registered, shows nothing.
  it.each([
    ['a forced sign-out of a registered device', 'auth-rejected', 1_700_000_000_000, 1],
    ['a sign-out the member chose', 'logout', 1_700_000_000_000, 0],
    ['a forced sign-out of a device that never registered', 'auth-rejected', null, 0],
  ] as const)('leaves a signed-out notice after %s only when it should', async (_label, reason, registeredAt, notices) => {
    const { init } = startup();
    await init.run();
    mockPushStatus.current = { ...MOCK_PUSH_STATUS_EMPTY, permission: 'granted', registeredAt };
    const order: string[] = [];
    jest.mocked(pushNotificationService.clearLocalState).mockImplementationOnce(async () => {
      order.push('clear');
    });
    jest.mocked(pushNotificationService.showSignedOutNotice).mockImplementationOnce(async () => {
      order.push('notice');
    });

    try {
      await defaultResetRegistry.getTeardowns().get('notifications')?.(reason);
    } finally {
      mockPushStatus.current = MOCK_PUSH_STATUS_EMPTY;
    }

    expect(pushNotificationService.showSignedOutNotice).toHaveBeenCalledTimes(notices);
    expect(order).toEqual(notices ? ['clear', 'notice'] : ['clear']);

    if (notices) {
      expect(pushNotificationService.showSignedOutNotice).toHaveBeenCalledWith({ title: expect.stringContaining('Signed out of'), body: expect.stringContaining('call alerts') });
    }
  });

  it('sign-out unregisters push as the ending session BEFORE a server switch changes the URL, then tears down', async () => {
    const { init } = startup();
    await init.run();
    const before = getBaseApiUrl();
    let urlAtUnregister: string | null = null;
    (pushNotificationService.unregisterAtSignOut as jest.Mock).mockImplementation(async () => {
      urlAtUnregister = getBaseApiUrl();
    });
    useAuthStore.setState({ status: 'signedIn', accessToken: 'ending-token', refreshToken: 'refresh', userId: 'user-1' });

    const result = await switchServer('https://api.example.com');

    expect(result).toEqual(expect.objectContaining({ ok: true, changed: true }));
    expect(pushNotificationService.unregisterAtSignOut).toHaveBeenCalledWith('ending-token');
    expect(urlAtUnregister).toBe(before);
    expect(getBaseApiUrl()).not.toBe(before);
    expect(teardownRealtime).toHaveBeenCalled();
    expect(pushNotificationService.clearLocalState).toHaveBeenCalled();
  });

  // A registration that waited on the network (or on a previous session's push sign-out) used to wait for the app to
  // leave and re-enter the foreground.
  it('tries push registration again once the network is back, after the reconnect sequence, without prompting', async () => {
    const { init } = startup();
    await init.run();
    const runtime = getShellRuntime().offline;
    const order: string[] = [];

    if (!runtime) throw new Error('no offline runtime');
    jest.spyOn(runtime.sync, 'onReconnect').mockImplementation(async () => {
      order.push('reconnect');

      return { ok: true, completed: [], failed: [] };
    });
    jest.mocked(pushNotificationService.registerForPushNotifications).mockImplementation(async () => {
      order.push('push');

      return null;
    });
    const signedOut = useAuthStore.getState();
    useAuthStore.setState({ status: 'signedIn', accessToken: 'token', refreshToken: 'refresh', userId: 'user-1' });

    try {
      __emitNetInfo({ isConnected: false, isInternetReachable: false });
      __emitNetInfo({ isConnected: true, isInternetReachable: true });

      for (let turn = 0; turn < 50 && order.length < 2; turn += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } finally {
      useAuthStore.setState(signedOut, true);
    }

    expect(order).toEqual(['reconnect', 'push']);
    expect(pushNotificationService.registerForPushNotifications).toHaveBeenCalledWith({ requestPermission: false });
  });

  it('fetches a department config the sign-in could not load before live updates resume on reconnect', async () => {
    const { init } = startup();
    await init.run();
    const signedOut = useAuthStore.getState();
    // No refresh token: the sequence's auth step has nothing to do.
    useAuthStore.setState({ status: 'signedIn', accessToken: 'token', refreshToken: null, userId: 'user-1' });
    // SAFETY: only the field this test reads.
    jest.mocked(getConfig).mockResolvedValueOnce({ Data: { EventingUrl: 'https://events.example.com/' } } as never);
    let urlAtConnect: string | undefined;

    jest.mocked(useRealtimeStore.getState().connectAll).mockImplementationOnce(async () => {
      urlAtConnect = getShellState().departmentConfig?.EventingUrl;
    });

    try {
      await getShellRuntime().offline?.sync.onReconnect();
    } finally {
      useAuthStore.setState(signedOut, true);
    }

    expect(urlAtConnect).toBe('https://events.example.com/');
  });

  // Unit's position is only sent once a unit is selected: picking one after sign-in used to start nothing until the next
  // token refresh, up to a day later.
  it('tells the location transmitter when the unit changes, not when the active call does', async () => {
    const { init } = startup();
    await init.run();
    const listener = jest.fn();
    const stop = jest.mocked(configureLocation).mock.calls[0]?.[0].subscribeSession?.(listener);

    setActiveUnitId('12');
    expect(listener).toHaveBeenCalledTimes(1);
    setActiveCallId('5');
    expect(listener).toHaveBeenCalledTimes(1);
    useAuthStore.setState({ userId: useAuthStore.getState().userId });
    expect(listener).toHaveBeenCalledTimes(2);

    stop?.();
    setActiveUnitId('13');
    useAuthStore.setState({ userId: useAuthStore.getState().userId });
    expect(listener).toHaveBeenCalledTimes(2);
    resetActiveSession();
  });

  it('gives the data stores the device position, for longer while the watcher would have reported a move', async () => {
    const { init } = startup();
    await init.run();
    const getLocation = jest.mocked(configureData).mock.calls[0]?.[0].getLocation;
    const position = { latitude: 39.5, longitude: -104.9, heading: null, accuracy: 5, speed: null, altitude: null, timestamp: 1, source: 'watcher' as const };
    jest.mocked(getRecentLocation).mockReturnValue(position);

    expect(getLocation?.()).toEqual(position);
    jest.mocked(getLocationTransmissionStatus).mockReturnValueOnce({ ...getLocationTransmissionStatus(), watcherActive: true });
    getLocation?.();
    const [still, watched] = jest.mocked(getRecentLocation).mock.calls.map(([options]) => options.maxAgeMs);
    expect(watched).toBeGreaterThan(still ?? Infinity);
    jest.mocked(getRecentLocation).mockReturnValue(null);
  });

  it('is idempotent across runs (a background relaunch reuses what startup opened)', async () => {
    const { init } = startup();
    await init.run();
    const offline = getShellRuntime().offline;
    await init.run();
    expect(getShellRuntime().offline).toBe(offline);
    expect(pushNotificationService.initialize).toHaveBeenCalledTimes(1);
  });
});

describe('per-variant API cache policy', () => {
  it('keeps reference data a day in Unit and IC, never live data', () => {
    const minute = 60_000;
    const long = cachePolicyFor(activateVariant('ic'));

    expect(long.ttlMs?.('/Calls/GetActiveCalls', minute / 2)).toBe(minute / 2);
    expect(long.ttlMs?.('/WeatherAlerts/GetActiveAlerts', minute)).toBe(minute);
    expect(long.ttlMs?.('/Statuses/GetAllStatuses', 15 * minute)).toBeGreaterThan(15 * minute);
    expect(cachePolicyFor(activateVariant('dispatch')).ttlMs?.('/Statuses/GetAllStatuses', 15 * minute)).toBe(15 * minute);
  });
});
