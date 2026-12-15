import '../../status/__tests__/test-setup';

import { useNetInfo } from '@react-native-community/netinfo';
import { featureFlagsStore, useAuthStore } from '@resgrid/auth';
import { rangeKey, useShiftRosterStore, useShiftsStore } from '@resgrid/data';
import { useDepartmentConfigStore } from '@resgrid/features/department-config';
import { type GetConfigResultData, type RosterRangeResultData, type RosterRangeShiftDayData, type RosterSegmentResultData, RosterSegmentSource, RosterSegmentState } from '@resgrid/models';
import { emitRealtimeEvent } from '@resgrid/realtime';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React from 'react';

import { ShiftDayDetails } from '../components/shift-day-details';
import { ShiftWeekAgenda } from '../components/shift-week-agenda';
import ShiftsScreen from '../screens/shifts';
import { mockShiftActions } from './fixtures';

// 21:00 on Monday 7 December 2026 in Chicago (UTC-6): the department's today is the 7th while UTC is already on the 8th.
const NOW = new Date('2026-12-08T03:00:00Z');
const TODAY = '2026-12-07';

// A Sunday week (US English) holding the 7th: 6–12 December, read from two days before so a tour running into it is there.
const REQUEST = { start: '2026-12-04', end: '2026-12-12', shiftId: null };
const KEY = rangeKey(REQUEST);

const segment = (UserId: string, Name: string, extra: Partial<RosterSegmentResultData> = {}): RosterSegmentResultData => ({
  UserId,
  Name,
  ShiftId: '3',
  ShiftDayId: '41',
  ShiftName: 'B Shift',
  StartsOnUtc: '2026-12-08T01:00:00Z',
  EndsOnUtc: '2026-12-08T13:00:00Z',
  Hours: 12,
  Source: RosterSegmentSource.Standing,
  State: RosterSegmentState.Confirmed,
  OnDuty: true,
  OnLeave: false,
  IsHiddenMember: false,
  ...extra,
});

// B Shift 19:00 Monday → 07:00 Tuesday in Chicago: listed on the 7th, continued on the 8th.
const night: RosterRangeShiftDayData = {
  ShiftDayId: '41',
  ShiftId: '3',
  ShiftName: 'B Shift',
  ShiftCode: 'B',
  Color: '#2563EB',
  AssignmentType: 0,
  RequireApproval: false,
  StartsOnUtc: '2026-12-08T01:00:00Z',
  EndsOnUtc: '2026-12-08T13:00:00Z',
  Hours: 12,
  IsActive: true,
  Filled: false,
  OpenSlots: 2,
  CanManage: false,
  Needs: [{ GroupId: '1', GroupName: 'Station 1', CanManage: false, Roles: [{ RoleId: '7', RoleName: 'Engineer', Required: 2, Needed: 1 }] }],
  Seats: [],
  RequiredShortfall: 1,
  Segments: [segment('u1', 'Alex Night'), segment('u2', 'Cy Leave', { OnLeave: true, OnDuty: false })],
};

const range = (shiftDays: RosterRangeShiftDayData[]): RosterRangeResultData => ({
  TimeZone: 'America/Chicago',
  FromUtc: '2026-12-04T06:00:00Z',
  ToUtc: '2026-12-13T06:00:00Z',
  StaticCrewsOnDuty: false,
  SeatsIncluded: false,
  Days: [{ Date: TODAY, ShiftDays: shiftDays, StaticSegments: [] }],
});

const mockFetchRange = jest.fn(async () => null);
const onWeekChange = jest.fn();
const onOpenShiftDay = jest.fn();

const seed = (state: Partial<ReturnType<typeof useShiftRosterStore.getState>>) => useShiftRosterStore.setState(state);

const renderAgenda = () => render(<ShiftWeekAgenda anchorDate={TODAY} weekStart={0} shiftId={null} today={TODAY} onWeekChange={onWeekChange} onOpenShiftDay={onOpenShiftDay} />);

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  mockFetchRange.mockClear();
  onWeekChange.mockClear();
  onOpenShiftDay.mockClear();
  // SAFETY: the status test setup replaces useNetInfo with a jest.fn.
  (useNetInfo as jest.Mock).mockReturnValue({ isConnected: true, isInternetReachable: true });
  featureFlagsStore.setState({ flags: { 'Shifts.Workspace': { enabled: true, value: null } }, isLoaded: true });
  // SAFETY: the screens read only TimeZoneId from the department config.
  useDepartmentConfigStore.setState({ config: { TimeZoneId: 'America/Chicago' } as GetConfigResultData });
  useShiftRosterStore.setState({ availability: 'unknown', rosters: {}, ranges: {}, readAt: {}, failed: {}, loading: {}, errors: {}, fetchedAt: {}, fetchRange: mockFetchRange });
});

