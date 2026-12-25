// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import './test-setup';

import { useRoutesStore, useUnitsStore } from '@resgrid/data';
import { NavigationHandoffProvider } from '@resgrid/features/contacts';
import { StatusProvider } from '@resgrid/features/status';
import { encodePolyline, type LngLat, type NavigationRouteResult, parseNavRoute, resetNavigationServicesForTests, resetNavigationStoreForTests, setNavigationServices, useNavigationStore } from '@resgrid/navigation';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import React from 'react';

import { findOnSceneStatus } from '../components/arrival-panels';
import { navigateInAppTo, navigationRoutes, readNavigationParams, requestPointNavigation, takePointNavigationRequest } from '../routes';
import NavigationScreen from '../screens/navigation-screen';

const { mockNavigationAvailability } = jest.requireMock('../hooks/use-in-app-navigation') as { mockNavigationAvailability: { value: boolean } };

const START: LngLat = [-121.5, 38.5];
const EAST: LngLat[] = Array.from({ length: 6 }, (_, i) => [START[0] + i * 0.001, START[1]] as LngLat);
const END = EAST[EAST.length - 1];

const routeObject = (legs: { stopId: string; points: LngLat[] }[] = [{ stopId: 's1', points: EAST }]) => ({
  distance: 500,
  duration: 60,
  legs: legs.map((leg) => ({
    distance: 500,
    duration: 60,
    steps: [
      {
        distance: 500,
        duration: 60,
        name: 'Main St',
        geometry: encodePolyline(leg.points),
        maneuver: { type: 'depart', location: leg.points[0], instruction: 'Head east' },
        voiceInstructions: [{ distanceAlongGeometry: 500, announcement: 'Head east on Main St' }],
        bannerInstructions: [{ distanceAlongGeometry: 500, primary: { text: 'Main St', type: 'arrive', modifier: null } }],
      },
      {
        distance: 0,
        duration: 0,
        name: 'Main St',
        geometry: encodePolyline([leg.points[leg.points.length - 1], leg.points[leg.points.length - 1]]),
        maneuver: { type: 'arrive', location: leg.points[leg.points.length - 1] },
      },
    ],
  })),
});

const result = (overrides: Partial<NavigationRouteResult> = {}): NavigationRouteResult => ({
  route: parseNavRoute(routeObject()),
  provider: 'valhalla',
  attribution: '© OpenStreetMap',
  isTrafficAware: false,
  vehicleRestricted: true,
  vehicleLimitsEnforced: 'all',
  navigationAvailable: true,
  incidents: [],
  ...overrides,
});

const toCall = jest.fn();
const toRouteStops = jest.fn();
const toPoint = jest.fn();
const openExternal = jest.fn(async () => true);
const navigateTo = jest.fn(async () => true);
let acknowledged = true;

const position = (point: LngLat, speed = 10) => ({ latitude: point[1], longitude: point[0], heading: 90, speed, accuracy: 5, timestamp: Date.now() });

beforeEach(() => {
  mockNavigationAvailability.value = true;
  acknowledged = true;
  toCall.mockReset().mockResolvedValue(result());
  toRouteStops.mockReset();
  toPoint.mockReset().mockResolvedValue(result());
  resetNavigationServicesForTests();
  resetNavigationStoreForTests();
  setNavigationServices({
    routes: { toCall, toRouteStops, toPoint },
    currentFix: () => position(START),
    preferences: {
      isMuted: () => false,
      setMuted: () => undefined,
      hasAcknowledgedSafetyNotice: () => acknowledged,
      acknowledgeSafetyNotice: () => {
        acknowledged = true;
      },
    },
  });
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.mocked(useIsFocused).mockReturnValue(true);
  useUnitsStore.setState({ units: [], unitInfos: [], unitTypeStatuses: [] });
  useRoutesStore.setState({ instanceStops: [], stopDetails: [] });
});

afterEach(() => useToastStore.getState().clearToasts());

