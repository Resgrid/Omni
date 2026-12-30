import './test-setup';

import { ProtectedFieldIds } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant, type VariantManifest } from '@resgrid/config';
import { useCallsStore, usePersonnelStore } from '@resgrid/data';
import { CallResultData, DispatchedEventResultData, GroupResultData } from '@resgrid/models';
import { parseNavRoute } from '@resgrid/navigation/engine/route-model';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import bigboardManifest from '../../../../../apps/omni/variants/bigboard/variant.json';
import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import { getSettingsSections, type SettingsSectionContext } from '../../settings/registry';
import { CallAlertSettingsSection, registerCallAlertSettings } from '../components/call-alerts/call-alert-settings-section';
import { CallAlertsHost } from '../components/call-alerts/call-alerts-host';
import { useCallAlertSettingsStore } from '../hooks/use-call-alert-settings-store';
import { useCallAlertsQueueStore } from '../hooks/use-call-alerts-queue-store';
import type { StationCallRoute, useStationCallRoute } from '../hooks/use-station-call-route';
import type { CallAlertSettings } from '../lib/call-alerts';
import { stubDataStores } from './fixtures';

const IDLE_ROUTE: StationCallRoute = { status: 'idle', route: null, distanceMeters: 0, durationSeconds: 0, isEstimate: false, isTrafficAware: false, attribution: null };
const mockRoute = { value: IDLE_ROUTE };
const mockUseStationCallRoute = jest.fn((..._args: Parameters<typeof useStationCallRoute>): StationCallRoute => mockRoute.value);

// The settings barrel brings the whole Settings screen (push, voice, analytics); the section needs only the registry and its rows.
jest.mock('@resgrid/features/settings', () => ({
  ...jest.requireActual('../../settings/registry'),
  ...jest.requireActual('../../settings/components/settings-row'),
}));

jest.mock('../hooks/use-station-call-route', () => ({
  ...jest.requireActual('../hooks/use-station-call-route'),
  useStationCallRoute: (...args: Parameters<typeof useStationCallRoute>) => mockUseStationCallRoute(...args),
}));

const { mockMapRouting } = jest.requireMock('@resgrid/maps');

const NOW = Date.UTC(2026, 11, 21, 12, 0, 0);
const wire = (ms: number): string => new Date(ms).toISOString().replace('Z', '');

const call = (CallId: string, extra: Partial<CallResultData> = {}): CallResultData =>
  Object.assign(new CallResultData(), {
    CallId,
    Number: `10${CallId}`,
    Name: `Structure fire ${CallId}`,
    Nature: `Smoke showing ${CallId}`,
    Address: `${CallId} Main St`,
    State: 0,
    DispatchedOnUtc: wire(Date.now() - 5_000),
    ...extra,
  });

const dispatch = (Type: string, Id: string, GroupId: string, Name: string): DispatchedEventResultData => Object.assign(new DispatchedEventResultData(), { Type, Id, GroupId, Name });
const station = (extra: Partial<GroupResultData> = {}): GroupResultData => Object.assign(new GroupResultData(), { GroupId: '1', TypeId: '2', Name: 'Station 1', Latitude: '39.5', Longitude: '-119.8', ...extra });

const ROUTE = parseNavRoute({
  distance: 3200,
  duration: 300,
  geometry: {
    type: 'LineString',
    coordinates: [
      [-119.8, 39.5],
      [-119.75, 39.3],
      [-119.7, 39.1],
    ],
  },
  legs: [
    {
      steps: [
        {
          distance: 1200,
          duration: 100,
          name: 'Main St',
          geometry: {
            coordinates: [
              [-119.8, 39.5],
              [-119.75, 39.3],
            ],
          },
          maneuver: { type: 'depart', instruction: 'Head south on Main St', location: [-119.8, 39.5] },
        },
        {
          distance: 0,
          duration: 0,
          name: '',
          geometry: {
            coordinates: [
              [-119.75, 39.3],
              [-119.7, 39.1],
            ],
          },
          maneuver: { type: 'arrive', instruction: 'Arrive at 1 Main St', location: [-119.7, 39.1] },
        },
      ],
    },
  ],
});

