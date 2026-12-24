import { act, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import { loadManifest } from '../../__tests__/helpers/variants';
import { CANONICAL_ROUTES, isRouteAvailableFor, ROUTE_KEYS } from '../canonical';
import { defineRoutes, matchRoutePattern } from '../define-routes';
import { buildRoutePath, createHrefBuilders, getHrefBuilders, setRouteContract, useHref } from '../href';
import { resolveNotificationRoute } from '../notification-routes';

describe('canonical routes', () => {
  it('uses the canonical paths (no legacy weather-alert or [...messing] paths)', () => {
    const patterns = ROUTE_KEYS.map((key) => CANONICAL_ROUTES[key].pattern);
    expect(patterns).toEqual(
      expect.arrayContaining(['/call/[id]', '/call/[id]/edit', '/call/new', '/weather-alerts/[id]', '/poi/[id]', '/chat/[channelId]', '/records', '/settings/account-security', '/maps', '/[...missing]'])
    );
    expect(patterns.some((pattern) => pattern.includes('weather-alert/') || pattern.includes('weather-alert-detail') || pattern.includes('messing'))).toBe(false);
  });
});

describe('defineRoutes / matchRoutePattern', () => {
  const contract = defineRoutes(['home', 'callDetail', 'callNew', 'callEdit', 'missing']);

  it('resolves concrete paths and patterns, preferring static segments', () => {
    expect(contract.resolve('/')).toBe('home');
    expect(contract.resolve('/call/12')).toBe('callDetail');
    expect(contract.resolve('/call/[id]')).toBe('callDetail');
    expect(contract.resolve('/call/new')).toBe('callNew');
    expect(contract.resolve('/call/12/edit')).toBe('callEdit');
    expect(contract.resolve('/call/12?tab=notes')).toBe('callDetail');
  });

  it('falls through to the catch-all only for unknown paths', () => {
    expect(contract.resolve('/no/such/page')).toBe('missing');
    expect(defineRoutes(['home']).resolve('/calls')).toBeNull();
  });

  it('matches patterns segment by segment', () => {
    expect(matchRoutePattern('/chat/[channelId]', '/chat/g:42')).toBe(true);
    expect(matchRoutePattern('/chat/[channelId]', '/chat')).toBe(false);
    expect(matchRoutePattern('/[...missing]', '/')).toBe(false);
  });

  it('rejects non-canonical keys', () => {
    expect(() => defineRoutes(['home', 'weather-alert' as never])).toThrow(/not a canonical route/);
  });
});

describe('href builders', () => {
  const href = createHrefBuilders(defineRoutes(['home', 'callDetail', 'chatChannel', 'approveSignIn']));

  it('builds declared routes with encoded positional params', () => {
    expect(href.home()).toBe('/');
    expect(href.callDetail(1234)).toBe('/call/1234');
    expect(href.chatChannel('g:a/b')).toBe('/chat/g%3Aa%2Fb');
  });

  it('returns null for routes the variant lacks (callers hide the link)', () => {
    expect(href.callEdit(1)).toBeNull();
    expect(href.weatherAlertDetail('w1')).toBeNull();
    expect(href.settingsStorage()).toBeNull();
    expect(href.has('callEdit')).toBe(false);
  });

  it('returns null when a parameter is missing', () => {
    expect(href.callDetail('')).toBeNull();
    expect(href.build('callDetail', {})).toBeNull();
  });

  it('builds with named params and a query string', () => {
    expect(href.build('approveSignIn', {}, { requestId: 'r 1', empty: undefined })).toBe('/approve-sign-in?requestId=r%201');
    expect(buildRoutePath('callEdit', { id: 7 })).toBe('/call/7/edit');
  });
});

describe('useHref', () => {
  function Probe() {
    const href = useHref();
    const link = href.callDetail(5);
    return <Text testID="link">{link === null ? 'hidden' : String(link)}</Text>;
  }

  afterEach(async () => {
    await act(() => setRouteContract(defineRoutes(['home'])));
  });

  it('returns null for missing routes and follows the active contract', async () => {
    await act(() => setRouteContract(defineRoutes(['home'])));
    await render(<Probe />);
    expect(screen.getByTestId('link')).toHaveTextContent('hidden');

    await act(() => setRouteContract(defineRoutes(['home', 'callDetail'])));
    expect(screen.getByTestId('link')).toHaveTextContent('/call/5');
  });
});

describe('resolveNotificationRoute (deep links)', () => {
  it('maps push targets to declared routes', () => {
    const href = createHrefBuilders(
      defineRoutes([
        'home',
        'callDetail',
        'chatChannel',
        'chatbot',
        'weatherAlertDetail',
        'messageDetail',
        'workOrderDetail',
        'approveSignIn',
        'unitConsole',
        'recurringCallAlerts',
        'dispatcherDesk',
        'dispatcherDeskIntakeReview',
        'timeOffDetail',
        'shiftVacancies',
        'shiftRecall',
        'shiftDay',
        'shiftBidTurn',
      ])
    );

    expect(resolveNotificationRoute({ kind: 'call', id: '42' }, href)).toBe('/call/42');
    expect(resolveNotificationRoute({ kind: 'call', id: '42', closed: true }, href)).toBe('/call/42');
    expect(resolveNotificationRoute({ kind: 'chat', id: 'abc', chatType: 'direct' }, href)).toBe('/chat/abc');
    expect(resolveNotificationRoute({ kind: 'chatbot', id: 'bot' }, href)).toBe('/chatbot');
    expect(resolveNotificationRoute({ kind: 'weatherAlert', id: 'w9' }, href)).toBe('/weather-alerts/w9');
    expect(resolveNotificationRoute({ kind: 'message', id: '7' }, href)).toBe('/messages/7');
    expect(resolveNotificationRoute({ kind: 'workOrder', id: '3' }, href)).toBe('/work-orders/3');
    expect(resolveNotificationRoute({ kind: 'signInApproval', id: 'req' }, href)).toBe('/approve-sign-in?id=req');
    // The unit's own status timer (a local notification) opens the status console.
    expect(resolveNotificationRoute({ kind: 'unitStatusTimer', id: '12' }, href)).toBe('/console');
    // A recurring call alert (Dispatch) opens the alerts list with that alert picked out.
    expect(resolveNotificationRoute({ kind: 'recurringCallAlert', id: 'a-1' }, href)).toBe('/recurring-call-alerts?alertId=a-1');
    // Dispatcher desk work and break pushes (Dispatch) open the desk with the item / the breaks.
    expect(resolveNotificationRoute({ kind: 'deskItem', id: 'i-1' }, href)).toBe('/desk?itemId=i-1');
    expect(resolveNotificationRoute({ kind: 'deskBreak', id: 'b-1' }, href)).toBe('/desk?breakId=b-1');
    expect(resolveNotificationRoute({ kind: 'deskIntakeReview', id: 'r-1' }, href)).toBe('/desk/intake-review/r-1');
    // A time off request (waiting, escalated, decided or cancelled) opens its detail.
    expect(resolveNotificationRoute({ kind: 'timeOff', id: '55' }, href)).toBe('/shifts/time-off/55');
    // A shift vacancy offer and a recall (Shifts SM5) open My offers / My recalls with the answer token.
    expect(resolveNotificationRoute({ kind: 'vacancyOffer', id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90' }, href)).toBe('/shifts/vacancies?token=a1b2c3d4e5f60718293a4b5c6d7e8f90');
    expect(resolveNotificationRoute({ kind: 'recall', id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90' }, href)).toBe('/shifts/recall?token=a1b2c3d4e5f60718293a4b5c6d7e8f90');
    // A shift notice (Shifts SM1, SH:) opens its shift day.
    expect(resolveNotificationRoute({ kind: 'shiftDay', id: '123' }, href)).toBe('/shifts/day/123');
    // A bid round push (Workforce Pro SM8, BT:) opens that round's turn screen.
    expect(resolveNotificationRoute({ kind: 'bidTurn', id: '6f1c2a9e-0d4b-4e3a-9b7c-2f5d8e1a4c30' }, href)).toBe('/shift-bids/6f1c2a9e-0d4b-4e3a-9b7c-2f5d8e1a4c30');
  });

  it('returns null (push modal fallback) when the variant has no screen for the target', () => {
    setRouteContract(defineRoutes(['home']));
    expect(resolveNotificationRoute({ kind: 'call', id: '42' })).toBeNull();
    expect(resolveNotificationRoute({ kind: 'notification', id: '1' }, getHrefBuilders())).toBeNull();
    expect(resolveNotificationRoute({ kind: 'communicationTest', id: 't' }, getHrefBuilders())).toBeNull();
    expect(resolveNotificationRoute({ kind: 'unitStatusTimer', id: '12' }, getHrefBuilders())).toBeNull();
    expect(resolveNotificationRoute({ kind: 'recurringCallAlert', id: 'a-1' }, getHrefBuilders())).toBeNull();
    expect(resolveNotificationRoute({ kind: 'deskItem', id: 'i-1' }, getHrefBuilders())).toBeNull();
    expect(resolveNotificationRoute({ kind: 'deskIntakeReview', id: 'r-1' }, getHrefBuilders())).toBeNull();
    expect(resolveNotificationRoute({ kind: 'timeOff', id: '55' }, getHrefBuilders())).toBeNull();
    expect(resolveNotificationRoute({ kind: 'vacancyOffer', id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90' }, getHrefBuilders())).toBeNull();
    expect(resolveNotificationRoute({ kind: 'recall', id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90' }, getHrefBuilders())).toBeNull();
    expect(resolveNotificationRoute({ kind: 'shiftDay', id: '123' }, getHrefBuilders())).toBeNull();
    expect(resolveNotificationRoute({ kind: 'bidTurn', id: '6f1c2a9e-0d4b-4e3a-9b7c-2f5d8e1a4c30' }, getHrefBuilders())).toBeNull();
    // Announcements have no screen of their own: they come up full screen wherever the member lands.
    expect(resolveNotificationRoute({ kind: 'announcement', id: '41' }, getHrefBuilders())).toBeNull();
  });
});

describe('canonical route gates', () => {
  const manifest = (id: Parameters<typeof loadManifest>[0]) => loadManifest(id);

  it('gates module, capability and field-records routes per variant (never by the variant id itself)', () => {
    expect(isRouteAvailableFor('memberHomeCalls', manifest('responder'))).toBe(true);
    expect(isRouteAvailableFor('memberHomeCalls', manifest('unit'))).toBe(false);
    expect(isRouteAvailableFor('commandBoard', manifest('ic'))).toBe(true);
    expect(isRouteAvailableFor('commandBoard', manifest('dispatch'))).toBe(false);
    expect(isRouteAvailableFor('callCommand', manifest('dispatch'))).toBe(true);
    expect(isRouteAvailableFor('callCommand', manifest('ic'))).toBe(false);
    expect(isRouteAvailableFor('records', manifest('dispatch'))).toBe(true);
    expect(isRouteAvailableFor('records', manifest('bigboard'))).toBe(false);
    expect(isRouteAvailableFor('checklists', manifest('unit'))).toBe(true);
    expect(isRouteAvailableFor('checklists', manifest('dispatch'))).toBe(false);
    expect(isRouteAvailableFor('settingsOfflineMaps', manifest('ic'))).toBe(true);
    expect(isRouteAvailableFor('settingsOfflineMaps', manifest('bigboard'))).toBe(false);
    expect(isRouteAvailableFor('callNew', manifest('bigboard'))).toBe(false);
    expect(isRouteAvailableFor('recurringCallAlerts', manifest('dispatch'))).toBe(true);
    expect(isRouteAvailableFor('recurringCalls', manifest('ic'))).toBe(false);
    expect(isRouteAvailableFor('dispatcherDesk', manifest('dispatch'))).toBe(true);
    expect(isRouteAvailableFor('dispatcherDeskItem', manifest('responder'))).toBe(false);
    expect(isRouteAvailableFor('home', manifest('bigboard'))).toBe(true);
  });

  it('resolves static segments before ids in the new trees', () => {
    const contract = defineRoutes(['records', 'recordDetail', 'recordDeployments', 'recordDeployment', 'certifications', 'certificationDetail', 'certificationEdit', 'callDetail', 'callCommand', 'callEdit']);
    expect(contract.resolve('/records/deployments')).toBe('recordDeployments');
    expect(contract.resolve('/records/deployments/9')).toBe('recordDeployment');
    expect(contract.resolve('/records/9')).toBe('recordDetail');
    expect(contract.resolve('/certifications/edit')).toBe('certificationEdit');
    expect(contract.resolve('/call/5/command')).toBe('callCommand');
  });
});
