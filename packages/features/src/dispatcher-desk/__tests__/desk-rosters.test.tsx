import '../../calls/__tests__/test-setup';

import { featureFlagsStore } from '@resgrid/auth';
import { type DeskActionOutcome, rangeKey, shiftRosterKey, useDispatcherDeskStore, useShiftRosterStore } from '@resgrid/data';
import { useDepartmentConfigStore } from '@resgrid/features/department-config';
import { type GetConfigResultData, type RosterRangeResultData, type RosterRangeShiftDayData, ShiftDispatcherSource, type ShiftDispatchersResultData } from '@resgrid/models';
import { emitRealtimeEvent } from '@resgrid/realtime';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import React from 'react';
import { Dimensions } from 'react-native';

import { activateVariant, setRights } from '../../calls/__tests__/test-utils';
import { assignableDispatchers, countedDispatchers, deskRosterDays, isShiftDayOver } from '../lib/desk-rosters';
import DeskRostersScreen from '../screens/desk-rosters';
import { board, member } from './desk-fixtures';

jest.mock('@resgrid/notifications', () => ({
  notificationSoundService: { play: jest.fn(async () => undefined), playForNotification: jest.fn(async () => undefined) },
  soundForDeskEvent: jest.fn((event: string) => `desk-${event}`),
  isAlertSuppressed: jest.fn(() => false),
  registerAlertSuppressor: jest.fn(() => jest.fn()),
  onPushTokenRegistered: jest.fn(() => jest.fn()),
}));

// 21:00 on Monday 7 December 2026 in Chicago (UTC-6): the department's day is the 7th, while UTC (and a device there) is on the 8th.
const NOW = new Date('2026-12-08T03:00:00Z');
const TODAY = '2026-12-07';
const KEY = rangeKey({ start: TODAY, end: TODAY });

const shiftDay = (ShiftDayId: string, ShiftId: string, ShiftName: string, StartsOnUtc: string, EndsOnUtc: string, extra: Partial<RosterRangeShiftDayData> = {}): RosterRangeShiftDayData => ({
  ShiftDayId,
  ShiftId,
  ShiftName,
  ShiftCode: null,
  Color: '#2563EB',
  AssignmentType: 0,
  RequireApproval: false,
  StartsOnUtc,
  EndsOnUtc,
  Hours: 12,
  IsActive: true,
  Filled: false,
  OpenSlots: 0,
  CanManage: true,
  Needs: [],
  Seats: null,
  RequiredShortfall: 0,
  Segments: [],
  ...extra,
});

// Night dispatch 19:00 → 07:00 Chicago; an engine shift with no dispatchers; a dispatch shift whose roster read fails; one that ended.
const nightDesk = shiftDay('44', '3', 'Night desk', '2026-12-08T01:00:00Z', '2026-12-08T13:00:00Z');
const engine = shiftDay('45', '4', 'Engine', '2026-12-08T01:00:00Z', '2026-12-08T13:00:00Z');
const failing = shiftDay('46', '5', 'Overflow desk', '2026-12-08T02:00:00Z', '2026-12-08T10:00:00Z');
const dayDesk = shiftDay('47', '6', 'Day desk', '2026-12-07T13:00:00Z', '2026-12-08T01:00:00Z');

const range = (ShiftDays: RosterRangeShiftDayData[], Date: string = TODAY): RosterRangeResultData => ({
  TimeZone: 'America/Chicago',
  FromUtc: '2026-12-07T06:00:00Z',
  ToUtc: '2026-12-08T06:00:00Z',
  StaticCrewsOnDuty: true,
  SeatsIncluded: false,
  Days: [{ Date, ShiftDays, StaticSegments: [] }],
});

const duty = (UserId: string, extra: Partial<ShiftDispatchersResultData['Dispatchers'][number]> = {}) => ({
  UserId,
  ShiftId: 3,
  ShiftDayId: 44,
  ShiftName: 'Night desk',
  ShiftColor: null,
  Day: TODAY,
  StartUtc: '2026-12-08T01:00:00Z',
  EndUtc: '2026-12-08T13:00:00Z',
  IsSupervisor: false,
  Source: ShiftDispatcherSource.Assigned,
  IsPending: false,
  OnLeave: false,
  ShiftDispatcherId: `sd-${UserId}`,
  ...extra,
});

