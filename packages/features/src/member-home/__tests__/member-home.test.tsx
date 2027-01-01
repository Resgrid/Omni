/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories run before imports, so they require their stand-ins. */
import '../../status/__tests__/test-setup';

import { useAuthStore } from '@resgrid/auth';
import { setDataSessionScopeProvider, useBadgeCountsStore, useCallsStore, useCheckInTimersStore, usePersonnelStatusStore, usePersonnelStore, useUnitRolesStore, useWeatherAlertsStore } from '@resgrid/data';
import { ActionBaseTypes, StaffingBaseTypes, StatusProvider } from '@resgrid/features/status';
import {
  type CallResultData,
  type CheckInTimerStatusResultData,
  DispatchedEventResultData,
  GetCurrentStatusResultData,
  type PersonnelInfoResultData,
  type StatusesResultData,
  type WeatherAlertResultData,
} from '@resgrid/models';
import { emitRealtimeEvent } from '@resgrid/realtime';
import { AppBarTitleSlotContext, contrastRatio, TEXT_CONTRAST, useBottomSafeAreaInset } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router, usePathname } from 'expo-router';
import React from 'react';
import { StyleSheet, Text, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { activateTestVariant } from '../../settings/__tests__/variant';
import { HomeStatusButtons } from '../components/home-status-buttons';
import { MEMBER_HOME_TABS, MemberHomeTabsLayout } from '../components/member-home-tabs-layout';
import { registerMemberHomeHookPoints } from '../hook-points';
import { homeStatusOptions, isSystemManagedBuiltInStatus } from '../lib/home-statuses';
import { memberHomeNav } from '../nav';
import { memberHomeRoutes } from '../routes';
import MemberHomeScreen from '../screens/member-home';

jest.mock('@resgrid/location', () => ({
  acquireLocationFix: jest.fn(async () => ({ outcome: 'ok', location: null })),
  getLocationFixErrorMessage: (outcome: string) => `location.${outcome}`,
}));

const q = { includeHiddenElements: true } as const;

const option = (Id: number, Text: string, extra: Partial<StatusesResultData> = {}): StatusesResultData => ({
  Id,
  Type: 0,
  StateId: 0,
  Text,
  BColor: '#16a34a',
  Color: '#ffffff',
  Gps: false,
  Note: 0,
  Detail: 0,
  ...extra,
});

const call = (CallId: string, extra: Partial<CallResultData> = {}): CallResultData =>
  ({ CallId, Name: `Call ${CallId}`, Number: CallId, Address: '1 Main St', State: 0, CheckInTimersEnabled: false, ...extra }) as CallResultData;

const fetchers = {
  fetchPersonnel: jest.fn(async () => undefined),
  fetchPerson: jest.fn(async () => undefined),
  fetchStatusOptions: jest.fn(async () => undefined),
  fetchGroups: jest.fn(async () => undefined),
  fetchCurrentStatus: jest.fn(async () => undefined),
  fetchCurrentStaffing: jest.fn(async () => undefined),
  fetchCalls: jest.fn(async () => undefined),
  fetchCallDispatches: jest.fn(async () => undefined),
  fetchActiveAlerts: jest.fn(async () => undefined),
  fetchRoles: jest.fn(async () => undefined),
  fetchGlobalOverdueCount: jest.fn(async () => undefined),
  fetchTimerStatuses: jest.fn(async () => undefined),
  fetchCheckInHistory: jest.fn(async () => undefined),
};

beforeEach(() => {
  Object.values(fetchers).forEach((fn) => fn.mockClear());
  (router.push as jest.Mock).mockClear();
  activateTestVariant('responder');
  useAuthStore.setState({ userId: 'me' });
  setDataSessionScopeProvider(() => ({ server: 'https://api.example.org', departmentId: 1, userId: 'me' }));
  usePersonnelStore.setState({
    statusOptions: [option(1, 'Not Responding', { BaseType: ActionBaseTypes.NotResponding }), option(2, 'Responding', { BaseType: ActionBaseTypes.Responding }), option(5, 'Responding to Station')],
    staffingOptions: [option(0, 'Available', { BaseType: StaffingBaseTypes.Available }), option(5, 'Off Duty', { BaseType: StaffingBaseTypes.OffDuty })],
    groups: [],
    personnel: [{ UserId: 'me', FirstName: 'Pat', LastName: 'Lee', StatusId: '1', Status: 'Not Responding', StaffingId: '0', Staffing: 'Available', Roles: [] } as unknown as PersonnelInfoResultData],
    loading: {},
    fetchPersonnel: fetchers.fetchPersonnel,
    fetchPerson: fetchers.fetchPerson,
    fetchStatusOptions: fetchers.fetchStatusOptions,
    fetchGroups: fetchers.fetchGroups,
  });
  usePersonnelStatusStore.setState({ currentStatus: null, currentStaffing: null, queuedWrites: {}, loading: {}, fetchCurrentStatus: fetchers.fetchCurrentStatus, fetchCurrentStaffing: fetchers.fetchCurrentStaffing });
  useCallsStore.setState({ calls: [], callExtrasById: {}, callDispatches: {}, fetchCalls: fetchers.fetchCalls, fetchCallDispatches: fetchers.fetchCallDispatches });
  useWeatherAlertsStore.setState({ alerts: [], fetchActiveAlerts: fetchers.fetchActiveAlerts });
  useUnitRolesStore.setState({ roles: [], fetchRoles: fetchers.fetchRoles });
  useBadgeCountsStore.setState({ counts: {}, wanted: [], unsupported: false, errors: {} });
  useCheckInTimersStore.setState({
    statusesByCall: {},
    globalOverdueCount: 0,
    fetchGlobalOverdueCount: fetchers.fetchGlobalOverdueCount,
    fetchTimerStatuses: fetchers.fetchTimerStatuses,
    fetchCheckInHistory: fetchers.fetchCheckInHistory,
  });
});

afterAll(() => setDataSessionScopeProvider(null));

describe('home statuses', () => {
  it('hides only the built-in system-managed statuses 4–7', () => {
    expect(isSystemManagedBuiltInStatus(option(5, 'Responding to Station'))).toBe(true);
    expect(isSystemManagedBuiltInStatus(option(5, 'Custom five', { StateId: 12 }))).toBe(false);
    expect(homeStatusOptions([option(1, 'A'), option(4, 'B'), option(8, 'C')]).map((status) => status.Id)).toEqual([1, 8]);
  });
});

describe('MemberHomeScreen', () => {
  it('shows no destination once the member set a status without one, though the roster row still has the old one', async () => {
    const [me] = usePersonnelStore.getState().personnel;
    usePersonnelStore.setState({ personnel: [{ ...me, StatusDestinationName: 'QA-0001: Structure Fire' }] });
    usePersonnelStatusStore.setState({ currentStatus: Object.assign(new GetCurrentStatusResultData(), { StatusType: 1 }) });
    const view = await render(<MemberHomeScreen />);
    expect(screen.queryByText(/Structure Fire/)).toBeNull();
    await view.unmount();

    usePersonnelStatusStore.setState({ currentStatus: null });
    await render(<MemberHomeScreen />);
    expect(screen.getByText(/Structure Fire/)).toBeTruthy();
  });

  it('loads the working set and shows the member status, staffing and status buttons', async () => {
    await render(<MemberHomeScreen />);
    await waitFor(() => expect(fetchers.fetchPersonnel).toHaveBeenCalledWith({ bypassCache: false }));
    expect(fetchers.fetchCurrentStatus).toHaveBeenCalled();
    expect(fetchers.fetchCurrentStaffing).toHaveBeenCalled();
    expect(fetchers.fetchCalls).toHaveBeenCalled();
    expect(fetchers.fetchActiveAlerts).toHaveBeenCalled();
    // Unit seats only matter to the local "calls I'm on" count; the server counts the cards.
    expect(fetchers.fetchRoles).not.toHaveBeenCalled();
    // Options are loaded already, so they are not refetched on mount.
    expect(fetchers.fetchStatusOptions).not.toHaveBeenCalled();

    expect(screen.getByTestId('user-status-card-text')).toHaveTextContent('Not Responding');
    expect(screen.getByTestId('user-staffing-card-text')).toHaveTextContent('Available');
    expect(screen.getByTestId('status-button-2')).toBeTruthy();
    expect(screen.queryByTestId('status-button-5')).toBeNull();
    expect(screen.getByTestId('status-current-ring-1')).toBeTruthy();
    expect(screen.getByTestId('shared-tab-staffing')).toBeTruthy();
    expect(screen.queryByTestId('shared-tab-call')).toBeNull();
    // The checklists card stays hidden without the Checklists.System flag (unknown flags are disabled).
    expect(screen.queryByTestId('home-due-checks')).toBeNull();
  });

  it("reads only the member's own rows again when anyone's status or staffing changes, never the whole roster", async () => {
    await render(<MemberHomeScreen />);
    await waitFor(() => expect(fetchers.fetchPersonnel).toHaveBeenCalled());
    fetchers.fetchPersonnel.mockClear();
    fetchers.fetchCurrentStatus.mockClear();

    await act(async () => emitRealtimeEvent('personnelStatusUpdated', '4211'));
    expect(fetchers.fetchCurrentStatus).toHaveBeenCalledWith({ bypassCache: true });
    expect(fetchers.fetchPerson).toHaveBeenCalledWith(useAuthStore.getState().userId);
    expect(fetchers.fetchPersonnel).not.toHaveBeenCalled();
  });

  it('opens the status sheet past the list on the pressed status', async () => {
    await render(<MemberHomeScreen />);
    await fireEvent.press(screen.getByTestId('status-button-2'));
    expect(screen.queryByTestId('status-option-2', q)).toBeNull();
    expect(screen.getByTestId('personnel-status-sheet-summary', q)).toHaveTextContent('status.selected_status: Responding', { exact: false });
    expect(screen.getByTestId('personnel-status-sheet-submit', q)).toBeTruthy();
  });

  it('opens the status sheet on the list from the status card', async () => {
    await render(<MemberHomeScreen />);
    await fireEvent.press(screen.getByTestId('user-status-card-press'));
    expect(screen.getByTestId('status-option-2', q)).toBeTruthy();
  });

  it('opens the sheet on the staffing tab from the staffing card', async () => {
    await render(<MemberHomeScreen />);
    await fireEvent.press(screen.getByTestId('user-staffing-card-press'));
    expect(screen.getByTestId('personnel-status-sheet-tab-staffing', q)).toHaveProp('accessibilityState', expect.objectContaining({ selected: true }));
  });

  it('uses hold buttons when the department holds to set status', async () => {
    await render(
      <StatusProvider holdToConfirm>
        <MemberHomeScreen />
      </StatusProvider>
    );
    expect(screen.getByTestId('status-hold-button-2')).toBeTruthy();
    expect(screen.queryByTestId('status-button-2')).toBeNull();
  });

  it('hides staffing without the staffing capability', async () => {
    activateTestVariant('responder', { status: { staffing: false } });
    await render(<MemberHomeScreen />);
    expect(screen.queryByTestId('shared-tab-staffing')).toBeNull();
    expect(screen.queryByTestId('user-staffing-card')).toBeNull();
  });

  it('adds the Call tab for the active call with an overdue badge and opens the call', async () => {
    useCallsStore.setState({ calls: [call('100', { CheckInTimersEnabled: true })] });
    useCheckInTimersStore.setState({ statusesByCall: { '100': [{ Status: 'Overdue', TargetType: 0, TargetEntityId: 'me' } as unknown as CheckInTimerStatusResultData] } });
    const onClear = jest.fn();
    await render(
      <StatusProvider activeCallId="100">
        <MemberHomeScreen onClearActiveCall={onClear} />
      </StatusProvider>
    );
    expect(screen.getByTestId('shared-tab-call-badge')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('shared-tab-call'));
    expect(screen.getByText('Call 100 (#100)')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('active-call-tab-view-details'));
    expect(router.push).toHaveBeenCalledWith('/call/100');
    await fireEvent.press(screen.getByTestId('active-call-tab-clear'));
    expect(onClear).toHaveBeenCalled();
  });

  // One counts request (shared with the menu badges) instead of a dispatch and a timer read per open call.
  it('shows the server counts on the cards without reading every open call', async () => {
    useCallsStore.setState({ calls: [call('100'), call('101')] });
    useBadgeCountsStore.setState({ counts: { calls: 7, callsImOn: 3, weather: 2, checkIns: 1 } });
    await render(<MemberHomeScreen />);

    expect(screen.getByTestId('summary-active-calls-value')).toHaveTextContent('7');
    expect(screen.getByTestId('summary-calls-im-on-value')).toHaveTextContent('3');
    expect(screen.getByTestId('summary-weather-alerts-value')).toHaveTextContent('2');
    expect(screen.getByTestId('summary-checkins-value')).toHaveTextContent('1');
    expect(useBadgeCountsStore.getState().wanted).toEqual(expect.arrayContaining(['calls', 'callsImOn', 'weather', 'checkIns']));
    expect(fetchers.fetchCallDispatches).not.toHaveBeenCalled();
    expect(fetchers.fetchGlobalOverdueCount).not.toHaveBeenCalled();
  });

  it('counts open calls, calls the member is on and severe alerts locally on a server without counts, and links them', async () => {
    useBadgeCountsStore.setState({ unsupported: true });
    useCallsStore.setState({
      calls: [call('100'), call('101'), call('102', { State: 1 })],
      callDispatches: { '100': [{ Id: 'me', Type: 'Personnel', Name: 'Pat Lee' }] } as never,
    });
    useWeatherAlertsStore.setState({ alerts: [{ WeatherAlertId: 'w1', Severity: 0, Status: 0, Event: 'Tornado Warning' } as unknown as WeatherAlertResultData] });
    await render(<MemberHomeScreen />);

    expect(screen.getByTestId('summary-active-calls-value')).toHaveTextContent('2');
    expect(screen.getByTestId('summary-calls-im-on-value')).toHaveTextContent('1');
    expect(screen.getByTestId('summary-weather-alerts-value')).toHaveTextContent('1');
    expect(screen.getByTestId('weather-alert-banner')).toBeTruthy();
    await waitFor(() => expect(fetchers.fetchGlobalOverdueCount).toHaveBeenCalled());
    expect(fetchers.fetchCallDispatches).toHaveBeenCalledWith(['100', '101']);

    await fireEvent.press(screen.getByTestId('summary-active-calls-press'));
    expect(router.push).toHaveBeenLastCalledWith('/home/calls');
    await fireEvent.press(screen.getByTestId('summary-calls-im-on-press'));
    expect(router.push).toHaveBeenLastCalledWith('/home/calls?filter=mine');
    await fireEvent.press(screen.getByTestId('summary-weather-alerts-press'));
    expect(router.push).toHaveBeenLastCalledWith('/weather-alerts');
  });

  // An older Core answers the first counts request (sent after the first load) with not_found.
  it('reads the unit seats and the open calls once the server turns out to have no counts', async () => {
    useCallsStore.setState({ calls: [call('100')] });
    await render(<MemberHomeScreen />);
    expect(fetchers.fetchRoles).not.toHaveBeenCalled();
    expect(fetchers.fetchCallDispatches).not.toHaveBeenCalled();

    await act(() => useBadgeCountsStore.setState({ unsupported: true }));

    await waitFor(() => expect(fetchers.fetchRoles).toHaveBeenCalledWith({ bypassCache: false }));
    expect(fetchers.fetchCallDispatches).toHaveBeenCalledWith(['100']);
    expect(fetchers.fetchGlobalOverdueCount).toHaveBeenCalled();
  });

  // A failing counts request must not leave "calls I'm on" and the missed check-ins at zero before they ever came in.
  it('counts locally while the per-call counts have never come in and the counts request fails', async () => {
    useCallsStore.setState({ calls: [call('100'), call('101')], callDispatches: { '100': [Object.assign(new DispatchedEventResultData(), { Id: 'me', Type: 'Personnel', Name: 'Pat Lee' })] } });
    useBadgeCountsStore.setState({ counts: { calls: 2 }, errors: { counts: { code: 'server', status: 500, messageKey: 'errors.data.server' } } });
    await render(<MemberHomeScreen />);

    await waitFor(() => expect(fetchers.fetchCallDispatches).toHaveBeenCalledWith(['100', '101']));
    expect(fetchers.fetchGlobalOverdueCount).toHaveBeenCalled();
    expect(fetchers.fetchRoles).toHaveBeenCalledWith({ bypassCache: false });
    expect(screen.getByTestId('summary-calls-im-on-value')).toHaveTextContent('1');
  });

  it('keeps the counts that came in through a failing refresh, without reading every open call', async () => {
    useCallsStore.setState({ calls: [call('100')] });
    useBadgeCountsStore.setState({ counts: { calls: 1, callsImOn: 4, checkIns: 0 }, errors: { counts: { code: 'server', status: 500, messageKey: 'errors.data.server' } } });
    await render(<MemberHomeScreen />);

    expect(screen.getByTestId('summary-calls-im-on-value')).toHaveTextContent('4');
    expect(fetchers.fetchCallDispatches).not.toHaveBeenCalled();
    expect(fetchers.fetchRoles).not.toHaveBeenCalled();
  });

  it('lets the summary tile labels wrap and shrink to fit instead of cutting them off', async () => {
    await render(<MemberHomeScreen />);

    for (const id of ['summary-active-calls', 'summary-calls-im-on', 'summary-weather-alerts', 'summary-checkins']) {
      const label = screen.getByTestId(`${id}-label`);
      expect(label).toHaveProp('numberOfLines', 2);
      expect(label).toHaveProp('adjustsFontSizeToFit', true);
    }
  });

  it('keeps the summary tiles at their content height (grow) so switching the Status/Staffing tab cannot squash them', async () => {
    await render(<MemberHomeScreen />);

    for (const id of ['summary-active-calls', 'summary-calls-im-on', 'summary-weather-alerts', 'summary-checkins']) {
      const className = String(screen.getByTestId(id).props.className ?? '');
      expect(className).toMatch(/\bgrow\b/);
      expect(className).not.toMatch(/\bflex-1\b/);
    }
  });

  it('shows the registered due-checks card, and a prop replaces it', async () => {
    const unregister = registerMemberHomeHookPoints({ DueChecksCard: () => <Text>due checks card</Text> });
    const { unmount } = await render(<MemberHomeScreen />);
    expect(within(screen.getByTestId('member-home-entries')).getByText('due checks card')).toBeTruthy();
    await unmount();

    const second = await render(<MemberHomeScreen dueChecks={<Text>prop card</Text>} />);
    expect(screen.getByText('prop card')).toBeTruthy();
    expect(screen.queryByText('due checks card')).toBeNull();
    await second.unmount();
    unregister();
  });

  it('fetches the status options when they are missing', async () => {
    usePersonnelStore.setState({ statusOptions: [] });
    await render(<MemberHomeScreen />);
    await waitFor(() => expect(fetchers.fetchStatusOptions).toHaveBeenCalledWith({ bypassCache: false }));
    expect(screen.getByTestId('home-status-buttons-empty')).toBeTruthy();
  });
});

describe('HomeStatusButtons', () => {
  it("offers the current status's next statuses with a way to show all", async () => {
    usePersonnelStore.setState({ statusOptions: [option(1, 'Not Responding', { NextIds: [2] } as Partial<StatusesResultData>), option(2, 'Responding'), option(3, 'On Scene')] });
    const onSelect = jest.fn();
    await render(<HomeStatusButtons onSelectStatus={onSelect} />);
    expect(screen.queryByTestId('status-button-3')).toBeNull();
    await fireEvent.press(screen.getByTestId('home-status-buttons-show-all'));
    expect(screen.getByTestId('status-button-3')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('home-status-buttons-show-next'));
    expect(screen.queryByTestId('status-button-3')).toBeNull();
    await fireEvent.press(screen.getByTestId('status-button-2'));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ Id: 2 }), false);
  });
});

