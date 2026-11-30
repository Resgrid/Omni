// Native registration per push subject (Source per variant), the queue, persistence across restarts (IC), unit and
// department switch cleanup (Unit), sign-out with the outgoing session's token before any server switch, and the
// registration hook. Ported from Unit's push-notification-sign-out tests, Responder's push-notification-registration
// tests and IC's sign-out tests, adapted to injected dependencies.
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { getPushSource } from '../configure';
import { PUSH_TOKEN_TIMEOUT_MS, pushNotificationService, SIGNED_OUT_NOTICE_ID, usePushNotifications } from '../push-notification';
import { getPushRegistrationStatus, resetPushRegistrationStatus } from '../push-status';
import { onPushTokenRegistered, resetPushTokenListenersForTests } from '../push-token-listeners';
import type { PushRegistrationTrigger } from '../push-types';
import { PUSH_REGISTRATION_CHECK_INTERVAL_MS, PUSH_REGISTRATION_REFRESH_MS } from '../registration-refresh';
import { NATIVE_PUSH_PENDING_SIGN_OUTS_KEY, NATIVE_PUSH_REGISTRATION_KEY, NATIVE_PUSH_STALE_REGISTRATIONS_KEY, PENDING_SIGN_OUT_MAX_AGE_MS } from '../registration-storage';
import { BASE_API_URL, configureForTest, defaultSession, flushAll, selectVariant, type TestContext } from './helpers';
import { mockSetAppActive } from './mocks/core';
import { mockSetIsDevice } from './mocks/expo-device';
import * as notifications from './mocks/expo-notifications';
import { mockNotificationState, mockResetNotifications, mockRotatePushToken } from './mocks/expo-notifications';
import { AuthorizationStatus, mockNotifeeState, mockResetNotifee } from './mocks/notifee';

const rn = jest.requireMock('react-native') as { Platform: { OS: string } };

let ctx: TestContext;
let fetchMock: jest.Mock;

const registrations = () => ctx.api.requests.filter((request) => request.url.startsWith('/Devices/Register'));
const unregistrations = () => ctx.api.requests.filter((request) => request.url === '/Devices/UnRegisterNativePush');
const signOutCalls = () => fetchMock.mock.calls.map(([url, init]: [string, { headers: Record<string, string>; body: string }]) => ({ url, headers: init.headers, body: JSON.parse(init.body) as Record<string, unknown> }));

const register = (requestPermission = true) => pushNotificationService.registerForPushNotifications({ requestPermission });

interface UnregisterAnswer {
  ok: boolean;
  status: number;
  json: () => Promise<{ Status: string }>;
}

/** Core's answer to UnRegisterNativePush: HTTP 200 either way, the outcome in `Status`. */
const unregisterAnswer = (status: 'Success' | 'Failure'): UnregisterAnswer => ({ ok: true, status: 200, json: async () => ({ Status: status }) });
const removedAnswer = (): UnregisterAnswer => unregisterAnswer('Success');

/** Holds the next API answer; resolves (once the request was sent) to the function that releases it. */
function holdNextApiAnswer(): () => Promise<(value: unknown) => void> {
  const held: { release?: (value: unknown) => void } = {};
  ctx.api.respond.mockImplementationOnce(() => new Promise((resolve) => (held.release = resolve)));

  return async () => {
    while (!held.release) await flushAll(1);

    return held.release;
  };
}