afterEach(async () => {
  // FlatList batches cell updates on a timer; flush it inside act before the next test.
  await act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
});

describe('ShiftWeekAgenda (SM2 multi-day calendar)', () => {
  it('reads the week from two days before, in department dates', async () => {
    await renderAgenda();

    expect(mockFetchRange).toHaveBeenCalledWith(REQUEST, { bypassCache: false });
    expect(screen.getByTestId('shift-week-loading')).toBeOnTheScreen();
  });

  it('shows a night shift on its own day and continued the next morning, with staffing, needs and the roster', async () => {
    const withHidden = { ...night, Segments: [...night.Segments, segment('u3', 'Hidden Member', { IsHiddenMember: true })] };

    seed({ ranges: { [KEY]: range([withHidden]) }, readAt: { [KEY]: NOW.getTime() } });
    await renderAgenda();

    const monday = within(screen.getByTestId('shift-week-day-2026-12-07'));
    expect(monday.getByTestId('shift-week-entry-41')).toBeOnTheScreen();
    expect(screen.getByTestId('shift-week-today-2026-12-07')).toBeOnTheScreen();
    expect(monday.getByText('shifts.week.open_slots:2')).toBeOnTheScreen();
    expect(monday.getByText('shifts.week.needs:Station 1 · Engineer 1')).toBeOnTheScreen();
    // On leave is not on the roster line (and never shows its type).
    expect(monday.getByText('Alex Night')).toBeOnTheScreen();
    expect(monday.queryByText(/Cy Leave/)).toBeNull();
    // Hidden members stay off the roster line, as on the personnel list.
    expect(monday.queryByText(/Hidden Member/)).toBeNull();

    const tuesday = within(screen.getByTestId('shift-week-day-2026-12-08'));
    expect(tuesday.getByTestId('shift-week-entry-41-continued')).toBeOnTheScreen();
    expect(tuesday.getByTestId('shift-week-continued-41')).toBeOnTheScreen();

    await fireEvent.press(monday.getByTestId('shift-week-entry-41'));
    expect(onOpenShiftDay).toHaveBeenCalledWith('41');

    await fireEvent.press(screen.getByTestId('shift-week-next'));
    expect(onWeekChange).toHaveBeenCalledWith('2026-12-13');
    await fireEvent.press(screen.getByTestId('shift-week-previous'));
    expect(onWeekChange).toHaveBeenCalledWith('2026-11-29');
  });

  it('says the week is empty only after a read that answered', async () => {
    seed({ ranges: { [KEY]: range([]) }, readAt: { [KEY]: NOW.getTime() } });
    await renderAgenda();

    expect(screen.getByTestId('shift-week-empty')).toBeOnTheScreen();
  });

  it('shows an error with a retry when the read failed and nothing was kept, never an empty week', async () => {
    // SAFETY: a DataError fixture; the agenda reads only that the key failed.
    seed({ failed: { [KEY]: { code: 'network', status: undefined, messageKey: 'errors.network' } as never } });
    await renderAgenda();

    expect(screen.getByTestId('shift-week-error')).toBeOnTheScreen();
    expect(screen.queryByTestId('shift-week-empty')).toBeNull();
    mockFetchRange.mockClear();
    await fireEvent.press(screen.getByTestId('shift-week-error-retry'));
    expect(mockFetchRange).toHaveBeenCalledWith(REQUEST, { bypassCache: true });
  });

  it('keeps the copy it read with the time when offline, and says when the server has no roster range', async () => {
    // SAFETY: the status test setup replaces useNetInfo with a jest.fn.
    (useNetInfo as jest.Mock).mockReturnValue({ isConnected: false, isInternetReachable: false });
    seed({ ranges: { [KEY]: range([night]) }, readAt: { [KEY]: NOW.getTime() - 3_600_000 } });
    const { unmount } = await renderAgenda();

    expect(screen.getByTestId('shift-week-stale')).toBeOnTheScreen();
    expect(screen.getByTestId('shift-week-entry-41')).toBeOnTheScreen();
    await unmount();

    seed({ ranges: {}, readAt: {}, availability: 'unavailable' });
    await renderAgenda();
    expect(screen.getByTestId('shift-week-unavailable')).toBeOnTheScreen();
  });

  it('reads the week again on a roster change and on a hub rejoin', async () => {
    seed({ ranges: { [KEY]: range([night]) }, readAt: { [KEY]: NOW.getTime() } });
    await renderAgenda();
    mockFetchRange.mockClear();

    await act(() => emitRealtimeEvent('shiftRosterUpdated', '41', { shiftId: 3, shiftDayId: 41, day: TODAY, change: 'assigned' }));
    await act(() => jest.runOnlyPendingTimers());
    expect(mockFetchRange).toHaveBeenCalledWith(REQUEST, { bypassCache: true });

    mockFetchRange.mockClear();
    await act(() => emitRealtimeEvent('eventingHubJoined', { hub: 'eventing', rejoin: true, at: NOW.getTime() }));
    await act(() => jest.runOnlyPendingTimers());
    expect(mockFetchRange).toHaveBeenCalledWith(REQUEST, { bypassCache: true });
  });
});