const dispatchers = (extra: Partial<ShiftDispatchersResultData> = {}): ShiftDispatchersResultData => ({
  ShiftId: 3,
  IsEnabled: true,
  IsDispatchOnly: true,
  RequiredDispatchers: 3,
  MinimumOnDesk: 1,
  AllowSelfScheduledBreaks: true,
  BreakPlan: [],
  Dispatchers: [duty('me', { Source: ShiftDispatcherSource.Signup }), duty('u-2', { IsPending: true }), duty('u-4', { IsSupervisor: true, OnLeave: true })],
  Names: { me: 'Dana Desk', 'u-2': 'Riley Radio', 'u-4': 'Sam Super' },
  CanSignup: false,
  IsSignedUp: true,
  ...extra,
});

/** Dispatcher rosters by shift id. */
const ROSTERS = new Map<number, ShiftDispatchersResultData>([
  [3, dispatchers()],
  [4, dispatchers({ ShiftId: 4, IsEnabled: false, Dispatchers: [], Names: {} })],
  [6, dispatchers({ ShiftId: 6, Dispatchers: [duty('u-2')], CanSignup: true, IsSignedUp: false })],
]);

const ok = (): DeskActionOutcome => ({ ok: true, refusal: null, error: null, warnings: [], result: null });

const mockFetchShiftDispatchers = jest.fn(async (shiftId: number, shiftDayId?: number | null) => {
  if (shiftId === 5) {
    // SAFETY: a DataError fixture; the screens read only its code and status.
    useDispatcherDeskStore.setState((state) => ({ errors: { ...state.errors, roster: { code: 'network', status: null, messageKey: 'errors.network' } as never } }));

    return;
  }

  const roster = ROSTERS.get(shiftId);

  useDispatcherDeskStore.setState((state) => ({ errors: { ...state.errors, roster: null }, rosters: roster ? { ...state.rosters, [shiftRosterKey(shiftId, shiftDayId)]: roster } : state.rosters }));
});

const deskActions = {
  fetchDesk: jest.fn(async () => undefined),
  fetchShiftDispatchers: mockFetchShiftDispatchers,
  signupForDay: jest.fn(async () => ok()),
  withdrawFromDay: jest.fn(async () => ok()),
  assignToDay: jest.fn(async () => ok()),
  removeFromDay: jest.fn(async () => ok()),
};

const mockFetchRange = jest.fn(async (request: { start: string; end: string }) => useShiftRosterStore.getState().ranges[rangeKey(request)] ?? null);

const setWindow = async (width: number, height: number) => {
  const metrics = { width, height, scale: 2, fontScale: 1 };
  await act(() => Dimensions.set({ window: metrics, screen: metrics }));
};

const seedRange = (value: RosterRangeResultData | null, extra: Partial<ReturnType<typeof useShiftRosterStore.getState>> = {}) =>
  useShiftRosterStore.setState({ ranges: value ? { [KEY]: value } : {}, readAt: value ? { [KEY]: NOW.getTime() } : {}, ...extra });

/** Lets the range read, the one-at-a-time roster reads and an action's follow-up read settle. */
const settle = () =>
  act(async () => {
    for (let index = 0; index < 20; index += 1) await Promise.resolve();
  });

/** Renders the screen and lets the range and the one-at-a-time roster reads settle. */
const renderScreen = async () => {
  const result = await render(<DeskRostersScreen />);

  await settle();

  return result;
};