const tree = () => (
  <NavigationHandoffProvider value={{ navigateTo, openExternal }}>
    <StatusProvider activeUnitId="10">
      <NavigationScreen />
    </StatusProvider>
  </NavigationHandoffProvider>
);

const wrap = async () => render(tree());

describe('navigation routes', () => {
  it('builds and reads /navigate links and hands a point over in memory', () => {
    expect(navigationRoutes.toCall(12)).toBe('/navigate?callId=12');
    expect(navigationRoutes.toRouteStops('ri-1')).toBe('/navigate?instanceId=ri-1');
    expect(navigationRoutes.toCall(-1)).toBeNull();
    expect(readNavigationParams({ callId: '12' })).toEqual({ kind: 'call', callId: 12 });
    expect(readNavigationParams({ instanceId: 'ri-1' })).toEqual({ kind: 'route', routeInstanceId: 'ri-1' });
    expect(readNavigationParams({ callId: 'abc' })).toBeNull();
    requestPointNavigation({ latitude: 1, longitude: 2, name: 'Hydrant' });
    expect(takePointNavigationRequest()).toEqual({ latitude: 1, longitude: 2, name: 'Hydrant' });
    expect(takePointNavigationRequest()).toBeNull();
  });

  it('opens in-app navigation to a call by id, and to its point when the call id is refused', () => {
    const navigator = { push: jest.fn() };
    navigateInAppTo(navigator, { latitude: 1, longitude: 2, label: 'Call 12', callId: 12 });
    expect(navigator.push).toHaveBeenLastCalledWith('/navigate?callId=12');
    expect(takePointNavigationRequest()).toBeNull();

    // An unsafe integer (a corrupt id) builds no call route, but the call's location still gets the crew directions.
    navigateInAppTo(navigator, { latitude: 3, longitude: 4, label: 'Call', callId: 1e21 });
    expect(navigator.push).toHaveBeenLastCalledWith('/navigate');
    expect(takePointNavigationRequest()).toEqual({ latitude: 3, longitude: 4, name: 'Call' });

    navigateInAppTo(navigator, { latitude: 5, longitude: 6 });
    expect(navigator.push).toHaveBeenLastCalledWith('/navigate');
    expect(takePointNavigationRequest()).toEqual({ latitude: 5, longitude: 6, name: null });
    expect(navigator.push).toHaveBeenCalledTimes(3);
  });

  it('finds the On Scene option in the unit’s own status set', () => {
    const sets = [
      { UnitType: '0', StatusId: 0, Statuses: [{ Id: 3, Text: 'On Scene', BaseType: 3 }] },
      {
        UnitType: 'Engine',
        StatusId: 9,
        Statuses: [
          { Id: 41, Text: 'Arrived', BaseType: 3 },
          { Id: 42, Text: 'Clear', BaseType: 7 },
        ],
      },
    ] as never;

    expect(findOnSceneStatus(sets, { Type: 'Engine', CustomStatusSetId: 9 })?.Id).toBe(41);
    expect(findOnSceneStatus(sets, { Type: 'Tanker', CustomStatusSetId: 0 })?.Id).toBe(3);
  });
});

