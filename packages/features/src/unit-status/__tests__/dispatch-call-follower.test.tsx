import './test-setup';

import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { RouteInstanceStatus, type StartCallRouteResult, useCallDetailStore, useCallsStore, useRoutesStore, useUnitsStore, useUnitStatusStore } from '@resgrid/data';
import { setFollowDispatchPreference } from '@resgrid/features/settings/lib/preferences';
import { onActiveCallChanged, resetActiveCallEventsForTests, StatusProvider, useStatusContext } from '@resgrid/features/status';
import { CallResultData, type RouteInstanceResultData, UnitInfoResultData } from '@resgrid/models';
import { announcePushReceived, resetPushReceivedListenersForTests } from '@resgrid/notifications';
import { emitRealtimeEvent } from '@resgrid/realtime';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import React, { useState, useSyncExternalStore } from 'react';
import { Text } from 'react-native';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import { CallRouteLauncher } from '../components/call-route-launcher';
import { DispatchCallFollower } from '../components/dispatch-call-follower';
import { followedDispatchCall, isDispatchPush, normalizeServerCallId } from '../lib/dispatch-follow';
import { activateUnitVariant } from './test-helpers';

/**
 * Unit: the call the unit is dispatched to becomes its active call (the server's `UnitInfo.ActiveCallId`), read again on
 * the moments a dispatch shows up while the app is open — a status or call ping, a dispatch push in the foreground — and
 * set only when the server's answer changes, so a call the crew picked stays until the next dispatch. It is set as the
 * crew's own pick is, so a call with a pre-defined route starts the unit's run and opens navigation through its stops.
 */

jest.mock('@resgrid/features/navigation/hooks/use-in-app-navigation', () => ({ useInAppNavigationAvailable: () => true }));

// Settings' device preferences load @resgrid/core's index (analytics, Sentry); the follower reads only its switch. The
// stored value and its default are covered with the other preferences (settings/__tests__/navigation-and-preferences).
const mockFollow = { enabled: true, version: 0, listeners: new Set<() => void>() };

function mockSubscribeFollow(listener: () => void): () => void {
  mockFollow.listeners.add(listener);

  return () => {
    mockFollow.listeners.delete(listener);
  };
}

const mockFollowVersion = (): number => mockFollow.version;

const mockPreferenceHooks = {
  /** Re-renders the follower when the switch changes, as Settings' preference version does. */
  usePreferencesVersion: (): number => useSyncExternalStore(mockSubscribeFollow, mockFollowVersion, mockFollowVersion),
};

jest.mock('@resgrid/features/settings/lib/preferences', () => ({
  getFollowDispatchPreference: () => mockFollow.enabled,
  setFollowDispatchPreference: (enabled: boolean) => {
    mockFollow.enabled = enabled;
    mockFollow.version += 1;
    mockFollow.listeners.forEach((listener) => listener());
  },
  usePreferencesVersion: () => mockPreferenceHooks.usePreferencesVersion(),
}));

/** What the server answers for unit 10, and whether its next read fails. */
interface ServerAnswer {
  activeCallId: string | null;
  fail: boolean;
}

const mockServer: ServerAnswer = { activeCallId: null, fail: false };
let reads = 0;

const fetchUnitInfos = jest.fn(async () => {
  reads += 1;

  if (mockServer.fail) {
    // SAFETY: the slice error carries only the fields the follower reads (it checks for one).
    useUnitsStore.setState((state) => ({ errors: { ...state.errors, unitInfos: { code: 'network', messageKey: 'errors.data.network' } as never } }));

    return;
  }

  useUnitsStore.setState((state) => ({
    unitInfos: [Object.assign(new UnitInfoResultData(), { UnitId: '10', Name: 'Engine 10', ActiveCallId: mockServer.activeCallId })],
    errors: { ...state.errors, unitInfos: null },
    fetchedAt: { ...state.fetchedAt, unitInfos: reads },
  }));
});

const fetchCurrentStatus = jest.fn(async () => undefined);
const fetchCalls = jest.fn(async () => undefined);