describe('MemberHomeTabsLayout', () => {
  /** What the navigator was given, and the bottom inset its screens see. */
  const navigator = jest.fn();

  function BottomInsetProbe() {
    navigator({ screenInset: useBottomSafeAreaInset() });

    return null;
  }

  // Tabs stand-in: each screen renders `name:title` under its tab button's test id.
  beforeEach(() => {
    const expoRouter = jest.requireMock('expo-router') as Record<string, unknown>;
    const { View: RNView, Text: RNText } = require('react-native');

    const MockTabs = ({
      children,
      safeAreaInsets,
      screenOptions,
    }: {
      children: React.ReactNode;
      safeAreaInsets?: { left?: number; right?: number };
      screenOptions?: { tabBarStyle?: { paddingBottom?: number; height?: number } };
    }) => {
      navigator({ safeAreaInsets, tabBarStyle: screenOptions?.tabBarStyle });

      return (
        <RNView testID="tabs">
          <BottomInsetProbe />
          {children}
        </RNView>
      );
    };

    MockTabs.Screen = function MockTabScreen({ name, options }: { name: string; options: { title: string; tabBarButtonTestID: string; tabBarBadge?: string; tabBarBadgeStyle?: TextStyle } }) {
      return (
        <>
          <RNText testID={options.tabBarButtonTestID}>{`${name}:${options.title}`}</RNText>
          {options.tabBarBadge ? (
            <RNText testID={`${options.tabBarButtonTestID}-badge`} style={options.tabBarBadgeStyle}>
              {options.tabBarBadge}
            </RNText>
          ) : null}
        </>
      );
    };

    expoRouter.Tabs = MockTabs;
  });

  // The Calls tab carries the open-calls count, as Unit's and IC's Calls tabs do; the layout asks for it itself.
  it('shows open calls on the Calls tab and asks for that count', async () => {
    const request = jest.spyOn(useBadgeCountsStore.getState(), 'requestBadgeCounts').mockResolvedValue(undefined);

    useBadgeCountsStore.setState({ counts: { calls: 4 } });
    await render(<MemberHomeTabsLayout />);

    const badge = screen.getByTestId('home-calls-tab-badge');

    expect(badge).toHaveTextContent('4');
    const { backgroundColor, color } = StyleSheet.flatten(badge.props.style);

    expect(contrastRatio(color, backgroundColor)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    expect(screen.queryByTestId('home-units-tab-badge')).toBeNull();
    expect(request).toHaveBeenCalledWith(['calls']);
    request.mockRestore();
    useBadgeCountsStore.setState({ counts: {} });
  });

  // Its fixed height replaced the navigator's own, which held the bottom inset: the tab labels sat on the home indicator.
  it('pads its tab bar for the home indicator, and tells the tabs’ FABs it does', async () => {
    jest.mocked(useSafeAreaInsets).mockReturnValue({ top: 59, bottom: 34, left: 0, right: 0 });

    try {
      await render(<MemberHomeTabsLayout />);
    } finally {
      jest.mocked(useSafeAreaInsets).mockReturnValue({ top: 0, bottom: 0, left: 0, right: 0 });
    }

    expect(navigator).toHaveBeenCalledWith({ safeAreaInsets: { left: 0, right: 0, bottom: 22 }, tabBarStyle: expect.objectContaining({ paddingBottom: 22, height: 55 + 22 }) });
    expect(navigator).toHaveBeenCalledWith({ screenInset: 0 });
  });

  it('keeps its plain height without a bottom inset', async () => {
    await render(<MemberHomeTabsLayout />);
    expect(navigator).toHaveBeenCalledWith(expect.objectContaining({ tabBarStyle: expect.objectContaining({ paddingBottom: 5, height: 60 }) }));
  });

  it('declares the four nested tabs with department terms', async () => {
    await render(<MemberHomeTabsLayout />);
    expect(screen.getByTestId('home-status-tab')).toHaveTextContent('index:tabs.home');
    expect(screen.getByTestId('home-people-tab')).toHaveTextContent('personnel:tabs.personnel');
    expect(screen.getByTestId('home-units-tab')).toHaveTextContent('units:units.title');
    expect(screen.getByTestId('home-calls-tab')).toHaveTextContent('calls:tabs.calls');
    expect(MEMBER_HOME_TABS.map((tab) => tab.name)).toEqual(['index', 'personnel', 'units', 'calls']);
  });

  it('titles the app bar with the nested tab showing (the shell knows only /home), and leaves the home tab to the shell', async () => {
    const slot = { show: jest.fn(), hide: jest.fn() };

    const withSlot = () => (
      <AppBarTitleSlotContext.Provider value={slot}>
        <MemberHomeTabsLayout />
      </AppBarTitleSlotContext.Provider>
    );

    jest.mocked(usePathname).mockReturnValue('/home/calls');
    const view = await render(withSlot());
    expect(slot.show).toHaveBeenLastCalledWith(expect.any(String), { title: 'tabs.calls' });

    jest.mocked(usePathname).mockReturnValue('/home/units');
    await view.rerender(withSlot());
    expect(slot.show).toHaveBeenLastCalledWith(expect.any(String), { title: 'units.title' });
    expect(slot.hide).not.toHaveBeenCalled();

    slot.show.mockClear();
    jest.mocked(usePathname).mockReturnValue('/home');
    await view.rerender(withSlot());
    expect(slot.hide).toHaveBeenCalledTimes(1);
    expect(slot.show).not.toHaveBeenCalled();
  });
});

describe('member-home routes and nav', () => {
  it('builds the /home routes and registers the home entry for the module', () => {
    expect(memberHomeRoutes.home()).toBe('/home');
    expect(memberHomeRoutes.personnel()).toBe('/home/personnel');
    expect(memberHomeRoutes.calls('mine')).toBe('/home/calls?filter=mine');
    expect(memberHomeNav).toEqual([expect.objectContaining({ id: 'home', href: '/home', requiresModule: 'member-home' })]);
  });
});