describe('NavigationScreen', () => {
  it('says in-app navigation is not available where the install cannot navigate', async () => {
    mockNavigationAvailability.value = false;
    jest.mocked(useLocalSearchParams).mockReturnValue({ callId: '12' });
    await wrap();
    expect(screen.getByText('navigation.error.unavailable')).toBeTruthy();
    expect(toCall).not.toHaveBeenCalled();
  });

  it('routes to the call for the active unit, guides, and ends back to the previous screen', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ callId: '12' });
    await wrap();
    await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
    expect(toCall).toHaveBeenCalledWith(expect.objectContaining({ callId: 12, unitId: 10 }));
    expect(screen.getByTestId('navigation-banner-primary')).toHaveTextContent('Main St');
    expect(screen.getByTestId('mock-traffic')).toBeTruthy();
    expect(screen.getByTestId('navigation-session-attribution')).toHaveTextContent(/OpenStreetMap · navigation\.vehicle_limits_all/);
    await fireEvent.press(screen.getByTestId('navigation-trip-bar-external'));
    await waitFor(() => expect(openExternal).toHaveBeenCalledWith(expect.objectContaining({ latitude: END[1], longitude: END[0] })));
    expect(navigateTo).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('navigation-trip-bar-end'));
    expect(useNavigationStore.getState().status).toBe('idle');
    expect(router.back).toHaveBeenCalled();
  });

  it('shows the incidents ahead on the route and drops each once passed', async () => {
    const crash = { Type: 'accident', Description: 'Two vehicles', Impact: 'major', Latitude: EAST[2][1], Longitude: EAST[2][0], Closed: false };
    const closure = { Type: 'road_closure', Description: null, Impact: 'critical', Latitude: EAST[4][1], Longitude: EAST[4][0], Closed: true };
    toCall.mockResolvedValue(result({ incidents: [closure, crash] }));
    jest.mocked(useLocalSearchParams).mockReturnValue({ callId: '12' });
    await wrap();
    await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
    await act(async () => useNavigationStore.getState().handleFix(position(EAST[0])));
    expect(screen.getByTestId('navigation-session-incidents-0')).toHaveTextContent(/navigation.incident.accident/);
    expect(screen.getByTestId('navigation-session-incidents-1')).toHaveTextContent(/navigation.incident.road_closure/);
    await act(async () => useNavigationStore.getState().handleFix(position(EAST[3])));
    expect(screen.getByTestId('navigation-session-incidents-0')).toHaveTextContent(/navigation.incident.road_closure/);
    expect(screen.queryByTestId('navigation-session-incidents-1')).toBeNull();
  });

  it('explains a route the server will not navigate and offers the crew’s app', async () => {
    toCall.mockResolvedValue(result({ navigationAvailable: false, provider: 'osrm' }));
    jest.mocked(useLocalSearchParams).mockReturnValue({ callId: '12' });
    await wrap();
    await waitFor(() => expect(screen.getByTestId('navigation-error')).toBeTruthy());
    expect(screen.getByText('navigation.error.unavailable')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('navigation-retry'));
    expect(toCall).toHaveBeenCalledTimes(2);
  });

  it('shows the safety notice once', async () => {
    acknowledged = false;
    jest.mocked(useLocalSearchParams).mockReturnValue({ callId: '12' });
    await wrap();
    await waitFor(() => expect(screen.getByTestId('navigation-session-safety-notice')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('navigation-session-safety-ok'));
    expect(acknowledged).toBe(true);
  });

  it('offers the unit’s On Scene status on arrival at a call', async () => {
    useUnitsStore.setState({
      units: [{ UnitId: '10', Name: 'E1', Type: 'Engine', CustomStatusSetId: '9' }] as never,
      unitTypeStatuses: [{ UnitType: 'Engine', StatusId: 9, Statuses: [{ Id: 41, Text: 'Arrived', BaseType: 3 }] }] as never,
    });
    jest.mocked(useLocalSearchParams).mockReturnValue({ callId: '12' });
    await wrap();
    await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
    await act(async () => useNavigationStore.getState().handleFix(position(END)));
    expect(screen.getByTestId('navigation-arrival-call')).toBeTruthy();
    expect(screen.getByTestId('navigation-arrival-on-scene')).toHaveTextContent('navigation.arrival.set_status:Arrived');
    await fireEvent.press(screen.getByTestId('navigation-arrival-call-not-yet'));
    expect(useNavigationStore.getState().status).toBe('navigating');
  });

  it('checks in by itself after standing still at a route stop, unless cancelled, then drives on', async () => {
    jest.useFakeTimers();

    try {
      const geofence = jest.fn(async () => true);
      const checkOut = jest.fn(async () => ({ outcome: 'sent' as const, id: 'w1' }));
      useRoutesStore.setState({ performGeofenceCheckIn: geofence, checkOut, instanceStops: [{ RouteInstanceStopId: 'is1', Status: 0 }] as never });
      toRouteStops.mockResolvedValue(
        result({
          route: parseNavRoute(
            routeObject([
              { stopId: 's1', points: EAST.slice(0, 3) },
              { stopId: 's2', points: EAST.slice(2) },
            ])
          ),
          legs: [
            { RouteStopId: 's1', RouteInstanceStopId: 'is1', Name: 'Stop 1', DistanceMeters: 200, DurationSeconds: 30, OffsetSeconds: 30, EtaUtc: null },
            { RouteStopId: 's2', RouteInstanceStopId: 'is2', Name: 'Stop 2', DistanceMeters: 300, DurationSeconds: 30, OffsetSeconds: 60, EtaUtc: null },
          ],
        })
      );
      jest.mocked(useLocalSearchParams).mockReturnValue({ instanceId: 'ri-1' });
      await wrap();
      await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
      await act(async () => useNavigationStore.getState().handleFix(position(EAST[2], 0)));
      expect(screen.getByTestId('navigation-arrival-stop')).toBeTruthy();
      expect(screen.getByTestId('navigation-arrival-auto-check-in')).toHaveTextContent(/navigation.arrival.auto_check_in:10/);
      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });
      expect(geofence).toHaveBeenCalledWith(10, EAST[2][1], EAST[2][0]);

      await act(async () => useRoutesStore.setState({ instanceStops: [{ RouteInstanceStopId: 'is1', Status: 1 }] as never }));
      await fireEvent.press(screen.getByTestId('navigation-arrival-continue'));
      await waitFor(() => expect(checkOut).toHaveBeenCalledWith('is1', { latitude: EAST[2][1], longitude: EAST[2][0] }));
      expect(useNavigationStore.getState()).toMatchObject({ status: 'navigating', activeLegIndex: 1 });
    } finally {
      jest.useRealTimers();
    }
  });

  it('stays at the stop and says why when the check-out cannot be stored', async () => {
    const checkOut = jest.fn(async () => {
      throw new Error('storage failed');
    });

    // SAFETY: store rows with only the fields the navigation screen reads.
    useRoutesStore.setState({ checkOut, instanceStops: [{ RouteInstanceStopId: 'is1', Status: 1 }] as never });
    toRouteStops.mockResolvedValue(
      result({
        route: parseNavRoute(
          routeObject([
            { stopId: 's1', points: EAST.slice(0, 3) },
            { stopId: 's2', points: EAST.slice(2) },
          ])
        ),
        legs: [
          { RouteStopId: 's1', RouteInstanceStopId: 'is1', Name: 'Stop 1', DistanceMeters: 200, DurationSeconds: 30, OffsetSeconds: 30, EtaUtc: null },
          { RouteStopId: 's2', RouteInstanceStopId: 'is2', Name: 'Stop 2', DistanceMeters: 300, DurationSeconds: 30, OffsetSeconds: 60, EtaUtc: null },
        ],
      })
    );
    jest.mocked(useLocalSearchParams).mockReturnValue({ instanceId: 'ri-1' });
    await wrap();
    await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
    await act(async () => useNavigationStore.getState().handleFix(position(EAST[2], 10)));

    await fireEvent.press(screen.getByTestId('navigation-arrival-continue'));
    await waitFor(() => expect(useToastStore.getState().toasts[0]).toMatchObject({ type: 'error', message: 'errors.data.unknown' }));
    expect(useNavigationStore.getState()).toMatchObject({ status: 'arrived', activeLegIndex: 0 });
    expect(screen.getByTestId('navigation-arrival-continue')).toBeTruthy();
  });

  it('does not check in by itself once the crew cancels', async () => {
    jest.useFakeTimers();

    try {
      const geofence = jest.fn(async () => true);
      useRoutesStore.setState({ performGeofenceCheckIn: geofence, instanceStops: [{ RouteInstanceStopId: 'is1', Status: 0 }] as never });
      toRouteStops.mockResolvedValue(result({ legs: [{ RouteStopId: 's1', RouteInstanceStopId: 'is1', Name: 'Stop 1', DistanceMeters: 500, DurationSeconds: 60, OffsetSeconds: 60, EtaUtc: null }] }));
      jest.mocked(useLocalSearchParams).mockReturnValue({ instanceId: 'ri-1' });
      await wrap();
      await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
      await act(async () => useNavigationStore.getState().handleFix(position(END, 0)));
      await fireEvent.press(screen.getByTestId('navigation-arrival-auto-cancel'));
      await act(async () => {
        jest.advanceTimersByTime(15_000);
      });
      expect(geofence).not.toHaveBeenCalled();
      expect(screen.getByTestId('navigation-arrival-check-in')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('treats the live route’s last leg to the route end (no stop) as the end: no check-in, only ending the guidance', async () => {
    jest.useFakeTimers();

    try {
      const geofence = jest.fn(async () => true);
      useRoutesStore.setState({ performGeofenceCheckIn: geofence, instanceStops: [] as never });
      toRouteStops.mockResolvedValue(result({ legs: [{ RouteStopId: null, RouteInstanceStopId: null, Name: 'Station 1', DistanceMeters: 500, DurationSeconds: 60, OffsetSeconds: 60, EtaUtc: null }] }));
      jest.mocked(useLocalSearchParams).mockReturnValue({ instanceId: 'ri-1' });
      await wrap();
      await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
      await act(async () => useNavigationStore.getState().handleFix(position(END, 0)));
      expect(screen.getByTestId('navigation-arrival-route-end')).toHaveTextContent(/navigation.arrival.at/);
      expect(screen.queryByTestId('navigation-arrival-check-in')).toBeNull();
      await act(async () => {
        jest.advanceTimersByTime(15_000);
      });
      expect(geofence).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('NavigationScreen: a point, on a screen that stays mounted', () => {
  const POINT = { latitude: END[1], longitude: END[0], name: 'Hydrant' };

  const visit = async (view: Awaited<ReturnType<typeof wrap>>, isFocused: boolean, params: { callId?: string } = {}): Promise<void> => {
    jest.mocked(useIsFocused).mockReturnValue(isFocused);
    jest.mocked(useLocalSearchParams).mockReturnValue(params);
    await view.rerender(tree());
  };

  const openPoint = async () => {
    requestPointNavigation(POINT);
    const view = await wrap();
    await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());

    return view;
  };

  it('keeps guiding to the point across visits, until the crew ends it', async () => {
    const view = await openPoint();
    await visit(view, false);
    await visit(view, true);
    expect(screen.getByTestId('navigation-session')).toBeTruthy();
    expect(toPoint).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('navigation-trip-bar-end'));
    await visit(view, false);
    await visit(view, true);
    expect(toPoint).toHaveBeenCalledTimes(1);
    expect(useNavigationStore.getState().status).toBe('idle');
  });

  it('does not take over the call guidance that replaced it', async () => {
    const view = await openPoint();
    await visit(view, true, { callId: '12' });
    await waitFor(() => expect(useNavigationStore.getState().destination).toMatchObject({ kind: 'call', callId: 12 }));
    await visit(view, false);
    await visit(view, true);
    expect(toPoint).toHaveBeenCalledTimes(1);
    expect(useNavigationStore.getState().destination).toMatchObject({ kind: 'call', callId: 12 });
  });
});

describe('NavigationScreen: a call’s route (Core M0322)', () => {
  const START_LEG = { RouteStopId: null, RouteInstanceStopId: null, Name: 'Station 1', DistanceMeters: 200, DurationSeconds: 30, OffsetSeconds: 30, EtaUtc: null, IsRouteStart: true };
  const STOP_LEG = { RouteStopId: 's1', RouteInstanceStopId: 'is1', Name: 'Stop 1', DistanceMeters: 300, DurationSeconds: 30, OffsetSeconds: 60, EtaUtc: null };

  const startThenStop = () =>
    result({
      route: parseNavRoute(
        routeObject([
          { stopId: 'start', points: EAST.slice(0, 3) },
          { stopId: 's1', points: EAST.slice(2) },
        ])
      ),
      legs: [START_LEG, STOP_LEG],
    });

  it('reaches the route start without a check-in, then guides to the first stop', async () => {
    jest.useFakeTimers();

    try {
      const reachRouteStart = jest.fn(async () => ({ outcome: 'queued' as const, id: 'w1' }));
      const geofence = jest.fn(async () => true);
      // SAFETY: store rows and errors with only the fields the navigation screen reads.
      useRoutesStore.setState({ reachRouteStart, performGeofenceCheckIn: geofence, activeInstance: { RouteInstanceId: 'ri-1', RoutePlanName: 'Transfer', CallId: 77, StartReachedOn: null } as never });
      toRouteStops.mockResolvedValue(startThenStop());
      jest.mocked(useLocalSearchParams).mockReturnValue({ instanceId: 'ri-1' });
      await wrap();
      await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
      expect(toRouteStops).toHaveBeenCalledWith(expect.objectContaining({ routeInstanceId: 'ri-1', includeStart: true }));
      expect(useNavigationStore.getState().destination).toMatchObject({ kind: 'route', name: 'Transfer', startReached: false });

      await act(async () => useNavigationStore.getState().handleFix(position(EAST[2], 0)));
      expect(screen.getByTestId('navigation-arrival-route-start')).toHaveTextContent(/navigation.arrival.route_start_at:Station 1/);
      expect(screen.queryByTestId('navigation-arrival-check-in')).toBeNull();
      expect(screen.queryByTestId('navigation-arrival-auto-check-in')).toBeNull();

      await fireEvent.press(screen.getByTestId('navigation-arrival-route-start-continue'));
      expect(reachRouteStart).toHaveBeenCalledWith('ri-1', { latitude: EAST[2][1], longitude: EAST[2][0] });
      expect(useNavigationStore.getState()).toMatchObject({ status: 'navigating', activeLegIndex: 1 });
      await act(async () => {
        jest.advanceTimersByTime(15_000);
      });
      expect(geofence).not.toHaveBeenCalled();
      expect(reachRouteStart).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('tells the crew when the route start cannot be stored (nothing would send it)', async () => {
    const reachRouteStart = jest.fn(async () => {
      throw new Error('no session');
    });

    useRoutesStore.setState({ reachRouteStart, activeInstance: null });
    toRouteStops.mockResolvedValue(startThenStop());
    jest.mocked(useLocalSearchParams).mockReturnValue({ instanceId: 'ri-1' });
    await wrap();
    await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
    await act(async () => useNavigationStore.getState().handleFix(position(EAST[2], 0)));

    await fireEvent.press(screen.getByTestId('navigation-arrival-route-start-continue'));
    await waitFor(() => expect(useToastStore.getState().toasts[0]).toMatchObject({ type: 'error', message: 'errors.data.unknown' }));
    expect(reachRouteStart).toHaveBeenCalledTimes(1);
  });

  it('goes on to the first stop by itself after a short pause, unless the crew is not there yet', async () => {
    jest.useFakeTimers();

    try {
      const reachRouteStart = jest.fn(async () => ({ outcome: 'sent' as const, id: 'w1' }));
      useRoutesStore.setState({ reachRouteStart, activeInstance: null });
      toRouteStops.mockResolvedValue(startThenStop());
      jest.mocked(useLocalSearchParams).mockReturnValue({ instanceId: 'ri-1' });
      await wrap();
      await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());

      await act(async () => useNavigationStore.getState().handleFix(position(EAST[2], 0)));
      await fireEvent.press(screen.getByTestId('navigation-arrival-route-start-not-yet'));
      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });
      expect(reachRouteStart).not.toHaveBeenCalled();
      expect(useNavigationStore.getState().activeLegIndex).toBe(0);

      // Still standing there: the next fix does not bring the panel (and its countdown) straight back.
      await act(async () => useNavigationStore.getState().handleFix(position(EAST[2], 0)));
      expect(screen.queryByTestId('navigation-arrival-route-start-auto')).toBeNull();

      await act(async () => useNavigationStore.getState().handleFix(position(EAST[1])));
      await act(async () => useNavigationStore.getState().handleFix(position(EAST[2], 0)));
      expect(screen.getByTestId('navigation-arrival-route-start-auto')).toHaveTextContent('navigation.arrival.route_start_auto:5');
      await act(async () => {
        jest.advanceTimersByTime(5_000);
      });
      expect(reachRouteStart).toHaveBeenCalledTimes(1);
      expect(useNavigationStore.getState()).toMatchObject({ status: 'navigating', activeLegIndex: 1 });
    } finally {
      jest.useRealTimers();
    }
  });

  it('never asks for the start of a run that already reached it', async () => {
    // SAFETY: store rows and errors with only the fields the navigation screen reads.
    useRoutesStore.setState({ activeInstance: { RouteInstanceId: 'ri-1', RoutePlanName: 'Transfer', CallId: 77, StartReachedOn: '2026-11-19T10:00:00Z' } as never });
    toRouteStops.mockResolvedValue(result({ legs: [STOP_LEG] }));
    jest.mocked(useLocalSearchParams).mockReturnValue({ instanceId: 'ri-1' });
    await wrap();
    await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
    expect(toRouteStops).toHaveBeenCalledWith(expect.objectContaining({ includeStart: false }));
  });

  it('ends the run at the route’s end: EndRoute, then the guidance and the screen', async () => {
    const endRouteInstance = jest.fn(async () => true);
    // SAFETY: store rows and errors with only the fields the navigation screen reads.
    useRoutesStore.setState({ endRouteInstance, instanceStops: [] as never });
    toRouteStops.mockResolvedValue(result({ legs: [{ RouteStopId: null, RouteInstanceStopId: null, Name: 'Station 1', DistanceMeters: 500, DurationSeconds: 60, OffsetSeconds: 60, EtaUtc: null }] }));
    jest.mocked(useLocalSearchParams).mockReturnValue({ instanceId: 'ri-1' });
    await wrap();
    await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
    await act(async () => useNavigationStore.getState().handleFix(position(END, 0)));

    await fireEvent.press(screen.getByTestId('navigation-arrival-end-route'));
    await waitFor(() => expect(endRouteInstance).toHaveBeenCalledWith('ri-1'));
    await waitFor(() => expect(useNavigationStore.getState().status).toBe('idle'));
    expect(router.back).toHaveBeenCalled();
  });

  it('does not end a session that replaced the one the route end was asked from', async () => {
    let finishEnd: ((ended: boolean) => void) | undefined;

    const endRouteInstance = jest.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finishEnd = resolve;
        })
    );

    // SAFETY: store rows with only the fields the navigation screen reads.
    useRoutesStore.setState({ endRouteInstance, instanceStops: [] as never });
    toRouteStops.mockResolvedValue(result({ legs: [{ RouteStopId: null, RouteInstanceStopId: null, Name: 'Station 1', DistanceMeters: 500, DurationSeconds: 60, OffsetSeconds: 60, EtaUtc: null }] }));
    jest.mocked(useLocalSearchParams).mockReturnValue({ instanceId: 'ri-1' });
    await wrap();
    await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
    await act(async () => useNavigationStore.getState().handleFix(position(END, 0)));
    await fireEvent.press(screen.getByTestId('navigation-arrival-end-route'));
    await waitFor(() => expect(endRouteInstance).toHaveBeenCalledWith('ri-1'));

    // The crew ends the guidance by hand and starts another session before EndRoute answers.
    await fireEvent.press(screen.getByTestId('navigation-arrival-route-end-end'));
    jest.mocked(router.back).mockClear();
    await act(async () => {
      await useNavigationStore.getState().start({ kind: 'point', latitude: END[1], longitude: END[0], name: null });
    });
    expect(useNavigationStore.getState().status).toBe('navigating');

    await act(async () => finishEnd?.(true));
    expect(useNavigationStore.getState().status).toBe('navigating');
    expect(router.back).not.toHaveBeenCalled();
  });

  it('keeps the guidance when the server refuses to end the run', async () => {
    const endRouteInstance = jest.fn(async () => {
      // SAFETY: store rows and errors with only the fields the navigation screen reads.
      useRoutesStore.setState({ actionError: { messageKey: 'errors.data.network' } as never });

      return false;
    });

    // SAFETY: store rows and errors with only the fields the navigation screen reads.
    useRoutesStore.setState({ endRouteInstance, instanceStops: [] as never });
    toRouteStops.mockResolvedValue(result({ legs: [{ RouteStopId: null, RouteInstanceStopId: null, Name: null, DistanceMeters: 500, DurationSeconds: 60, OffsetSeconds: 60, EtaUtc: null }] }));
    jest.mocked(useLocalSearchParams).mockReturnValue({ instanceId: 'ri-1' });
    await wrap();
    await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
    await act(async () => useNavigationStore.getState().handleFix(position(END, 0)));

    await fireEvent.press(screen.getByTestId('navigation-arrival-end-route'));
    await waitFor(() => expect(endRouteInstance).toHaveBeenCalled());
    expect(useNavigationStore.getState().status).toBe('arrived');
    expect(screen.getByTestId('navigation-arrival-route-end')).toBeTruthy();
  });

  // Unit's tab navigator keeps the screen mounted and swaps its params: each visit must follow what it was opened for.
  describe('kept mounted between visits', () => {
    const visit = async (rerender: Awaited<ReturnType<typeof wrap>>['rerender'], params: Record<string, string>) => {
      jest.mocked(useIsFocused).mockReturnValue(false);
      await rerender(tree());
      jest.mocked(useLocalSearchParams).mockReturnValue(params);
      jest.mocked(useIsFocused).mockReturnValue(true);
      await rerender(tree());
    };

    it('guides to the next call it is opened for, not the first', async () => {
      jest.mocked(useLocalSearchParams).mockReturnValue({ callId: '12' });
      const { rerender } = await wrap();
      await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
      await visit(rerender, { callId: '13' });
      await waitFor(() => expect(toCall).toHaveBeenLastCalledWith(expect.objectContaining({ callId: 13 })));
      expect(useNavigationStore.getState().destination).toMatchObject({ kind: 'call', callId: 13 });
    });

    it('starts again when it is opened for the call whose guidance was ended', async () => {
      jest.mocked(useLocalSearchParams).mockReturnValue({ callId: '12' });
      const { rerender } = await wrap();
      await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('navigation-trip-bar-end'));
      await visit(rerender, { callId: '12' });
      await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
      expect(toCall).toHaveBeenCalledTimes(2);
    });

    it('takes a point handed over on a later visit, and keeps guidance under way on a plain return', async () => {
      jest.mocked(useLocalSearchParams).mockReturnValue({ callId: '12' });
      const { rerender } = await wrap();
      await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
      requestPointNavigation({ latitude: END[1], longitude: END[0], name: 'Hydrant' });
      await visit(rerender, {});
      await waitFor(() => expect(toPoint).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.getByTestId('navigation-session')).toBeTruthy());
      await visit(rerender, {});
      expect(screen.getByTestId('navigation-session')).toBeTruthy();
      expect(toPoint).toHaveBeenCalledTimes(1);
      requestPointNavigation({ latitude: START[1], longitude: START[0], name: 'Hospital' });
      await visit(rerender, {});
      await waitFor(() => expect(toPoint).toHaveBeenLastCalledWith(expect.objectContaining({ latitude: START[1], longitude: START[0] })));
    });
  });
});