const READY_ROUTE: StationCallRoute = { status: 'ready', route: ROUTE, distanceMeters: 3200, durationSeconds: 300, isEstimate: false, isTrafficAware: false, attribution: 'OSRM' };

const useSettings = (extra: Partial<CallAlertSettings>) => {
  useCallAlertSettingsStore.getState().resetCallAlertSettings();
  useCallAlertSettingsStore.getState().updateCallAlertSettings({ enabled: true, rotationSeconds: 10, ...extra });
};

const setCalls = (calls: CallResultData[]) => useCallsStore.setState({ calls, fetchedAt: { calls: Date.now() } });

const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

/** Renders the host with `open` as the calls already out (the baseline), then brings in `incoming`. */
const showIncoming = async (incoming: CallResultData[], open: CallResultData[] = [call('0')]) => {
  setCalls(open);
  await render(<CallAlertsHost />);
  await act(async () => setCalls([...open, ...incoming]));
};

let mocks: ReturnType<typeof stubDataStores>;

beforeEach(() => {
  // Promises and React's microtasks run for real; only the clocks are fake.
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'queueMicrotask'] });
  mocks = stubDataStores();
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(bigboardManifest));
  useCallAlertsQueueStore.getState().clear();
  usePersonnelStore.setState({ groups: [station(), Object.assign(new GroupResultData(), { GroupId: '4', TypeId: '2', Name: 'Station 4' })] });
  mockRoute.value = IDLE_ROUTE;
  mockMapRouting.provider = 'osrm';
  mockUseStationCallRoute.mockClear();
  useSettings({});
});

afterEach(async () => {
  await act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
  useCallAlertSettingsStore.getState().resetCallAlertSettings();
});

afterAll(() => resetActiveVariantForTests());