const call = (CallId: string, Name: string, overrides: Partial<CallResultData> = {}): CallResultData => Object.assign(new CallResultData(), { CallId, Name, Number: `C-${CallId}`, Priority: 1, State: 0, ...overrides });

/** The unit's run of call 43's route, as StartCallRoute answers it. */
const run: RouteInstanceResultData = {
  RouteInstanceId: 'ri-43',
  RoutePlanId: 'p1',
  RoutePlanName: 'Transfer run',
  UnitId: 10,
  Status: RouteInstanceStatus.InProgress,
  ActualStartOn: '2026-12-21T10:00:00Z',
  ActualEndOn: null,
  StopsCompleted: 0,
  StopsTotal: 3,
  TotalDistanceMeters: null,
  TotalDurationSeconds: null,
  Notes: null,
  AddedOn: '2026-12-21T10:00:00Z',
  CallId: 43,
  StartReachedOn: null,
};

const startCallRoute = jest.fn(async (): Promise<StartCallRouteResult> => ({ status: 'started', instance: run }));
const fetchActiveRoute = jest.fn(async () => undefined);

/** The shell's active call, held in state as the app shell holds it, shown so tests can read it. */
const Shell: React.FC<{ activeCallId?: string | null; unitId?: string | null }> = ({ activeCallId: initial = null, unitId = '10' }) => {
  const [activeCallId, setActiveCallId] = useState<string | null>(initial);

  return (
    <StatusProvider activeUnitId={unitId} activeCallId={activeCallId} onActiveCallChange={setActiveCallId}>
      <CallRouteLauncher />
      <DispatchCallFollower />
      <ActiveCallProbe />
    </StatusProvider>
  );
};

const ActiveCallProbe: React.FC = () => {
  const { activeCallId, onActiveCallChange } = useStatusContext();

  return (
    <Text testID="active-call" onPress={() => onActiveCallChange?.('77')}>
      {activeCallId ?? 'none'}
    </Text>
  );
};

const activeCall = (): string => String(screen.getByTestId('active-call').props.children);

const lastToast = () => useToastStore.getState().toasts.at(-1);

/** Lets the follower's refresh (its reads, then the calls list) settle. */
const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

let announced: string[];
let stopAnnounced: () => void;

beforeEach(() => {
  activateUnitVariant();
  resetActiveCallEventsForTests();
  resetPushReceivedListenersForTests();
  mockFollow.enabled = true;
  mockServer.activeCallId = null;
  mockServer.fail = false;
  reads = 0;
  [fetchUnitInfos, fetchCurrentStatus, fetchCalls, startCallRoute, fetchActiveRoute].forEach((fn) => fn.mockClear());
  jest.mocked(router.push).mockClear();
  useToastStore.getState().clearToasts();
  useUnitsStore.setState({ unitInfos: [], errors: {}, fetchedAt: {}, fetchUnitInfos });
  useUnitStatusStore.setState({ currentStatusByUnit: {}, fetchCurrentStatus });
  useCallsStore.setState({
    calls: [call('41', 'Structure fire'), call('42', 'Medical aid'), call('43', 'Patient transfer', { RoutePlanId: 'p1', RoutePlanName: 'Transfer run' })],
    callPriorities: [],
    loading: {},
    errors: {},
    fetchCalls,
  });
  useCallDetailStore.setState({ details: {}, fetchCallDetail: jest.fn(async () => undefined) });
  useRoutesStore.setState({ activeInstance: null, instanceStops: [], callRoutePlans: [], actionError: null, startCallRoute, fetchActiveRoute });
  announced = [];
  stopAnnounced = onActiveCallChanged((callId) => announced.push(callId));
});

afterEach(() => {
  stopAnnounced();
  resetActiveVariantForTests();
});

