import { securityStore, useAuthStore } from '@resgrid/auth';
import { DepartmentRightsResultData } from '@resgrid/models';

import { resetShellRuntimeForTests } from '../runtime-holder';
import { getNotificationsSession, getSessionScope, getSessionUserId, isSessionSignedIn, setActiveUnitProvider } from '../session';

const rights = (DepartmentId: number): DepartmentRightsResultData => Object.assign(new DepartmentRightsResultData(), { DepartmentId, DepartmentCode: 'ABCD' });

describe('session getters (offline scope)', () => {
  beforeEach(() => {
    resetShellRuntimeForTests();
    setActiveUnitProvider(() => '12');
    securityStore.setState({ rights: rights(7) });
  });

  afterEach(() => {
    setActiveUnitProvider(null);
    securityStore.setState({ rights: null });
    useAuthStore.setState({ status: 'signedOut', accessToken: null, refreshToken: null, userId: null });
  });

  it('scopes a signed-in session by server, department, user and unit', () => {
    useAuthStore.setState({ status: 'signedIn', accessToken: 'access', refreshToken: 'refresh', userId: 'user-1' });
    expect(isSessionSignedIn()).toBe(true);
    expect(getSessionScope()).toEqual({ server: expect.any(String), departmentId: 7, userId: 'user-1', unitId: 12 });
  });

  // A restore that could not reach the token endpoint opens the app on its refresh token; without a scope the outbox
  // refused every write made offline and the stores could not read their offline records.
  it('keeps the scope for a session restored offline on its refresh token alone', () => {
    useAuthStore.setState({ status: 'signedIn', accessToken: null, refreshToken: 'refresh', userId: 'user-1' });
    expect(isSessionSignedIn()).toBe(true);
    expect(getSessionUserId()).toBe('user-1');
    expect(getSessionScope()).toEqual({ server: expect.any(String), departmentId: 7, userId: 'user-1', unitId: 12 });
  });

  it('has no scope while signed out, while a restore still waits, or without a department', () => {
    useAuthStore.setState({ status: 'signedOut', accessToken: null, refreshToken: null, userId: 'user-1' });
    expect(getSessionScope()).toBeNull();

    useAuthStore.setState({ status: 'loading', accessToken: null, refreshToken: 'refresh', userId: 'user-1' });
    expect(isSessionSignedIn()).toBe(false);
    expect(getSessionScope()).toBeNull();

    useAuthStore.setState({ status: 'signedIn', accessToken: 'access', refreshToken: 'refresh', userId: 'user-1' });
    securityStore.setState({ rights: null });
    expect(getSessionScope()).toBeNull();
  });
});

describe('notifications session (Novu inbox hashes)', () => {
  beforeEach(() => {
    useAuthStore.setState({ status: 'signedIn', accessToken: 'access', refreshToken: 'refresh', userId: 'user-1' });
  });

  afterEach(() => {
    securityStore.setState({ rights: null });
    useAuthStore.setState({ status: 'signedOut', accessToken: null, refreshToken: null, userId: null });
  });

  // The Dispatch inbox opens its own subscriber only once the server sends NovuDispatchSubscriberHash (null without a
  // Novu secret); a server that leaves it out keeps the Dispatch inbox on the user subscriber, so absent must stay absent.
  it('passes the Dispatch hash through, null included, and leaves it out when the server sent none', () => {
    securityStore.setState({ rights: Object.assign(rights(7), { NovuSubscriberHash: 'u', NovuICSubscriberHash: 'ic', NovuDispatchSubscriberHash: 'd' }) });
    expect(getNotificationsSession()).toEqual({
      userId: 'user-1',
      departmentId: 7,
      departmentCode: 'ABCD',
      rights: { NovuSubscriberHash: 'u', NovuICSubscriberHash: 'ic', NovuDispatchSubscriberHash: 'd' },
    });

    securityStore.setState({ rights: Object.assign(rights(7), { NovuDispatchSubscriberHash: null }) });
    expect(getNotificationsSession()?.rights).toEqual({ NovuSubscriberHash: null, NovuICSubscriberHash: null, NovuDispatchSubscriberHash: null });

    securityStore.setState({ rights: rights(7) });
    expect(getNotificationsSession()?.rights).toEqual({ NovuSubscriberHash: null, NovuICSubscriberHash: null });
    expect(getNotificationsSession()?.rights).not.toHaveProperty('NovuDispatchSubscriberHash');
  });
});