describe('Shifts screen (SM1/SM2)', () => {
  let actions: ReturnType<typeof mockShiftActions>;

  beforeEach(() => {
    actions = mockShiftActions();
    useAuthStore.setState({ userId: 'me' });
    jest.mocked(useLocalSearchParams).mockReturnValue({});
    // Focus = mount (expo-router's focus effect without a navigator).
    // SAFETY: the status test setup replaces useFocusEffect with a jest.fn.
    (useFocusEffect as jest.Mock).mockImplementation((effect: () => void | (() => void)) => React.useEffect(effect, [effect]));
  });

  it('opens the calendar on the department month and switches to the week agenda behind Shifts.Workspace', async () => {
    seed({ ranges: { [KEY]: range([night]) }, readAt: { [KEY]: NOW.getTime() } });
    await render(<ShiftsScreen initialView="calendar" />);

    // Chicago is still on 7 December: the December grid marks the 7th as today, not the device's (UTC) 8th.
    expect(actions.fetchShiftDaysForDateRange).toHaveBeenCalledWith('2026-12-01', '2026-12-31', null, undefined);
    expect(screen.getByTestId('shift-calendar-day-2026-12-07').props.accessibilityLabel).toContain('shifts.calendar_view.today_a11y');
    expect(screen.getByTestId('shift-calendar-day-2026-12-08').props.accessibilityLabel).not.toContain('shifts.calendar_view.today_a11y');

    await fireEvent.press(screen.getByTestId('shifts-calendar-mode-week'));
    expect(screen.getByTestId('shift-week-agenda')).toBeOnTheScreen();
    expect(screen.getByTestId('shift-week-entry-41')).toBeOnTheScreen();
  });

  it('has no week agenda while Shifts.Workspace is off', async () => {
    featureFlagsStore.setState({ flags: {}, isLoaded: true });
    await render(<ShiftsScreen initialView="calendar" />);

    expect(screen.queryByTestId('shifts-calendar-mode')).toBeNull();
  });

  it('asks for the sign-up window from the department date and reads the view again on a roster change', async () => {
    await render(<ShiftsScreen initialView="signup" />);
    expect(actions.fetchSignupDays).toHaveBeenCalledWith(undefined, TODAY);

    actions.fetchSignupDays.mockClear();
    await act(() => emitRealtimeEvent('shiftRosterUpdated', '', { shiftId: 3, shiftDayId: 0, day: null, change: 'shift' }));
    await act(() => jest.runOnlyPendingTimers());
    expect(actions.fetchSignupDays).toHaveBeenCalledWith({ bypassCache: true }, TODAY);
  });

  it('shows an error with a retry on Trades and On duty when their read failed, not an empty list', async () => {
    // SAFETY: DataError fixtures; the screen reads only that the slice failed.
    useShiftsStore.setState({ trades: [], openTrades: [], onDutyPersonnel: [], errors: { trades: { code: 'network', messageKey: 'errors.network' }, onDuty: { code: 'network', messageKey: 'errors.network' } } as never });
    const { unmount } = await render(<ShiftsScreen initialView="trades" />);
    expect(screen.getByTestId('shifts-error')).toBeOnTheScreen();
    await unmount();

    await render(<ShiftsScreen initialView="onduty" />);
    expect(screen.getByTestId('shifts-error')).toBeOnTheScreen();
  });
});

describe('Shift day details (SF-34)', () => {
  beforeEach(() => {
    mockShiftActions();
  });

  it('tells a failed read from a missing day', async () => {
    // SAFETY: a DataError fixture; the details read its status and message key.
    useShiftsStore.setState({ shiftDaysById: {}, loading: {}, errors: { shiftDay: { code: 'server', status: 500, messageKey: 'errors.data.server' } } as never });
    const { unmount } = await render(<ShiftDayDetails shiftDayId="77" />);
    expect(screen.getByTestId('shift-day-error')).toBeOnTheScreen();
    await unmount();

    // SAFETY: as above.
    useShiftsStore.setState({ errors: { shiftDay: { code: 'http', status: 404, messageKey: 'errors.data.not_found' } } as never });
    await render(<ShiftDayDetails shiftDayId="77" />);
    expect(screen.getByTestId('shift-day-missing')).toBeOnTheScreen();
  });
});