beforeEach(async () => {
  jest.useFakeTimers({ now: NOW });
  jest.clearAllMocks();
  activateVariant('dispatch');
  setRights({});
  useToastStore.setState({ toasts: [] });
  featureFlagsStore.setState({ flags: { 'Shifts.Workspace': { enabled: true, value: null } }, isLoaded: true });
  // SAFETY: the screens read only TimeZoneId from the department config.
  useDepartmentConfigStore.setState({ config: { TimeZoneId: 'America/Chicago' } as GetConfigResultData });
  useDispatcherDeskStore.setState({
    desk: board({ Me: member('me', { CanSupervise: true }), Members: [member('me'), member('u-2'), member('u-3', { Name: 'Toni Tango' })] }),
    rosters: {},
    busyKeys: [],
    unsupported: false,
    loading: {},
    errors: {},
    fetchedAt: { desk: 1 },
    ...deskActions,
  });
  useShiftRosterStore.setState({ availability: 'unknown', rosters: {}, ranges: {}, readAt: {}, failed: {}, loading: {}, errors: {}, fetchedAt: {}, fetchRange: mockFetchRange });
  seedRange(range([nightDesk, engine, failing, dayDesk]));
  await setWindow(375, 812);
});

afterEach(async () => {
  await act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
  useToastStore.getState().clearToasts();
});

describe('desk rosters lib', () => {
  it('keeps active shift days with whole-number ids, in start order', () => {
    const odd = shiftDay('x', '9', 'Odd', '2026-12-07T12:00:00Z', '2026-12-07T20:00:00Z');
    const inactive = shiftDay('48', '7', 'Inactive', '2026-12-07T12:00:00Z', '2026-12-07T20:00:00Z', { IsActive: false });

    expect(deskRosterDays(range([nightDesk, odd, inactive, dayDesk])).map((entry) => [entry.shiftId, entry.shiftDayId])).toEqual([
      [6, 47],
      [3, 44],
    ]);
    expect(deskRosterDays(null)).toEqual([]);
  });

  it('counts confirmed dispatchers not on leave, and offers only dispatchers not on the roster', () => {
    const roster = dispatchers();

    expect(countedDispatchers(roster.Dispatchers)).toBe(1);
    expect(assignableDispatchers([member('me'), member('u-2'), member('u-3')], member('me'), roster).map((entry) => entry.UserId)).toEqual(['u-3']);
  });

  it('treats a shift day as over from its end (end exclusive)', () => {
    expect(isShiftDayOver(dayDesk, Date.parse(dayDesk.EndsOnUtc))).toBe(true);
    expect(isShiftDayOver(dayDesk, Date.parse(dayDesk.EndsOnUtc) - 1)).toBe(false);
  });
});