beforeEach(() => {
  rn.Platform.OS = 'ios';
  selectVariant('unit');
  mockResetNotifications();
  mockResetNotifee();
  mockSetIsDevice(true);
  mockSetAppActive(true);
  pushNotificationService.resetForTests();
  resetPushTokenListenersForTests();
  resetPushRegistrationStatus();
  ctx = configureForTest();
  fetchMock = jest.fn(async () => removedAnswer());
  (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
});

describe('registration per subject', () => {
  it('registers a unit device on the active unit (Unit)', async () => {
    await expect(register()).resolves.toBe('device-token');
    expect(registrations()).toEqual([{ method: 'POST', url: '/Devices/RegisterUnitDevice', data: { Platform: 1, Token: 'device-token', DeviceUuid: 'device-uuid', Prefix: 'DEPT', UnitId: '12' } }]);
  });

  it('registers the Responder person with no unit and no Source', async () => {
    selectVariant('responder');
    await register();
    expect(registrations()).toEqual([{ method: 'POST', url: '/Devices/RegisterDevice', data: { Platform: 1, Token: 'device-token', DeviceUuid: 'device-uuid', Prefix: 'DEPT' } }]);
  });

  // BigBoard's own Source keeps its tokens off Responder's push integrations: on the shared subscriber a BigBoard token
  // would replace the member's Responder phone token.
  it("registers the BigBoard user with Source 'BigBoard' and takes it off with the same Source", async () => {
    selectVariant('bigboard');
    await register();
    expect(registrations()).toEqual([{ method: 'POST', url: '/Devices/RegisterDevice', data: { Platform: 1, Token: 'device-token', DeviceUuid: 'device-uuid', Prefix: 'DEPT', Source: 'BigBoard' } }]);

    await pushNotificationService.unregisterAtSignOut('access-token');
    expect(signOutCalls().map((call) => call.body)).toEqual([{ Token: 'device-token', Prefix: 'DEPT', Source: 'BigBoard' }]);
  });

  it('gives every user-subject app its own Source, none of them Responder', () => {
    const sources = (['responder', 'dispatch', 'bigboard'] as const).map((variant) => {
      selectVariant(variant);

      return getPushSource() ?? null;
    });

    expect(sources).toEqual([null, 'Dispatch', 'BigBoard']);
  });

  // Dispatch's own Source (manifest capabilities.push.source) lets Core keep its tokens on Dispatch's push integrations.
  it("registers the Dispatch user with Source 'Dispatch' and keeps it with the registration", async () => {
    selectVariant('dispatch');
    await register();
    expect(registrations()).toEqual([{ method: 'POST', url: '/Devices/RegisterDevice', data: { Platform: 1, Token: 'device-token', DeviceUuid: 'device-uuid', Prefix: 'DEPT', Source: 'Dispatch' } }]);
    expect(ctx.storage.getJSON(NATIVE_PUSH_REGISTRATION_KEY)).toEqual({ UserId: 'user-1', Token: 'device-token', Prefix: 'DEPT', Source: 'Dispatch' });
  });

  it("takes a Dispatch registration off at sign-out with Source 'Dispatch'", async () => {
    selectVariant('dispatch');
    await register();
    await pushNotificationService.unregisterAtSignOut('access-token');
    expect(signOutCalls().map((call) => call.body)).toEqual([{ Token: 'device-token', Prefix: 'DEPT', Source: 'Dispatch' }]);
  });

  // A build that sent no Source left this registration; Core files both on the same integration until it routes
  // Dispatch's Source, so removing the old one as "previous" would take the new token off again.
  it('keeps the token when Dispatch first registers with its Source over a registration made without one', async () => {
    selectVariant('dispatch');
    ctx.storage.setJSON(NATIVE_PUSH_REGISTRATION_KEY, { UserId: 'user-1', Token: 'device-token', Prefix: 'DEPT' });
    await register();
    await flushAll();
    expect(registrations().map((request) => request.data?.Source)).toEqual(['Dispatch']);
    expect(unregistrations()).toEqual([]);
    expect(ctx.storage.getJSON(NATIVE_PUSH_STALE_REGISTRATIONS_KEY)).toBeNull();
  });

  it("registers the IC user with Source 'IC'", async () => {
    selectVariant('ic');
    await register();
    expect(registrations()).toEqual([{ method: 'POST', url: '/Devices/RegisterDevice', data: { Platform: 1, Token: 'device-token', DeviceUuid: 'device-uuid', Prefix: 'DEPT', Source: 'IC' } }]);
  });

  it('uses the Android platform id on Android', async () => {
    rn.Platform.OS = 'android';
    await register();
    expect(registrations()[0].data?.Platform).toBe(2);
  });

  it('registers nothing for a variant whose push subject is none', async () => {
    // A Source goes only with the user subject.
    selectVariant('bigboard', { subject: 'none', source: undefined });
    await expect(register()).resolves.toBeNull();
    expect(ctx.api.requests).toEqual([]);
  });

  it.each([
    ['signed out', () => (ctx.state.signedIn = false)],
    ['no session', () => (ctx.state.session = null)],
    ['no active unit', () => (ctx.state.unitId = null)],
    ['a simulator', () => mockSetIsDevice(false)],
    ['permission refused', () => ((mockNotificationState.requestedPermission = 'denied'), (mockNotificationState.permission = 'denied'))],
    ['notifee permission denied', () => (mockNotifeeState.authorizationStatus = AuthorizationStatus.DENIED)],
    ['no token', () => (mockNotificationState.token = '')],
  ])('registers nothing with %s', async (_label, arrange) => {
    arrange();
    await expect(register()).resolves.toBeNull();
    expect(registrations()).toEqual([]);
  });

  it('prompts for permission by default and never when asked not to', async () => {
    mockNotificationState.permission = 'undetermined';
    mockNotificationState.requestedPermission = 'undetermined';
    await register(false);
    expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(registrations()).toEqual([]);

    mockNotificationState.requestedPermission = 'granted';
    await register(true);
    expect(notifications.requestPermissionsAsync).toHaveBeenCalledWith({ ios: { allowAlert: true, allowBadge: true, allowSound: true, allowCriticalAlerts: true } });
    expect(registrations()).toHaveLength(1);
  });
});

describe('re-registration', () => {
  beforeEach(() => {
    selectVariant('responder');
  });

  it('does not register the same server, subject, department and token twice', async () => {
    await register();
    await register(false);
    expect(registrations()).toHaveLength(1);
  });

  it.each([
    ['the department changes', () => ctx.state.session && (ctx.state.session = { ...ctx.state.session, departmentCode: 'OTHER' })],
    ['the server changes', () => (ctx.state.baseUrl = 'https://other.test/api/v4')],
    ['the token rotates', () => (mockNotificationState.token = 'rotated-token')],
  ])('registers again when %s', async (_label, change) => {
    await register();
    change();
    await register();
    expect(registrations()).toHaveLength(2);
  });

  it('retries a registration the server did not accept', async () => {
    ctx.api.respond.mockResolvedValueOnce({ Status: 'Failure' });
    await expect(register()).resolves.toBeNull();
    await expect(register()).resolves.toBe('device-token');
    expect(registrations()).toHaveLength(2);
  });

  it('retries a registration that failed to reach the server', async () => {
    ctx.api.respond.mockRejectedValueOnce(new Error('Network Error'));
    await expect(register()).resolves.toBeNull();
    await register();
    expect(registrations()).toHaveLength(2);
  });

  it('registers again after resetRegistration (department/store reset)', async () => {
    await register();
    pushNotificationService.resetRegistration();
    await register();
    expect(registrations()).toHaveLength(2);
  });

  it('runs registrations one at a time', async () => {
    const waitForRequest = holdNextApiAnswer();
    const first = register();
    const second = register();
    const release = await waitForRequest();
    expect(registrations()).toHaveLength(1);
    release({ Status: 'Queued' });
    await Promise.all([first, second]);
    // The second found the identity already registered.
    expect(registrations()).toHaveLength(1);
  });

  // Core answers Queued before its Novu write, and that write replaces the subscriber's token: a device that stays
  // running must send its registration again, or a lost or taken-over one never comes back until a restart.
  it.each(['responder', 'unit'] as const)('sends an unchanged registration again once it is due, and not before (%s)', async (variant) => {
    selectVariant(variant);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);

    try {
      await register();
      clock.mockReturnValue(1_000_000 + PUSH_REGISTRATION_REFRESH_MS - 1);
      await register(false);
      expect(registrations()).toHaveLength(1);

      clock.mockReturnValue(1_000_000 + PUSH_REGISTRATION_REFRESH_MS);
      await register(false);
      expect(registrations()).toHaveLength(2);
      expect(registrations()[1].data).toEqual(registrations()[0].data);
      // The same subscriber again: nothing is taken off.
      expect(unregistrations()).toEqual([]);

      // The refreshed registration starts a new period.
      clock.mockReturnValue(1_000_000 + PUSH_REGISTRATION_REFRESH_MS + 60_000);
      await register(false);
      expect(registrations()).toHaveLength(2);
    } finally {
      clock.mockRestore();
    }
  });

  it('sends the registration again when the clock went back past it', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(5_000_000);

    try {
      await register();
      clock.mockReturnValue(4_000_000);
      await register(false);
      expect(registrations()).toHaveLength(2);
    } finally {
      clock.mockRestore();
    }
  });

  it('tells the followers (the Dispatch desk) about a refreshed registration', async () => {
    const heard: string[] = [];
    const stop = onPushTokenRegistered((registered) => heard.push(registered.token));
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);

    try {
      await register();
      clock.mockReturnValue(1_000_000 + PUSH_REGISTRATION_REFRESH_MS);
      await register(false);
      expect(heard).toEqual(['device-token', 'device-token']);
    } finally {
      clock.mockRestore();
      stop();
    }
  });

  it('does not register a session that moved on while its token was sorted out', async () => {
    notifications.getDevicePushTokenAsync.mockImplementationOnce(async () => {
      if (ctx.state.session) ctx.state.session = { ...ctx.state.session, departmentCode: 'MOVED' };

      return { type: 'ios', data: 'device-token' };
    });
    await expect(register()).resolves.toBeNull();
    expect(registrations()).toEqual([]);
  });
});