describe('CallAlertsHost', () => {
  it('stays inert in apps without the dashboard module', async () => {
    resetActiveVariantForTests();
    setActiveVariant(parseVariantManifest(responderManifest));
    await showIncoming([call('1')]);

    expect(screen.queryByTestId('call-alert-overlay')).toBeNull();
    expect(mocks.fetchCalls).not.toHaveBeenCalled();
  });

  it('stays inert while call alerts are off', async () => {
    useSettings({ enabled: false });
    await showIncoming([call('1')]);

    expect(screen.queryByTestId('call-alert-overlay')).toBeNull();
    expect(mocks.fetchCalls).not.toHaveBeenCalled();
  });

  it('never alerts the calls already out when it starts, and shows a new call with its details', async () => {
    await showIncoming([call('1', { MapPage: '12B', Note: 'Caller on scene' })]);

    expect(mocks.fetchCalls).toHaveBeenCalled();
    expect(mocks.fetchGroups).toHaveBeenCalled();
    expect(screen.getByTestId('call-alert-overlay')).toBeTruthy();
    expect(screen.getByTestId('call-alert-name')).toHaveTextContent('Structure fire 1');
    expect(screen.getByTestId('call-alert-nature')).toHaveTextContent('Smoke showing 1');
    expect(screen.getByTestId('call-alert-address')).toHaveTextContent('1 Main St');
    expect(screen.getByTestId('call-alert-map-page')).toHaveTextContent('calls.map_page: 12B');
    expect(screen.getByTestId('call-alert-note')).toHaveTextContent('Caller on scene');
    // The share of the width sits on the column itself; a ScrollView would keep its own flexGrow of 1 and squeeze the details.
    expect(StyleSheet.flatten(screen.getByTestId('call-alert-details-column').props.style)).toMatchObject({ flex: 5 });
    expect(screen.getByText(/^call_alerts\.title · #101/)).toBeTruthy();
    expect(screen.queryByTestId('call-alert-position')).toBeNull();
    expect(mocks.fetchCallDispatches).toHaveBeenCalledWith(['1']);
    expect(useCallAlertsQueueStore.getState().entries.map((entry) => entry.callId)).toEqual(['1']);
  });

  it('shows no note for a call without one, and the protected label only for a withheld note', async () => {
    // Core sends null, not '', for a call without a note (and for every note on a protected department's board).
    await showIncoming([Object.assign(call('1'), { Note: null })]);

    expect(screen.getByTestId('call-alert-name')).toHaveTextContent('Structure fire 1');
    expect(screen.queryByTestId('call-alert-note')).toBeNull();

    await act(async () => setCalls([call('0'), call('1', { Note: 'REDACTED', RedactedFields: [ProtectedFieldIds.callNotes] })]));
    expect(screen.getByTestId('call-alert-note')).toHaveTextContent('data_protection.protected_value');
  });

  it('shows the whole nature and note while long text scrolls by itself, and their first lines when it does not', async () => {
    await showIncoming([call('1', { Note: 'Caller on scene' })]);

    expect(screen.getByTestId('call-alert-scroll')).toBeTruthy();
    expect(screen.getByTestId('call-alert-nature').props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId('call-alert-note').props.numberOfLines).toBeUndefined();
    await act(async () => useCallAlertSettingsStore.getState().updateCallAlertSettings({ autoScroll: false }));
    expect(screen.getByTestId('call-alert-nature').props.numberOfLines).toBe(6);
    expect(screen.getByTestId('call-alert-note').props.numberOfLines).toBe(4);
  });

  it('counts the time since a scheduled call went out, not since it was logged', async () => {
    await showIncoming([call('1', { LoggedOnUtc: wire(NOW - 5 * 60 * 60_000), DispatchedOnUtc: wire(NOW - 5 * 60 * 60_000), ScheduledOnUtc: wire(NOW - 5_000) })]);

    expect(screen.getByTestId('call-alert-elapsed')).toHaveTextContent('calls.time.just_now:0');
  });

  it("skips a call that went out longer ago than a call's display time", async () => {
    await showIncoming([call('1', { DispatchedOnUtc: wire(NOW - 60 * 60_000) })]);

    expect(screen.queryByTestId('call-alert-overlay')).toBeNull();
  });

  it('with the station filter, waits until the call dispatches the station, then lists who goes from it', async () => {
    useSettings({ stationGroupId: '1', stationCallsOnly: true });
    useCallsStore.setState({ callDispatches: { '1': [dispatch('Unit', 'e9', '4', 'Engine 9')] } });
    await showIncoming([call('1')]);

    expect(screen.queryByTestId('call-alert-overlay')).toBeNull();

    await act(async () => useCallsStore.setState({ callDispatches: { '1': [dispatch('Unit', 'e9', '4', 'Engine 9'), dispatch('Unit', 'e1', '1', 'Engine 1'), dispatch('User', 'u1', '1', 'Sam Smith')] } }));

    expect(screen.getByTestId('call-alert-overlay')).toBeTruthy();
    expect(screen.getByTestId('call-alert-station-dispatches')).toHaveTextContent(/call_alerts\.dispatched_from:Station 1/);
    expect(screen.getByTestId('call-alert-from-station')).toHaveTextContent(/Engine 1/);
    expect(screen.getByTestId('call-alert-from-station')).toHaveTextContent(/Sam Smith/);
    expect(screen.getByTestId('call-alert-also-dispatched')).toHaveTextContent(/Engine 9/);
  });

  it('asks for the dispatches of new calls it has not read when filtering by station', async () => {
    useSettings({ stationGroupId: '1' });
    await showIncoming([call('1')]);

    expect(mocks.fetchCallDispatches).toHaveBeenCalledWith(['1']);
    expect(screen.queryByTestId('call-alert-overlay')).toBeNull();
  });

  it('rotates through several calls with a countdown, and steps, pauses and closes them', async () => {
    await showIncoming([call('1')]);
    await advance(1_000);
    await act(async () => setCalls([call('0'), call('1'), call('2')]));

    // The newest call comes up first.
    expect(screen.getByTestId('call-alert-name')).toHaveTextContent('Structure fire 2');
    expect(screen.getByTestId('call-alert-position')).toHaveTextContent('call_alerts.position:1,2');
    expect(screen.getByTestId('call-alert-next-in')).toHaveTextContent('call_alerts.next_in:10');

    await advance(4_000);
    expect(screen.getByTestId('call-alert-next-in')).toHaveTextContent('call_alerts.next_in:6');
    await advance(6_000);
    expect(screen.getByTestId('call-alert-name')).toHaveTextContent('Structure fire 1');
    expect(screen.getByTestId('call-alert-position')).toHaveTextContent('call_alerts.position:2,2');

    await fireEvent.press(screen.getByTestId('call-alert-pause'));
    expect(screen.getByText('call_alerts.paused')).toBeTruthy();
    await advance(30_000);
    expect(screen.getByTestId('call-alert-name')).toHaveTextContent('Structure fire 1');
    await fireEvent.press(screen.getByTestId('call-alert-pause'));
    expect(screen.getByTestId('call-alert-next-in')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('call-alert-next'));
    expect(screen.getByTestId('call-alert-name')).toHaveTextContent('Structure fire 2');
    await fireEvent.press(screen.getByTestId('call-alert-previous'));
    expect(screen.getByTestId('call-alert-name')).toHaveTextContent('Structure fire 1');

    await fireEvent.press(screen.getByTestId('call-alert-dismiss'));
    expect(screen.getByTestId('call-alert-name')).toHaveTextContent('Structure fire 2');
    expect(screen.queryByTestId('call-alert-position')).toBeNull();
    expect(screen.getByTestId('call-alert-closes-in')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('call-alert-dismiss'));
    expect(screen.queryByTestId('call-alert-overlay')).toBeNull();
  });

  it('keeps rotating when a timer fires before the clock reaches the change', async () => {
    await showIncoming([call('1'), call('2')]);
    const first = useCallAlertsQueueStore.getState().currentCallId;

    // The wall clock runs 5 ms behind the timers, as after a small clock correction.
    jest.setSystemTime(Date.now() - 5);
    await advance(10_000);
    expect(useCallAlertsQueueStore.getState().currentCallId).toBe(first);
    await advance(10);
    expect(useCallAlertsQueueStore.getState().currentCallId).not.toBe(first);
    await advance(10_000);
    expect(useCallAlertsQueueStore.getState().currentCallId).toBe(first);
  });

  it('closes every call at once', async () => {
    await showIncoming([call('1'), call('2')]);
    await fireEvent.press(screen.getByTestId('call-alert-dismiss-all'));

    expect(screen.queryByTestId('call-alert-overlay')).toBeNull();
  });

  it('takes a call down after its display time, or as soon as it closes', async () => {
    useSettings({ displayMinutes: 1 });
    await showIncoming([call('1'), call('2')]);
    await act(async () => setCalls([call('0'), call('1')]));

    expect(screen.getByTestId('call-alert-name')).toHaveTextContent('Structure fire 1');
    await advance(60_000);
    expect(screen.queryByTestId('call-alert-overlay')).toBeNull();
  });

  it('takes everything down when call alerts are turned off', async () => {
    await showIncoming([call('1')]);
    await act(async () => useCallAlertSettingsStore.getState().updateCallAlertSettings({ enabled: false }));

    expect(screen.queryByTestId('call-alert-overlay')).toBeNull();
    expect(useCallAlertsQueueStore.getState().entries).toEqual([]);
  });
});

describe('the route panel', () => {
  it('asks for a station without one', async () => {
    await showIncoming([call('1')]);

    expect(screen.getByTestId('call-alert-route-notice')).toHaveTextContent('call_alerts.no_station');
  });

  it('says when the station has no map location', async () => {
    usePersonnelStore.setState({ groups: [station({ Latitude: null, Longitude: null })] });
    useSettings({ stationGroupId: '1', stationCallsOnly: false });
    await showIncoming([call('1')]);

    expect(screen.getByTestId('call-alert-route-notice')).toHaveTextContent('call_alerts.station_no_location:Station 1');
  });

  it('says when the server has no routing', async () => {
    mockMapRouting.provider = null;
    useSettings({ stationGroupId: '1', stationCallsOnly: false });
    await showIncoming([call('1')]);

    expect(screen.getByTestId('call-alert-route-notice')).toHaveTextContent('call_alerts.routing_unavailable');
    expect(mockUseStationCallRoute).toHaveBeenLastCalledWith('1', [-119.8, 39.5], 'en', expect.any(Boolean), false);
  });

  it('draws the drive from the station and lists the turns', async () => {
    mockRoute.value = READY_ROUTE;
    useSettings({ stationGroupId: '1', stationCallsOnly: false });
    await showIncoming([call('1', { Latitude: '39.1', Longitude: '-119.7' })]);

    expect(mockUseStationCallRoute).toHaveBeenLastCalledWith('1', [-119.8, 39.5], 'en', expect.any(Boolean), true);
    expect(screen.getByTestId('call-alert-route-map-station')).toBeTruthy();
    expect(screen.getByTestId('call-alert-route-map-call')).toBeTruthy();
    expect(screen.getByTestId('mock-route-line-call-alert-route')).toHaveTextContent('[[-119.8,39.5],[-119.75,39.3],[-119.7,39.1]]');
    expect(screen.getByTestId('call-alert-directions-summary')).toHaveTextContent(/5/);
    expect(screen.getByText('call_alerts.directions_from:Station 1')).toBeTruthy();
    expect(screen.getByTestId('call-alert-direction-0')).toHaveTextContent(/Head south on Main St/);
    expect(screen.getByTestId('call-alert-direction-1')).toHaveTextContent(/Arrive at 1 Main St/);
  });

  it('never routes to or marks a call whose location is withheld', async () => {
    useSettings({ stationGroupId: '1', stationCallsOnly: false });
    await showIncoming([call('1', { Latitude: '39.1', Longitude: '-119.7', RedactedFields: [ProtectedFieldIds.callGeolocation] })]);

    expect(mockUseStationCallRoute).toHaveBeenCalled();
    expect(mockUseStationCallRoute.mock.calls.every(([, , , , enabled]) => enabled === false)).toBe(true);
    expect(screen.getByTestId('call-alert-route-notice')).toHaveTextContent('data_protection.protected_value');
    expect(screen.getByTestId('call-alert-route-map-station')).toBeTruthy();
    expect(screen.queryByTestId('call-alert-route-map-call')).toBeNull();
  });

  it('flags a straight-line estimate and a route that could not be had', async () => {
    mockRoute.value = { ...READY_ROUTE, isEstimate: true };
    useSettings({ stationGroupId: '1', stationCallsOnly: false });
    await showIncoming([call('1')]);

    expect(screen.getByTestId('call-alert-directions-estimate')).toBeTruthy();
    mockRoute.value = { ...IDLE_ROUTE, status: 'unavailable' };
    await act(async () => useCallsStore.setState({ callPriorities: [] }));
    expect(screen.getByTestId('call-alert-directions-unavailable')).toBeTruthy();
  });

  it('leaves the map and directions off when turned off', async () => {
    useSettings({ stationGroupId: '1', stationCallsOnly: false, showDirections: false });
    await showIncoming([call('1')]);

    expect(screen.queryByTestId('call-alert-route-panel')).toBeNull();
  });
});

describe('Settings → Call alerts', () => {
  beforeEach(() => useCallAlertSettingsStore.getState().resetCallAlertSettings());

  it('shows the options once call alerts are on, and keeps the times in range', async () => {
    await render(<CallAlertSettingsSection />);

    expect(mocks.fetchGroups).toHaveBeenCalled();
    expect(screen.queryByTestId('call-alert-settings-rotation-value')).toBeNull();
    await fireEvent(screen.getByTestId('call-alert-settings-enabled'), 'valueChange', true);
    expect(useCallAlertSettingsStore.getState().enabled).toBe(true);

    expect(screen.getByTestId('call-alert-settings-rotation-value')).toHaveTextContent('call_alerts.seconds_value:20');
    await fireEvent.press(screen.getByTestId('call-alert-settings-rotation-increase'));
    expect(useCallAlertSettingsStore.getState().rotationSeconds).toBe(25);
    await fireEvent.press(screen.getByTestId('call-alert-settings-display-decrease'));
    expect(useCallAlertSettingsStore.getState().displayMinutes).toBe(4);

    await act(async () => useCallAlertSettingsStore.getState().updateCallAlertSettings({ rotationSeconds: 1, displayMinutes: 500 }));
    expect(useCallAlertSettingsStore.getState()).toMatchObject({ rotationSeconds: 5, displayMinutes: 60 });
  });

  it('turns automatic scrolling off and sets its speed', async () => {
    useCallAlertSettingsStore.getState().updateCallAlertSettings({ enabled: true });
    await render(<CallAlertSettingsSection />);

    await fireEvent.press(screen.getByTestId('call-alert-settings-auto-scroll-speed-fast'));
    expect(useCallAlertSettingsStore.getState().autoScrollSpeed).toBe('fast');
    await fireEvent(screen.getByTestId('call-alert-settings-auto-scroll'), 'valueChange', false);
    expect(useCallAlertSettingsStore.getState().autoScroll).toBe(false);
    expect(screen.queryByTestId('call-alert-settings-auto-scroll-speed')).toBeNull();
  });

  it('picks the board station from the station groups and offers the station filter', async () => {
    useCallAlertSettingsStore.getState().updateCallAlertSettings({ enabled: true });
    await render(<CallAlertSettingsSection />);

    expect(screen.queryByTestId('call-alert-settings-station-only')).toBeNull();
    await fireEvent.press(screen.getByTestId('call-alert-settings-station-4'));
    expect(useCallAlertSettingsStore.getState().stationGroupId).toBe('4');
    // Station 4 has no coordinates.
    expect(screen.getByTestId('call-alert-settings-station-no-location')).toHaveTextContent('call_alerts.station_no_location:Station 4');
    expect(screen.getByTestId('call-alert-settings-station-only')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('call-alert-settings-station-none'));
    expect(useCallAlertSettingsStore.getState().stationGroupId).toBe('');
  });

  it('warns when the saved station is not in the department', async () => {
    useCallAlertSettingsStore.getState().updateCallAlertSettings({ enabled: true, stationGroupId: '99' });
    usePersonnelStore.setState({ fetchedAt: { groups: Date.now() } });
    await render(<CallAlertSettingsSection />);

    expect(screen.getByTestId('call-alert-settings-station-missing')).toBeTruthy();
  });

  it('registers the section for signed-in apps with the dashboard module only', () => {
    const contextFor = (manifest: VariantManifest, isAuthenticated: boolean): SettingsSectionContext => ({ manifest, capabilities: manifest.capabilities, isAuthenticated, platform: 'web' });
    const sectionFor = (context: SettingsSectionContext) => getSettingsSections(context).find((entry) => entry.id === 'call-alerts');
    const bigboard = parseVariantManifest(bigboardManifest);
    const dispose = registerCallAlertSettings();

    expect(sectionFor(contextFor(bigboard, true))?.order).toBe(45);
    expect(sectionFor(contextFor(bigboard, false))).toBeUndefined();
    expect(sectionFor(contextFor(parseVariantManifest(responderManifest), true))).toBeUndefined();
    dispose();
    expect(sectionFor(contextFor(bigboard, true))).toBeUndefined();
  });
});