describe('DeskRostersScreen', () => {
  it("reads the department's day (not the device's date) and shows each dispatch roster, hiding shifts without dispatchers", async () => {
    await renderScreen();

    expect(mockFetchRange).toHaveBeenCalledWith({ start: TODAY, end: TODAY }, { bypassCache: false });
    expect(mockFetchShiftDispatchers.mock.calls.map((call) => [call[0], call[1]])).toEqual([
      [6, 47],
      [4, 45],
      [3, 44],
      [5, 46],
    ]);
    expect(screen.getByTestId('desk-rosters-day')).toHaveTextContent('dispatcher_desk.rosters.day_today:Monday, December 7');
    expect(screen.getByTestId('desk-roster-44')).toBeTruthy();
    expect(screen.queryByTestId('desk-roster-45')).toBeNull();
    // One confirmed of three: the pending sign-up and the dispatcher on leave do not count.
    expect(screen.getByTestId('desk-roster-44-count')).toHaveTextContent('dispatcher_desk.rosters.count:1,3 · dispatcher_desk.rosters.below_required:2');
    expect(screen.getByTestId('desk-roster-44')).toHaveTextContent(/shift_roster\.ends_next_day/);
    expect(screen.getByTestId('desk-roster-44-off-u-4')).toBeTruthy();
    expect(screen.getByTestId('desk-roster-44-dispatcher-me')).toHaveTextContent(/Dana Desk \(dispatcher_desk\.rosters\.you\)/);
  });

  it('shows a failed roster read as an error on that shift (never hidden), and retries it', async () => {
    await renderScreen();

    expect(screen.getByTestId('desk-roster-46-failed')).toBeTruthy();
    mockFetchShiftDispatchers.mockClear();
    await fireEvent.press(screen.getByTestId('desk-roster-46-retry'));
    expect(mockFetchShiftDispatchers).toHaveBeenCalledWith(5, 46, { bypassCache: true });
  });

  it('lets the member withdraw from or sign up for a day and reads that roster again', async () => {
    await renderScreen();

    mockFetchShiftDispatchers.mockClear();
    await fireEvent.press(screen.getByTestId('desk-roster-44-withdraw'));
    await settle();
    expect(deskActions.withdrawFromDay).toHaveBeenCalledWith({ ShiftDayId: 44 });
    expect(mockFetchShiftDispatchers).toHaveBeenCalledWith(3, 44, { bypassCache: true });

    expect(screen.queryByTestId('desk-roster-47-signup')).toBeNull();
  });

  it('lets a supervisor assign a dispatcher not on the roster, and remove one after confirming', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByTestId('desk-roster-44-assign'));
    const picker = screen.getByTestId('desk-roster-44-picker');

    expect(within(picker).queryByTestId('desk-roster-44-pick-u-2')).toBeNull();
    expect(within(picker).queryByTestId('desk-roster-44-pick-me')).toBeNull();
    await fireEvent.press(within(picker).getByTestId('desk-roster-44-pick-u-3'));
    expect(deskActions.assignToDay).toHaveBeenCalledWith({ ShiftDayId: 44, UserId: 'u-3' });

    await fireEvent.press(screen.getByTestId('desk-roster-44-remove-u-2'));
    expect(screen.getByTestId('desk-roster-remove-dialog-message')).toHaveTextContent('dispatcher_desk.rosters.remove_message:Riley Radio');
    await fireEvent.press(screen.getByTestId('desk-roster-remove-dialog-confirm'));
    expect(deskActions.removeFromDay).toHaveBeenCalledWith({ ShiftDayId: 44, UserId: 'u-2' });
  });

  it('shows an ended shift without actions', async () => {
    await renderScreen();

    expect(screen.getByTestId('desk-roster-47-over')).toBeTruthy();
    expect(screen.queryByTestId('desk-roster-47-signup')).toBeNull();
    expect(screen.queryByTestId('desk-roster-47-remove-u-2')).toBeNull();
    expect(screen.queryByTestId('desk-roster-47-assign')).toBeNull();
  });

  it('hides supervisor actions from a dispatcher who cannot supervise', async () => {
    useDispatcherDeskStore.setState({ desk: board({ Me: member('me', { CanSupervise: false }) }) });
    await renderScreen();

    expect(screen.queryByTestId('desk-roster-44-assign')).toBeNull();
    expect(screen.queryByTestId('desk-roster-44-remove-u-2')).toBeNull();
    expect(screen.getByTestId('desk-roster-44-withdraw')).toBeTruthy();
  });

  it("steps days in the department's zone across the spring DST change", async () => {
    // Noon on Saturday 7 March 2026 in Chicago; clocks go forward at 02:00 on the 8th.
    jest.setSystemTime(new Date('2026-03-07T18:00:00Z'));
    seedRange(null);
    await renderScreen();

    expect(mockFetchRange).toHaveBeenLastCalledWith({ start: '2026-03-07', end: '2026-03-07' }, { bypassCache: false });
    await fireEvent.press(screen.getByTestId('desk-rosters-next'));
    expect(mockFetchRange).toHaveBeenLastCalledWith({ start: '2026-03-08', end: '2026-03-08' }, { bypassCache: false });
    expect(screen.getByTestId('desk-rosters-day')).toHaveTextContent('Sunday, March 8');
    await fireEvent.press(screen.getByTestId('desk-rosters-next'));
    expect(mockFetchRange).toHaveBeenLastCalledWith({ start: '2026-03-09', end: '2026-03-09' }, { bypassCache: false });
    await fireEvent.press(screen.getByTestId('desk-rosters-today'));
    expect(screen.getByTestId('desk-rosters-day')).toHaveTextContent('dispatcher_desk.rosters.day_today:Saturday, March 7');
    await fireEvent.press(screen.getByTestId('desk-rosters-previous'));
    expect(mockFetchRange).toHaveBeenLastCalledWith({ start: '2026-03-06', end: '2026-03-06' }, { bypassCache: false });
  });

  it('shows an error (never an empty day) when the day cannot be read and nothing is kept', async () => {
    // SAFETY: a DataError fixture; the screens read only its code and status.
    seedRange(null, { failed: { [KEY]: { code: 'network', status: null, messageKey: 'errors.network' } as never } });
    await renderScreen();

    expect(screen.getByTestId('desk-rosters-error')).toBeTruthy();
    expect(screen.queryByTestId('desk-rosters-empty')).toBeNull();
  });

  it('keeps the day it read, marked stale, when a later read fails', async () => {
    // SAFETY: a DataError fixture; the screens read only its code and status.
    seedRange(range([nightDesk]), { failed: { [KEY]: { code: 'network', status: null, messageKey: 'errors.network' } as never } });
    await renderScreen();

    expect(screen.getByTestId('desk-rosters-stale')).toBeTruthy();
    expect(screen.getByTestId('desk-roster-44')).toBeTruthy();
  });

  it('shows the empty state when no shift that day has a dispatcher roster', async () => {
    seedRange(range([engine]));
    await renderScreen();

    expect(screen.getByTestId('desk-rosters-empty')).toBeTruthy();
  });

  it('tells a member without the desk that it is for dispatchers', async () => {
    useDispatcherDeskStore.setState({ desk: board({ IsDispatcher: false }) });
    await renderScreen();

    expect(screen.getByTestId('desk-rosters-unavailable')).toBeTruthy();
    expect(mockFetchRange).not.toHaveBeenCalled();
  });

  it('reads the day again on a roster change and after a hub rejoin', async () => {
    await renderScreen();
    mockFetchRange.mockClear();

    await act(() => emitRealtimeEvent('shiftRosterUpdated', '44', { shiftId: 3, shiftDayId: 44, day: TODAY, change: 'assigned' }));
    expect(mockFetchRange).toHaveBeenCalledWith({ start: TODAY, end: TODAY }, { bypassCache: true });

    mockFetchRange.mockClear();
    await act(() => emitRealtimeEvent('eventingHubJoined', { hub: 'eventing', rejoin: true, at: NOW.getTime() }));
    expect(mockFetchRange).toHaveBeenCalledTimes(1);
  });

  it('a load that a newer one replaced credits nothing to the shift days: the newer outcome stands', async () => {
    await renderScreen();
    expect(screen.queryByTestId('desk-roster-47-failed')).toBeNull();

    // A roster change starts a load whose first read (the earliest shift day, 47) hangs, then fails after a refresh's newer load answered.
    let failLate: () => void = () => undefined;
    mockFetchShiftDispatchers.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          failLate = () => {
            // SAFETY: a DataError fixture; the screens read only its code and status.
            useDispatcherDeskStore.setState((state) => ({ errors: { ...state.errors, roster: { code: 'network', status: null, messageKey: 'errors.network' } as never } }));
            resolve();
          };
        })
    );

    // Each load reads its shift days one at a time: let every read of both loads settle.
    const settleLoads = async () => {
      for (let round = 0; round < 5; round += 1) await settle();
    };

    await act(() => emitRealtimeEvent('shiftRosterUpdated', '44', { shiftId: 3, shiftDayId: 44, day: TODAY, change: 'assigned' }));
    await settleLoads();
    await fireEvent.press(screen.getByTestId('desk-rosters-refresh'));
    await settleLoads();
    expect(screen.queryByTestId('desk-roster-47-failed')).toBeNull();

    await act(async () => failLate());
    await settleLoads();

    expect(screen.queryByTestId('desk-roster-47-failed')).toBeNull();
    expect(screen.getByTestId('desk-roster-47')).toBeTruthy();
  });

  it('lays the rosters out two to a row on a tablet', async () => {
    await setWindow(1024, 768);
    await renderScreen();

    expect(screen.getByTestId('desk-rosters-grid')).toBeTruthy();
  });

  it('waits while the flags load and asks nothing', async () => {
    featureFlagsStore.setState({ flags: {}, isLoaded: false });
    await render(<DeskRostersScreen />);

    expect(screen.getByTestId('shifts-workspace-gate-loading')).toBeTruthy();
    expect(mockFetchRange).not.toHaveBeenCalled();
  });
});