describe('device token changes', () => {
  beforeEach(async () => {
    selectVariant('responder');
    await pushNotificationService.initialize();
  });

  it('registers a token the OS replaced while the app runs, without waiting for the foreground', async () => {
    await register();
    notifee().requestPermission.mockClear();
    mockRotatePushToken('fcm-rotated');
    await flushAll(20);
    expect(registrations().map((request) => request.data?.Token)).toEqual(['device-token', 'fcm-rotated']);
    // Never prompts: the permission was already sorted out.
    expect(notifee().requestPermission).not.toHaveBeenCalled();
  });

  it('ignores the token the app already holds (iOS reports its own reads too)', async () => {
    await register();
    mockRotatePushToken('device-token');
    await flushAll(20);
    expect(registrations()).toHaveLength(1);
  });

  it.each([
    ['signed out', () => (ctx.state.signedIn = false)],
    ['listeners removed', () => pushNotificationService.cleanup()],
  ])('registers nothing when %s', async (_label, arrange) => {
    arrange();
    mockRotatePushToken('fcm-rotated');
    await flushAll(20);
    expect(registrations()).toEqual([]);
  });
});

describe('persistence (IC)', () => {
  beforeEach(() => {
    selectVariant('ic');
  });

  it("keeps the registration in IC's nativePushRegistration key", async () => {
    await register();
    expect(ctx.storage.getJSON(NATIVE_PUSH_REGISTRATION_KEY)).toEqual({ UserId: 'user-1', Token: 'device-token', Prefix: 'DEPT', Source: 'IC' });
  });

  it('takes a registration made before a restart off at sign-out', async () => {
    // What an IC store build (or an earlier run) left behind.
    ctx.storage.setJSON(NATIVE_PUSH_REGISTRATION_KEY, { UserId: 'user-1', Token: 'old-token', Prefix: 'DEPT', Source: 'IC' });
    await pushNotificationService.unregisterAtSignOut('access-token');
    expect(signOutCalls()).toEqual([
      {
        url: `${BASE_API_URL}/Devices/UnRegisterNativePush`,
        headers: { 'X-Resgrid-Client': 'test', 'Content-Type': 'application/json', Authorization: 'Bearer access-token' },
        body: { Token: 'old-token', Prefix: 'DEPT', Source: 'IC' },
      },
    ]);
    expect(ctx.storage.getJSON(NATIVE_PUSH_REGISTRATION_KEY)).toBeNull();
  });

  it("leaves another user's stored registration alone, but forgets it", async () => {
    ctx.storage.setJSON(NATIVE_PUSH_REGISTRATION_KEY, { UserId: 'someone-else', Token: 'old-token', Prefix: 'DEPT', Source: 'IC' });
    await pushNotificationService.unregisterAtSignOut('access-token');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ctx.storage.getJSON(NATIVE_PUSH_REGISTRATION_KEY)).toBeNull();
  });

  it('ignores a corrupt stored registration', async () => {
    ctx.storage.setJSON(NATIVE_PUSH_REGISTRATION_KEY, { Token: 5 });
    await pushNotificationService.unregisterAtSignOut('access-token');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('switching units (Unit)', () => {
  it('takes the token off the unit the device left, after the new unit is registered', async () => {
    await register();
    ctx.state.unitId = '13';
    await register();
    expect(ctx.api.requests.map((request) => `${request.url}:${String(request.data?.UnitId)}`)).toEqual(['/Devices/RegisterUnitDevice:12', '/Devices/RegisterUnitDevice:13', '/Devices/UnRegisterNativePush:12']);
    expect(unregistrations()[0].data).toEqual({ Token: 'device-token', Prefix: 'DEPT', UnitId: '12' });
  });

  it('leaves the unit alone when the same unit registers again', async () => {
    await register();
    pushNotificationService.resetRegistration();
    await register();
    expect(unregistrations()).toEqual([]);
  });

  it('takes the token off the old department when the unit moves to another one', async () => {
    await register();

    if (ctx.state.session) ctx.state.session = { ...ctx.state.session, departmentCode: 'NEW' };
    await register();
    expect(unregistrations()[0].data).toEqual({ Token: 'device-token', Prefix: 'DEPT', UnitId: '12' });
  });

  it('keeps the old unit when the new unit could not be registered', async () => {
    await register();
    ctx.state.unitId = '13';
    ctx.api.respond.mockRejectedValueOnce(new Error('offline'));
    await register();
    expect(unregistrations()).toEqual([]);
    expect(ctx.storage.getJSON(NATIVE_PUSH_REGISTRATION_KEY)).toMatchObject({ UnitId: '12' });
  });

  it('keeps an old unit the server did not clear, retries it next time and takes both off at sign-out', async () => {
    await register();
    ctx.state.unitId = '13';
    ctx.api.respond.mockImplementation(async (record) => (record.url.includes('/Devices/Register') ? { Status: 'Queued' } : { Status: 'Failure' }));
    await register();
    expect(ctx.storage.getJSON(NATIVE_PUSH_STALE_REGISTRATIONS_KEY)).toEqual([{ UserId: 'user-1', Token: 'device-token', Prefix: 'DEPT', UnitId: '12' }]);

    // Retried on the next registration.
    mockNotificationState.token = 'rotated';
    await register();
    expect(unregistrations()).toHaveLength(2);

    await pushNotificationService.unregisterAtSignOut('access-token');
    expect(signOutCalls().map((call) => call.body)).toEqual([
      { Token: 'rotated', Prefix: 'DEPT', UnitId: '13' },
      { Token: 'device-token', Prefix: 'DEPT', UnitId: '12' },
    ]);
  });

  it('does not take the token off a pending old unit the device has come back to', async () => {
    await register();
    ctx.state.unitId = '13';
    ctx.api.respond.mockImplementation(async (record) => (record.url.includes('/Devices/Register') ? { Status: 'Queued' } : { Status: 'Failure' }));
    await register();
    ctx.api.respond.mockImplementation(async (record) => (record.url.includes('/Devices/Register') ? { Status: 'Queued' } : { Status: 'Success' }));
    ctx.state.unitId = '12';
    await register();
    // 13 is now stale and removed; 12 (current again) is never unregistered after the return.
    expect(unregistrations().map((request) => request.data?.UnitId)).toEqual(['12', '13']);
    expect(ctx.storage.getJSON(NATIVE_PUSH_STALE_REGISTRATIONS_KEY)).toBeNull();
  });
});

describe('sign-out', () => {
  it('takes the registered token off as the signing-out session, straight to the server', async () => {
    await register();
    await pushNotificationService.unregisterAtSignOut('access-token');
    expect(signOutCalls()).toEqual([
      {
        url: `${BASE_API_URL}/Devices/UnRegisterNativePush`,
        headers: { 'X-Resgrid-Client': 'test', 'Content-Type': 'application/json', Authorization: 'Bearer access-token' },
        body: { Token: 'device-token', Prefix: 'DEPT', UnitId: '12' },
      },
    ]);
    // Not through the api client (its 401 handling would re-enter logout).
    expect(unregistrations()).toEqual([]);
  });

  it('reads the server synchronously, so a server switch right after sign-out does not redirect the call', async () => {
    await register();
    const done = pushNotificationService.unregisterAtSignOut('access-token');
    ctx.state.baseUrl = 'https://new-server.test/api/v4';
    await done;
    expect(signOutCalls()[0].url).toBe(`${BASE_API_URL}/Devices/UnRegisterNativePush`);
  });

  it('unregisters before the local teardown, and only once per registration', async () => {
    await register();
    const order: string[] = [];
    fetchMock.mockImplementation(async () => {
      order.push('unregister');

      return removedAnswer();
    });
    notifications.setBadgeCountAsync.mockImplementation(async () => {
      order.push('local');

      return true;
    });
    await pushNotificationService.unregisterAtSignOut('access-token');
    await pushNotificationService.clearLocalState();
    await pushNotificationService.unregisterAtSignOut('access-token');
    expect(order).toEqual(['unregister', 'local']);
  });

  it('does not call the server without an access token or a registration', async () => {
    await pushNotificationService.unregisterAtSignOut('access-token');
    await register();
    await pushNotificationService.unregisterAtSignOut(null);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lets sign-out carry on when the server refuses or is unreachable', async () => {
    await register();
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500 });
    await expect(pushNotificationService.unregisterAtSignOut('access-token')).resolves.toBeUndefined();
    pushNotificationService.resetRegistration();
    await register();
    fetchMock.mockRejectedValueOnce(new Error('Network Error'));
    await expect(pushNotificationService.unregisterAtSignOut('access-token')).resolves.toBeUndefined();
  });

  it('registers again for the next session', async () => {
    await register();
    await pushNotificationService.unregisterAtSignOut('access-token');
    await register();
    expect(registrations()).toHaveLength(2);
  });

  describe('a sign-out the server has not confirmed (app killed, offline, refused)', () => {
    const pending = () => ctx.storage.getJSON<{ accessToken: string | null; apiUrl: string; registrations: unknown[] }[]>(NATIVE_PUSH_PENDING_SIGN_OUTS_KEY);
    const unregisterCalls = () => signOutCalls().filter((call) => call.url.endsWith('/Devices/UnRegisterNativePush'));

    it('records the ended session before any request, and drops the record once the server took the token off', async () => {
      await register();
      let answer: (value: UnregisterAnswer) => void = () => undefined;
      fetchMock.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
      const signingOut = pushNotificationService.unregisterAtSignOut('access-token');
      expect(pending()).toEqual([expect.objectContaining({ accessToken: 'access-token', apiUrl: BASE_API_URL, registrations: [{ UserId: 'user-1', Token: 'device-token', Prefix: 'DEPT', UnitId: '12' }] })]);

      answer(removedAnswer());
      await signingOut;
      expect(pending()).toBeNull();
      expect(notifications.unregisterForNotificationsAsync).not.toHaveBeenCalled();
    });

    it('records the sign-out before the registration leaves its own slot, so an app killed between the two keeps one', async () => {
      await register();
      const order: string[] = [];
      const setJSON = ctx.storage.setJSON.bind(ctx.storage);
      const remove = ctx.storage.delete.bind(ctx.storage);
      jest.spyOn(ctx.storage, 'setJSON').mockImplementation((key, value) => {
        order.push(`set ${key}`);

        return setJSON(key, value);
      });
      jest.spyOn(ctx.storage, 'delete').mockImplementation((key) => {
        order.push(`delete ${key}`);
        remove(key);
      });
      fetchMock.mockRejectedValueOnce(new Error('Network Error'));

      await pushNotificationService.unregisterAtSignOut('ended-token');

      expect(order.indexOf(`set ${NATIVE_PUSH_PENDING_SIGN_OUTS_KEY}`)).toBeGreaterThanOrEqual(0);
      expect(order.indexOf(`set ${NATIVE_PUSH_PENDING_SIGN_OUTS_KEY}`)).toBeLessThan(order.indexOf(`delete ${NATIVE_PUSH_REGISTRATION_KEY}`));
    });

    it('leaves the registration in its slot when storage refuses the sign-out record', async () => {
      await register();
      const setJSON = ctx.storage.setJSON.bind(ctx.storage);
      jest.spyOn(ctx.storage, 'setJSON').mockImplementation((key, value) => (key === NATIVE_PUSH_PENDING_SIGN_OUTS_KEY ? false : setJSON(key, value)));
      fetchMock.mockRejectedValueOnce(new Error('Network Error'));

      await pushNotificationService.unregisterAtSignOut('ended-token');

      expect(pending()).toBeNull();
      expect(ctx.storage.getJSON(NATIVE_PUSH_REGISTRATION_KEY)).toEqual({ UserId: 'user-1', Token: 'device-token', Prefix: 'DEPT', UnitId: '12' });
    });

    it('keeps that registration in its slot through the sign-out wipe until storage takes the record, then frees it', async () => {
      await register();
      const setJSON = ctx.storage.setJSON.bind(ctx.storage);
      const refusing = jest.spyOn(ctx.storage, 'setJSON').mockImplementation((key, value) => (key === NATIVE_PUSH_PENDING_SIGN_OUTS_KEY ? false : setJSON(key, value)));
      fetchMock.mockRejectedValue(new Error('Network Error'));
      await pushNotificationService.unregisterAtSignOut('ended-token');

      // The wipe's teardown: the record is still only in memory, so the registration stays where a later pass finds it.
      await pushNotificationService.clearLocalState();
      expect(pending()).toBeNull();
      expect(ctx.storage.getJSON(NATIVE_PUSH_REGISTRATION_KEY)).toEqual({ UserId: 'user-1', Token: 'device-token', Prefix: 'DEPT', UnitId: '12' });

      // Storing it is tried again at the next wipe; once it is stored, the slot goes.
      refusing.mockRestore();
      await pushNotificationService.clearLocalState();
      expect(pending()).toEqual([expect.objectContaining({ accessToken: 'ended-token', registrations: [{ UserId: 'user-1', Token: 'device-token', Prefix: 'DEPT', UnitId: '12' }] })]);
      expect(ctx.storage.getJSON(NATIVE_PUSH_REGISTRATION_KEY)).toBeNull();
    });

    it('waits to register while the stored sign-outs cannot be read, and registers once they can', async () => {
      await register();
      fetchMock.mockRejectedValueOnce(new Error('Network Error'));
      await pushNotificationService.unregisterAtSignOut('ended-token');
      expect(pending()).toHaveLength(1);

      // The key is there but reads as nothing: a failed read, not an empty list.
      const getJSON = ctx.storage.getJSON.bind(ctx.storage);
      const unreadable = jest.spyOn(ctx.storage, 'getJSON').mockImplementation((key) => (key === NATIVE_PUSH_PENDING_SIGN_OUTS_KEY ? null : getJSON(key)));
      ctx.state.session = { ...defaultSession(), userId: 'user-2' };
      await expect(register()).resolves.toBeNull();
      expect(registrations()).toHaveLength(1);

      unreadable.mockRestore();
      fetchMock.mockImplementation(async () => removedAnswer());
      await register();
      expect(pending()).toBeNull();
      expect(registrations()).toHaveLength(2);
    });

    it('never loops on its own token reads while it waits for a sign-out list that cannot be read', async () => {
      await pushNotificationService.initialize();
      await register();
      fetchMock.mockRejectedValueOnce(new Error('Network Error'));
      await pushNotificationService.unregisterAtSignOut('ended-token');
      const getJSON = ctx.storage.getJSON.bind(ctx.storage);
      jest.spyOn(ctx.storage, 'getJSON').mockImplementation((key) => (key === NATIVE_PUSH_PENDING_SIGN_OUTS_KEY ? null : getJSON(key)));
      ctx.state.session = { ...defaultSession(), userId: 'user-2' };
      // SDK 58: reading the device token fires the token-change listener with the token read.
      notifications.getDevicePushTokenAsync.mockImplementation(async () => {
        const token = { type: 'ios', data: mockNotificationState.token };

        mockNotificationState.pushTokens.forEach((listener) => listener(token));

        return token;
      });
      notifications.getDevicePushTokenAsync.mockClear();

      mockRotatePushToken('device-token-new');
      await flushAll(60);

      // The change is registered once (blocked by the unreadable list); its own reads queue nothing more.
      expect(notifications.getDevicePushTokenAsync.mock.calls.length).toBeLessThanOrEqual(2);
      expect(getPushRegistrationStatus().blocked).toBe('pendingSignOut');
    });

    it('never registers the next session with a token a sign-out storage refused to record still holds on the server (Android)', async () => {
      rn.Platform.OS = 'android';
      await register();
      const setJSON = ctx.storage.setJSON.bind(ctx.storage);
      jest.spyOn(ctx.storage, 'setJSON').mockImplementation((key, value) => (key === NATIVE_PUSH_PENDING_SIGN_OUTS_KEY ? false : setJSON(key, value)));
      fetchMock.mockResolvedValue({ ok: false, status: 503 });
      await pushNotificationService.unregisterAtSignOut('ended-token');

      ctx.state.session = { ...defaultSession(), userId: 'user-2' };
      await register();

      // Tried again as the ended session before anything registered, and the next session got a new device token.
      expect(unregisterCalls()).toHaveLength(2);
      expect(registrations().map((request) => request.data?.Token)).toEqual(['device-token', 'device-token-rotated']);
    });

    it('stores a sign-out storage refused once storage takes it, before the next registration (Android)', async () => {
      rn.Platform.OS = 'android';
      await register();
      const setJSON = ctx.storage.setJSON.bind(ctx.storage);
      const refusing = jest.spyOn(ctx.storage, 'setJSON').mockImplementation((key, value) => (key === NATIVE_PUSH_PENDING_SIGN_OUTS_KEY ? false : setJSON(key, value)));
      fetchMock.mockRejectedValue(new Error('Network Error'));
      await pushNotificationService.unregisterAtSignOut('ended-token');
      expect(pending()).toBeNull();

      refusing.mockRestore();
      await register();

      // Kept for a restart now, so its registration has left its own slot for the next session's.
      expect(pending()).toEqual([expect.objectContaining({ accessToken: 'ended-token', registrations: [{ UserId: 'user-1', Token: 'device-token', Prefix: 'DEPT', UnitId: '12' }] })]);
      expect(ctx.storage.getJSON(NATIVE_PUSH_REGISTRATION_KEY)).toEqual(expect.objectContaining({ Token: 'device-token-rotated' }));
    });

    it('takes the token off as the ended session at the next launch when the app died during sign-out', async () => {
      await register();
      // The request never answers: the app is killed while sign-out waits on it.
      fetchMock.mockImplementationOnce(() => new Promise(() => undefined));
      void pushNotificationService.unregisterAtSignOut('ended-token');
      await flushAll();

      // The next launch: a new process on the same storage.
      pushNotificationService.resetForTests();
      ctx.state.signedIn = false;
      await pushNotificationService.initialize();
      await flushAll();

      expect(unregisterCalls()).toHaveLength(2);
      expect(unregisterCalls()[1]).toEqual({
        url: `${BASE_API_URL}/Devices/UnRegisterNativePush`,
        headers: { 'X-Resgrid-Client': 'test', 'Content-Type': 'application/json', Authorization: 'Bearer ended-token' },
        body: { Token: 'device-token', Prefix: 'DEPT', UnitId: '12' },
      });
      expect(pending()).toBeNull();
    });

    it('keeps a sign-out the server could not answer and finishes it before the next registration', async () => {
      await register();
      fetchMock.mockRejectedValueOnce(new Error('Network Error'));
      await pushNotificationService.unregisterAtSignOut('ended-token');
      expect(pending()).toHaveLength(1);
      expect(notifications.unregisterForNotificationsAsync).not.toHaveBeenCalled();

      const order: string[] = [];
      fetchMock.mockImplementation(async () => {
        order.push('unregister previous session');

        return removedAnswer();
      });
      ctx.api.respond.mockImplementationOnce(async () => {
        order.push('register next session');

        return { Status: 'Queued' };
      });
      await register();
      expect(order).toEqual(['unregister previous session', 'register next session']);
      expect(pending()).toBeNull();
    });

    it('replaces the device token when the ended session can no longer take it off, and registers the new one next (Android)', async () => {
      rn.Platform.OS = 'android';
      await register();
      fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
      await pushNotificationService.unregisterAtSignOut('expired-token');
      expect(notifications.unregisterForNotificationsAsync).toHaveBeenCalledTimes(1);
      expect(pending()).toBeNull();

      await register();
      expect(registrations().map((request) => request.data?.Token)).toEqual(['device-token', 'device-token-rotated']);
    });

    // Owner decision 2026-11-30: unregistering the APNs token made APNs answer `Unregistered` for the member's own
    // subscriber after a forced sign-out, so their call alerts stopped until they signed in again.
    it('keeps the APNs token when the server refuses to take it off, drops the record and registers the same token next (iOS)', async () => {
      await register();
      fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
      await pushNotificationService.unregisterAtSignOut('expired-token');
      expect(notifications.unregisterForNotificationsAsync).not.toHaveBeenCalled();
      expect(pending()).toBeNull();

      await register();
      expect(notifications.unregisterForNotificationsAsync).not.toHaveBeenCalled();
      expect(registrations().map((request) => request.data?.Token)).toEqual(['device-token', 'device-token']);
    });

    it('keeps the APNs token once the ended token is past its lifetime, and drops the record (iOS)', async () => {
      await register();
      fetchMock.mockRejectedValueOnce(new Error('Network Error'));
      await pushNotificationService.unregisterAtSignOut('ended-token');
      const now = Date.now();
      const clock = jest.spyOn(Date, 'now').mockReturnValue(now + PENDING_SIGN_OUT_MAX_AGE_MS + 1);

      try {
        await expect(register()).resolves.toBe('device-token');
      } finally {
        clock.mockRestore();
      }

      expect(unregisterCalls()).toHaveLength(1);
      expect(notifications.unregisterForNotificationsAsync).not.toHaveBeenCalled();
      expect(pending()).toBeNull();
    });

    it('stops using the ended token after its lifetime and replaces the device token instead (Android)', async () => {
      rn.Platform.OS = 'android';
      await register();
      fetchMock.mockRejectedValueOnce(new Error('Network Error'));
      await pushNotificationService.unregisterAtSignOut('ended-token');
      const now = Date.now();
      const clock = jest.spyOn(Date, 'now').mockReturnValue(now + PENDING_SIGN_OUT_MAX_AGE_MS + 1);

      try {
        await register();
      } finally {
        clock.mockRestore();
      }

      expect(unregisterCalls()).toHaveLength(1);
      expect(notifications.unregisterForNotificationsAsync).toHaveBeenCalledTimes(1);
      expect(pending()).toBeNull();
    });

    it('keeps a sign-out Core answered 200 with Failure, and tries it again before the next registration', async () => {
      await register();
      fetchMock.mockResolvedValueOnce(unregisterAnswer('Failure'));
      await pushNotificationService.unregisterAtSignOut('ended-token');
      expect(pending()).toHaveLength(1);
      expect(notifications.unregisterForNotificationsAsync).not.toHaveBeenCalled();

      await register();
      expect(unregisterCalls()).toHaveLength(2);
      expect(pending()).toBeNull();
    });

    it('keeps a refused sign-out recorded until the device token has been replaced (Android)', async () => {
      rn.Platform.OS = 'android';
      await register();
      fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
      notifications.unregisterForNotificationsAsync.mockRejectedValueOnce(new Error('unavailable'));
      await pushNotificationService.unregisterAtSignOut('expired-token');
      expect(pending()).toHaveLength(1);

      // The next registration: refused again, and this time the token is replaced before anything registers.
      fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
      await register();
      expect(pending()).toBeNull();
      expect(registrations().map((request) => request.data?.Token)).toEqual(['device-token', 'device-token-rotated']);
    });

    it('never registers the next session with a token the previous session still holds on the server (Android)', async () => {
      rn.Platform.OS = 'android';
      await register();
      fetchMock.mockRejectedValue(new Error('Network Error'));
      await pushNotificationService.unregisterAtSignOut('ended-token');

      await register();
      expect(registrations().map((request) => request.data?.Token)).toEqual(['device-token', 'device-token-rotated']);
      // Still taken off as the ended session later: it holds the old token, not the new one.
      expect(pending()).toEqual([expect.objectContaining({ registrations: [expect.objectContaining({ Token: 'device-token' })] })]);
    });

    it('waits, without unregistering its APNs token, while the previous session still holds that token (iOS)', async () => {
      await register();
      fetchMock.mockRejectedValue(new Error('Network Error'));
      await pushNotificationService.unregisterAtSignOut('ended-token');

      await expect(register()).resolves.toBeNull();
      expect(notifications.unregisterForNotificationsAsync).not.toHaveBeenCalled();
      expect(registrations()).toHaveLength(1);
      expect(getPushRegistrationStatus().blocked).toBe('pendingSignOut');

      // Once the server takes it off the ended session, the same token registers for this one.
      fetchMock.mockImplementation(async () => removedAnswer());
      await expect(register()).resolves.toBe('device-token');
      expect(pending()).toBeNull();
      expect(registrations().map((request) => request.data?.Token)).toEqual(['device-token', 'device-token']);
    });
  });

  describe('while a registration is in flight', () => {
    it('takes a registration that lands after sign-out off with that session token and server, and never keeps it', async () => {
      const waitForRequest = holdNextApiAnswer();
      const pending = register();
      const release = await waitForRequest();

      await pushNotificationService.unregisterAtSignOut('signed-out-token');
      ctx.state.baseUrl = 'https://new-server.test/api/v4';
      release({ Status: 'Queued' });
      await expect(pending).resolves.toBeNull();

      expect(signOutCalls()).toEqual([
        {
          url: `${BASE_API_URL}/Devices/UnRegisterNativePush`,
          headers: { 'X-Resgrid-Client': 'test', 'Content-Type': 'application/json', Authorization: 'Bearer signed-out-token' },
          body: { Token: 'device-token', Prefix: 'DEPT', UnitId: '12' },
        },
      ]);
      expect(ctx.storage.getJSON(NATIVE_PUSH_REGISTRATION_KEY)).toBeNull();
    });

    it('does not register at all when sign-out comes before the request is sent', async () => {
      notifications.getDevicePushTokenAsync.mockImplementationOnce(async () => {
        await pushNotificationService.unregisterAtSignOut('access-token');

        return { type: 'ios', data: 'device-token' };
      });
      await expect(register()).resolves.toBeNull();
      expect(registrations()).toEqual([]);
    });
  });
});

// What Settings → Notifications, the alerts-off banner and the Sentry `push` context show (support's view of a device).
describe('push status', () => {
  const coreMock = jest.requireMock<{ logger: { warn: jest.Mock }; setSentryContext: jest.Mock }>('@resgrid/core');
  const notRegisteredWarnings = () => coreMock.logger.warn.mock.calls.filter(([entry]: [{ message: string }]) => entry.message === 'Push: this device is not registered for push notifications');

  beforeEach(() => {
    selectVariant('responder');
    coreMock.logger.warn.mockClear();
    coreMock.setSentryContext.mockClear();
  });

  it('records the permission, the time and the last characters of the token the server took', async () => {
    const before = Date.now();
    await register();

    expect(getPushRegistrationStatus()).toEqual(expect.objectContaining({ permission: 'granted', tokenSuffix: 'device-token'.slice(-6), blocked: null, serverStatus: null }));
    expect(getPushRegistrationStatus().registeredAt).toBeGreaterThanOrEqual(before);
    expect(coreMock.setSentryContext).toHaveBeenLastCalledWith('push', expect.objectContaining({ permission: 'granted', pushIdSuffix: 'device-token'.slice(-6), blocked: null }));
  });

  it('says notifications are off on a check that does not prompt, and logs it once', async () => {
    mockNotificationState.permission = 'denied';
    await register(false);
    await register(false);

    expect(registrations()).toEqual([]);
    expect(getPushRegistrationStatus()).toEqual(expect.objectContaining({ permission: 'denied', blocked: 'permission', registeredAt: null }));
    expect(notRegisteredWarnings()).toHaveLength(1);
  });

  it('tells provisional (quiet) iOS delivery apart from a permission never asked for', async () => {
    // SAFETY: expo answers `ios` beside `status` on iOS; the mock's declared answer lists only `status`.
    notifications.getPermissionsAsync.mockResolvedValueOnce({ status: 'undetermined', ios: { status: notifications.IosAuthorizationStatus.PROVISIONAL } } as never);
    await register(false);

    expect(getPushRegistrationStatus()).toEqual(expect.objectContaining({ permission: 'provisional', blocked: 'permission' }));
  });

  it("keeps the server's answer to a registration it did not accept, and clears it once one is", async () => {
    ctx.api.respond.mockResolvedValueOnce({ Status: 'Failure' });
    await register();
    expect(getPushRegistrationStatus()).toEqual(expect.objectContaining({ blocked: 'notAccepted', serverStatus: 'Failure', registeredAt: null }));

    await register();
    expect(getPushRegistrationStatus()).toEqual(expect.objectContaining({ blocked: null, serverStatus: null, tokenSuffix: 'device-token'.slice(-6) }));
  });

  it('gives the queue back when the device token never arrives, and registers on the next check', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });

    try {
      notifications.getDevicePushTokenAsync.mockImplementationOnce(() => new Promise(() => undefined));
      const waiting = register();
      await flushAll();
      expect(notifications.getDevicePushTokenAsync).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(PUSH_TOKEN_TIMEOUT_MS);
      await expect(waiting).resolves.toBeNull();
      expect(getPushRegistrationStatus().blocked).toBe('tokenTimeout');

      await expect(register(false)).resolves.toBe('device-token');
      expect(registrations()).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('forgets the status at sign-out', async () => {
    await register();
    await pushNotificationService.unregisterAtSignOut('access-token');
    await pushNotificationService.clearLocalState();

    expect(getPushRegistrationStatus()).toEqual({ permission: null, registeredAt: null, tokenSuffix: null, blocked: null, serverStatus: null, checkedAt: null });
    expect(coreMock.setSentryContext).toHaveBeenLastCalledWith('push', null);
  });
});

describe('signed-out notice', () => {
  const content = { title: 'Signed out of Resgrid Responder', body: 'Sign in again.' };

  it('shows the notice at once with the notification sound on iOS', async () => {
    await pushNotificationService.showSignedOutNotice(content);

    expect(notifications.scheduleNotificationAsync).toHaveBeenCalledWith({ identifier: SIGNED_OUT_NOTICE_ID, content: { ...content, sound: 'modernnotification.wav' }, trigger: null });
  });

  it("shows it on Android's general notification channel", async () => {
    rn.Platform.OS = 'android';
    await pushNotificationService.showSignedOutNotice(content);

    expect(notifications.scheduleNotificationAsync).toHaveBeenCalledWith({ identifier: SIGNED_OUT_NOTICE_ID, content, trigger: { channelId: 'notif' } });
  });

  it('never throws when the notice cannot be shown', async () => {
    notifications.scheduleNotificationAsync.mockRejectedValueOnce(new Error('not allowed'));

    await expect(pushNotificationService.showSignedOutNotice(content)).resolves.toBeUndefined();
  });
});

describe('usePushNotifications', () => {
  let renderer: ReactTestRenderer | null = null;

  function Harness(props: PushRegistrationTrigger): null {
    usePushNotifications(props);

    return null;
  }

  const render = async (props: PushRegistrationTrigger) => {
    await act(async () => {
      if (renderer) renderer.update(createElement(Harness, props));
      else renderer = create(createElement(Harness, props));
    });
    await flushAll();
  };

  beforeEach(() => {
    selectVariant('responder');
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = null;
  });

  it('does nothing while signed out', async () => {
    await render({ signedIn: false, userId: 'user-1', departmentCode: 'DEPT' });
    expect(registrations()).toEqual([]);
  });

  it("waits for the session's department code, then registers (prompting)", async () => {
    await render({ signedIn: true, userId: 'user-1', departmentCode: null });
    expect(registrations()).toEqual([]);
    await render({ signedIn: true, userId: 'user-1', departmentCode: 'DEPT' });
    expect(registrations()).toHaveLength(1);
    expect(notifee().requestPermission).toHaveBeenCalled();
  });

  it('checks again without prompting when the app returns to the foreground', async () => {
    await render({ signedIn: true, userId: 'user-1', departmentCode: 'DEPT' });
    notifee().requestPermission.mockClear();
    mockNotificationState.token = 'rotated';
    await act(async () => mockSetAppActive(false));
    await act(async () => mockSetAppActive(true));
    await flushAll();
    expect(registrations()).toHaveLength(2);
    expect(notifee().requestPermission).not.toHaveBeenCalled();
    expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  // A unit's mounted tablet or a wall stays in the foreground for days, so no foreground return ever checks it.
  describe('while the app stays open', () => {
    beforeEach(() => {
      jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setImmediate', 'nextTick'] });
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    const advance = async (ms: number) => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
      await flushAll(20);
    };

    it('checks every interval and sends the registration again once it is due', async () => {
      await render({ signedIn: true, userId: 'user-1', departmentCode: 'DEPT' });
      expect(registrations()).toHaveLength(1);
      notifee().requestPermission.mockClear();

      await advance(PUSH_REGISTRATION_CHECK_INTERVAL_MS);
      expect(registrations()).toHaveLength(1);

      await advance(PUSH_REGISTRATION_REFRESH_MS - PUSH_REGISTRATION_CHECK_INTERVAL_MS);
      expect(registrations()).toHaveLength(2);
      expect(notifee().requestPermission).not.toHaveBeenCalled();
    });

    it('picks up a registration that failed, at the next check', async () => {
      ctx.api.respond.mockRejectedValueOnce(new Error('Network Error'));
      await render({ signedIn: true, userId: 'user-1', departmentCode: 'DEPT' });
      expect(registrations()).toHaveLength(1);

      await advance(PUSH_REGISTRATION_CHECK_INTERVAL_MS);
      expect(registrations()).toHaveLength(2);
    });

    it('stops checking in the background and while signed out', async () => {
      await render({ signedIn: true, userId: 'user-1', departmentCode: 'DEPT' });
      await act(async () => mockSetAppActive(false));
      await advance(PUSH_REGISTRATION_REFRESH_MS * 2);
      expect(registrations()).toHaveLength(1);

      await render({ signedIn: false, userId: 'user-1', departmentCode: 'DEPT' });
      await act(async () => mockSetAppActive(true));
      await advance(PUSH_REGISTRATION_REFRESH_MS * 2);
      expect(registrations()).toHaveLength(1);
    });
  });

  it('registers again when the department changes for the same user', async () => {
    await render({ signedIn: true, userId: 'user-1', departmentCode: 'DEPT' });

    if (ctx.state.session) ctx.state.session = { ...ctx.state.session, departmentCode: 'OTHER' };
    await render({ signedIn: true, userId: 'user-1', departmentCode: 'OTHER' });
    expect(registrations().map((request) => request.data?.Prefix)).toEqual(['DEPT', 'OTHER']);
  });
});

function notifee(): { requestPermission: jest.Mock } {
  return jest.requireMock('@notifee/react-native').default as { requestPermission: jest.Mock };
}