describe('which call to follow', () => {
  it('fills an empty active call from the first answer and leaves a chosen one alone', () => {
    expect(followedDispatchCall({ previous: undefined, next: '41', activeCallId: null })).toBe('41');
    expect(followedDispatchCall({ previous: undefined, next: '41', activeCallId: '9' })).toBeNull();
  });

  it('follows a new answer, never the same answer read again', () => {
    expect(followedDispatchCall({ previous: '41', next: '42', activeCallId: '41' })).toBe('42');
    expect(followedDispatchCall({ previous: null, next: '42', activeCallId: '9' })).toBe('42');
    expect(followedDispatchCall({ previous: '41', next: '41', activeCallId: '9' })).toBeNull();
    expect(followedDispatchCall({ previous: '41', next: '41', activeCallId: null })).toBeNull();
  });

  it('changes nothing when the server has no working call or it is already active', () => {
    expect(followedDispatchCall({ previous: '41', next: null, activeCallId: '41' })).toBeNull();
    expect(followedDispatchCall({ previous: null, next: '41', activeCallId: '41' })).toBeNull();
  });

  it('reads the server id as a clean string', () => {
    expect(normalizeServerCallId(null)).toBeNull();
    expect(normalizeServerCallId(undefined)).toBeNull();
    expect(normalizeServerCallId('')).toBeNull();
    expect(normalizeServerCallId(' 0 ')).toBeNull();
    expect(normalizeServerCallId(41)).toBe('41');
    expect(normalizeServerCallId(' 41 ')).toBe('41');
  });

  it('treats a call dispatch push as one, not a closed call or another kind', () => {
    expect(isDispatchPush('C41')).toBe(true);
    expect(isDispatchPush('NC:41')).toBe(false);
    expect(isDispatchPush('M12')).toBe(false);
    expect(isDispatchPush('')).toBe(false);
    expect(isDispatchPush(null)).toBe(false);
  });
});

describe('the dispatch follower', () => {
  it('makes the call the unit was dispatched to while the app was closed its active call', async () => {
    mockServer.activeCallId = '41';
    await render(<Shell />);

    await waitFor(() => expect(activeCall()).toBe('41'));
    expect(fetchUnitInfos).toHaveBeenCalledWith({ bypassCache: true });
    expect(fetchCurrentStatus).toHaveBeenCalledWith('10', { bypassCache: true });
    await waitFor(() => expect(lastToast()).toMatchObject({ type: 'info', message: 'unit_status.dispatch_active_call_set:Structure fire' }));
    // Announced like the crew's own pick; a call without a route starts nothing.
    expect(announced).toEqual(['41']);
    expect(startCallRoute).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('starts the route of a dispatched call that has one and opens navigation through its stops', async () => {
    await render(<Shell />);
    await settle();

    mockServer.activeCallId = '43';
    await act(async () => emitRealtimeEvent('unitStatusUpdated', '10'));

    await waitFor(() => expect(activeCall()).toBe('43'));
    await waitFor(() => expect(startCallRoute).toHaveBeenCalledWith('43', '10'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/navigate?instanceId=ri-43'));
  });

  it('starts no route for a call the crew already has active when the app opens', async () => {
    mockServer.activeCallId = '43';
    await render(<Shell activeCallId="9" />);
    await settle();

    expect(activeCall()).toBe('9');
    expect(startCallRoute).not.toHaveBeenCalled();
  });

  it('leaves a call the crew already has active when the app opens', async () => {
    mockServer.activeCallId = '41';
    await render(<Shell activeCallId="9" />);
    await settle();

    expect(fetchUnitInfos).toHaveBeenCalled();
    expect(activeCall()).toBe('9');
    expect(lastToast()).toBeUndefined();
  });

  it('follows a dispatch that a status ping brings, and keeps the console status current', async () => {
    await render(<Shell />);
    await settle();
    expect(activeCall()).toBe('none');

    mockServer.activeCallId = '42';
    fetchCurrentStatus.mockClear();
    await act(async () => emitRealtimeEvent('unitStatusUpdated', '10'));

    await waitFor(() => expect(activeCall()).toBe('42'));
    expect(fetchCurrentStatus).toHaveBeenCalledWith('10', { bypassCache: true });
    await waitFor(() => expect(lastToast()?.message).toBe('unit_status.dispatch_active_call_set:Medical aid'));
  });

  it('ignores a status ping for another unit', async () => {
    await render(<Shell />);
    await settle();
    fetchUnitInfos.mockClear();

    await act(async () => emitRealtimeEvent('unitStatusUpdated', '11'));
    await settle();
    expect(fetchUnitInfos).not.toHaveBeenCalled();
  });

  it('follows a dispatch push received with the app open, not a closed-call push', async () => {
    await render(<Shell />);
    await settle();
    fetchUnitInfos.mockClear();

    await act(async () => announcePushReceived({ eventCode: 'NC:41', data: {} }));
    await settle();
    expect(fetchUnitInfos).not.toHaveBeenCalled();

    mockServer.activeCallId = '41';
    await act(async () => announcePushReceived({ eventCode: 'C41', data: {}, title: 'Structure fire' }));
    await waitFor(() => expect(activeCall()).toBe('41'));
  });

  it('keeps a call the crew picked until the unit is dispatched again', async () => {
    mockServer.activeCallId = '41';
    await render(<Shell />);
    await waitFor(() => expect(activeCall()).toBe('41'));

    // The crew picks another call; the server still answers 41.
    await fireEvent.press(screen.getByTestId('active-call'));
    expect(activeCall()).toBe('77');
    await act(async () => emitRealtimeEvent('callsUpdated', null));
    await settle();
    expect(activeCall()).toBe('77');

    // Dispatched to a new call: that one becomes active.
    mockServer.activeCallId = '42';
    await act(async () => emitRealtimeEvent('callAdded', '42'));
    await waitFor(() => expect(activeCall()).toBe('42'));
  });

  it('names the call it could not find yet in general terms', async () => {
    mockServer.activeCallId = '55';
    await render(<Shell />);

    await waitFor(() => expect(activeCall()).toBe('55'));
    expect(fetchCalls).toHaveBeenCalledWith({ bypassCache: true });
    await waitFor(() => expect(lastToast()?.message).toBe('unit_status.dispatch_active_call_set_unnamed'));
  });

  it('says nothing about the earlier unit once the unit is gone', async () => {
    let finishCalls: () => void = () => undefined;

    fetchCalls.mockImplementationOnce(
      () =>
        new Promise<undefined>((resolve) => {
          finishCalls = () => resolve(undefined);
        })
    );
    mockServer.activeCallId = '41';
    const view = await render(<Shell />);

    await waitFor(() => expect(activeCall()).toBe('41'));
    await waitFor(() => expect(fetchCalls).toHaveBeenCalled());
    await view.unmount();
    finishCalls();
    await settle();

    expect(lastToast()).toBeUndefined();
  });

  it('never acts on a failed read', async () => {
    mockServer.activeCallId = '41';
    mockServer.fail = true;
    // A list left over from the last session names a call the server may no longer answer.
    useUnitsStore.setState({ unitInfos: [Object.assign(new UnitInfoResultData(), { UnitId: '10', ActiveCallId: '41' })], fetchedAt: { unitInfos: 0 } });
    await render(<Shell />);
    await settle();

    expect(fetchUnitInfos).toHaveBeenCalled();
    expect(activeCall()).toBe('none');
  });

  it('does not follow while turned off in Settings, and catches up when turned back on', async () => {
    setFollowDispatchPreference(false);
    mockServer.activeCallId = '41';
    await render(<Shell />);
    await settle();

    // Still refreshes the console's status and call; only the active call stays.
    expect(fetchCurrentStatus).toHaveBeenCalledWith('10', { bypassCache: true });
    expect(activeCall()).toBe('none');

    await act(async () => setFollowDispatchPreference(true));
    await waitFor(() => expect(activeCall()).toBe('41'));
  });

  it('is inert without a chosen unit', async () => {
    mockServer.activeCallId = '41';
    await render(<Shell unitId={null} />);
    await settle();

    expect(fetchUnitInfos).not.toHaveBeenCalled();
    expect(activeCall()).toBe('none');
  });

  it('is inert where the device reports status for a person, not a unit', async () => {
    resetActiveVariantForTests();
    setActiveVariant(parseVariantManifest(responderManifest));
    mockServer.activeCallId = '41';
    await render(<Shell />);
    await settle();

    expect(fetchUnitInfos).not.toHaveBeenCalled();
    expect(activeCall()).toBe('none');
  });
});
