import '../../status/__tests__/test-setup';

import { useNetInfo } from '@react-native-community/netinfo';
import { featureFlagsStore } from '@resgrid/auth';
import { rosterKey, useShiftRosterStore } from '@resgrid/data';
import { useDepartmentConfigStore } from '@resgrid/features/department-config';
import { type GetConfigResultData, type RosterResultData, type RosterSegmentResultData, RosterSegmentSource, RosterSegmentState } from '@resgrid/models';
import { emitRealtimeEvent } from '@resgrid/realtime';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import React from 'react';
import { Dimensions } from 'react-native';

import { groupOnDutyNow, onDutyWindow, startingLaterToday } from '../lib/on-duty';
import OnDutyScreen from '../screens/on-duty-screen';

// 21:00 on Monday 7 December 2026 in Chicago (UTC-6): the department's today is the 7th while UTC (and a device there) is already on the 8th.
const NOW = new Date('2026-12-08T03:00:00Z');
const TODAY = '2026-12-07';
const KEY = rosterKey(onDutyWindow(TODAY));

const segment = (UserId: string, StartsOnUtc: string, EndsOnUtc: string, extra: Partial<RosterSegmentResultData> = {}): RosterSegmentResultData => ({
  UserId,
  Name: `Member ${UserId}`,
  ShiftId: '3',
  ShiftDayId: '41',
  ShiftName: 'B Shift',
  StartsOnUtc,
  EndsOnUtc,
  Hours: 12,
  Source: RosterSegmentSource.Standing,
  State: RosterSegmentState.Confirmed,
  OnDuty: true,
  OnLeave: false,
  IsHiddenMember: false,
  ...extra,
});

// B Shift 19:00 → 07:00 Chicago, across the department's midnight.
const night = segment('night', '2026-12-08T01:00:00Z', '2026-12-08T13:00:00Z', { Name: 'Alex Night' });
const pending = segment('pending', '2026-12-08T01:00:00Z', '2026-12-08T13:00:00Z', { Name: 'Bea Pending', Source: RosterSegmentSource.Signup, State: RosterSegmentState.WaitingForApproval, OnDuty: false });
const leave = segment('leave', '2026-12-08T01:00:00Z', '2026-12-08T13:00:00Z', { Name: 'Cy Leave', OnLeave: true, OnDuty: false });

// A static crew on Engine 1, no shift.
const crew = segment('crew', '2026-12-08T00:00:00Z', '2026-12-08T12:00:00Z', { Name: 'Dee Crew', ShiftId: null, ShiftDayId: null, ShiftName: null, WorkshiftId: 'w1', Source: RosterSegmentSource.StaticCrew });
const hidden = segment('hidden', '2026-12-08T01:00:00Z', '2026-12-08T13:00:00Z', { IsHiddenMember: true });

// Comes on at 22:00 Chicago: later today in the department.
const late = segment('late', '2026-12-08T04:00:00Z', '2026-12-08T16:00:00Z', { Name: 'Eli Late', ShiftId: '4', ShiftName: 'Relief' });

// Starts 07:00 tomorrow in Chicago: not today.
const tomorrow = segment('tomorrow', '2026-12-08T13:00:00Z', '2026-12-09T01:00:00Z');

// The day shift ended at 19:00 Chicago.
const ended = segment('ended', '2026-12-07T13:00:00Z', '2026-12-08T01:00:00Z');

const roster = (Segments: RosterSegmentResultData[]): RosterResultData => ({ TimeZone: 'America/Chicago', FromUtc: '2026-12-06T06:00:00Z', ToUtc: '2026-12-08T06:00:00Z', StaticCrewsOnDuty: true, Segments });

const mockFetchRoster = jest.fn(async () => null);

const setWindow = async (width: number, height: number) => {
  const metrics = { width, height, scale: 2, fontScale: 1 };
  await act(() => Dimensions.set({ window: metrics, screen: metrics }));
};

const seed = (state: Partial<ReturnType<typeof useShiftRosterStore.getState>>) => useShiftRosterStore.setState(state);

beforeEach(async () => {
  jest.useFakeTimers({ now: NOW });
  mockFetchRoster.mockClear();
  // SAFETY: jest.mock replaces useNetInfo with a jest.fn in this file.
  (useNetInfo as jest.Mock).mockReturnValue({ isConnected: true, isInternetReachable: true });
  featureFlagsStore.setState({ flags: { 'Shifts.Workspace': { enabled: true, value: null } }, isLoaded: true });
  // SAFETY: the screens read only TimeZoneId from the department config.
  useDepartmentConfigStore.setState({ config: { TimeZoneId: 'America/Chicago' } as GetConfigResultData });
  useShiftRosterStore.setState({ availability: 'unknown', rosters: {}, ranges: {}, readAt: {}, failed: {}, loading: {}, errors: {}, fetchedAt: {}, fetchRoster: mockFetchRoster });
  await setWindow(375, 812);
});

afterEach(async () => {
  await act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
});

describe('on duty lib', () => {
  it("reads yesterday and today in the department's zone, across a DST change", () => {
    expect(onDutyWindow('2026-03-08')).toEqual({ start: '2026-03-07', end: '2026-03-08' });
    expect(onDutyWindow('2026-11-01')).toEqual({ start: '2026-10-31', end: '2026-11-01' });
    expect(onDutyWindow('2027-01-01')).toEqual({ start: '2026-12-31', end: '2027-01-01' });
  });

  it('groups who is on now by shift or crew, leaving out hidden members, ended windows and later starts', () => {
    const groups = groupOnDutyNow([night, pending, leave, crew, hidden, late, tomorrow, ended], NOW.getTime());

    expect(groups.map((group) => group.key)).toEqual(['shift:3', 'crew:w1']);
    expect(groups[0].segments.map((entry) => entry.UserId)).toEqual(['night', 'pending', 'leave']);
    expect(groups[1]).toMatchObject({ kind: 'crew', label: null });
  });

  it("lists later starts on the department's date only (a start after local midnight is tomorrow)", () => {
    expect(startingLaterToday([night, late, tomorrow, ended, hidden], NOW.getTime(), TODAY, 'America/Chicago').map((entry) => entry.UserId)).toEqual(['late']);
  });

  it('uses the DST offset of the day itself (Chicago springs forward on 8 March 2026)', () => {
    // 14:00 CDT on 8 March. 23:30 CDT is 04:30Z on the 9th; 00:30 CDT on the 9th is 05:30Z (a fixed UTC-6 would call both the 8th).
    const now = Date.parse('2026-03-08T19:00:00Z');
    const beforeMidnight = segment('before', '2026-03-09T04:30:00Z', '2026-03-09T16:30:00Z');
    const afterMidnight = segment('after', '2026-03-09T05:30:00Z', '2026-03-09T17:30:00Z');

    expect(startingLaterToday([beforeMidnight, afterMidnight], now, '2026-03-08', 'America/Chicago').map((entry) => entry.UserId)).toEqual(['before']);
  });
});

describe('OnDutyScreen', () => {
  it('sends the member home while Shifts.Workspace is off', async () => {
    featureFlagsStore.setState({ flags: {}, isLoaded: true });
    await render(<OnDutyScreen />);

    expect(screen.getByTestId('redirect')).toBeTruthy();
    expect(mockFetchRoster).not.toHaveBeenCalled();
  });

  it("waits while the flags load, then reads yesterday and today in the department's zone (not the device's date)", async () => {
    featureFlagsStore.setState({ flags: {}, isLoaded: false });
    await render(<OnDutyScreen />);
    expect(screen.getByTestId('shifts-workspace-gate-loading')).toBeTruthy();

    await act(() => featureFlagsStore.setState({ flags: { 'Shifts.Workspace': { enabled: true, value: null } }, isLoaded: true }));
    expect(screen.getByTestId('on-duty-loading')).toBeTruthy();
    expect(mockFetchRoster).toHaveBeenCalledWith({ start: '2026-12-06', end: TODAY }, { bypassCache: false });
  });

  it('shows who is on now by shift and crew with their state, and who starts later today', async () => {
    seed({ rosters: { [KEY]: roster([night, pending, leave, crew, hidden, late, tomorrow, ended]) }, readAt: { [KEY]: NOW.getTime() } });
    await render(<OnDutyScreen />);

    expect(screen.getByTestId('on-duty-summary')).toHaveTextContent('shift_roster.on_duty.summary:2');
    expect(screen.getByTestId('on-duty-group-shift:3')).toHaveTextContent(/shift_roster\.on_duty\.group:B Shift,1/);
    expect(screen.getByTestId('on-duty-group-crew:w1')).toHaveTextContent(/shift_roster\.on_duty\.group:shift_roster\.source\.static_crew,1/);
    // The night shift ends the next morning in Chicago: its window carries the next-day mark.
    expect(screen.getByTestId(`on-duty-segment-night-${night.StartsOnUtc}`)).toHaveTextContent(/shift_roster\.ends_next_day/);
    expect(within(screen.getByTestId('on-duty-now')).getAllByTestId('on-duty-state-on')).toHaveLength(2);
    expect(screen.getByTestId('on-duty-state-pending')).toBeTruthy();
    expect(screen.getByTestId('on-duty-state-off')).toBeTruthy();
    expect(screen.queryByTestId(`on-duty-segment-hidden-${hidden.StartsOnUtc}`)).toBeNull();
    expect(screen.queryByTestId(`on-duty-segment-ended-${ended.StartsOnUtc}`)).toBeNull();
    expect(screen.getByTestId('on-duty-later')).toHaveTextContent(/Eli Late/);
    expect(screen.queryByTestId(`on-duty-segment-tomorrow-${tomorrow.StartsOnUtc}`)).toBeNull();
    expect(screen.queryByTestId('on-duty-stale')).toBeNull();
  });

  it('moves a member off "on now" when their window ends, without a new read', async () => {
    // An evening shift 18:00 → 22:00 Chicago, still the department's 7th when it ends.
    const evening = segment('evening', '2026-12-08T00:00:00Z', '2026-12-08T04:00:00Z', { ShiftId: '5', ShiftName: 'Evening' });

    seed({ rosters: { [KEY]: roster([evening, night]) }, readAt: { [KEY]: NOW.getTime() } });
    await render(<OnDutyScreen />);
    expect(screen.getByTestId('on-duty-group-shift:5')).toBeTruthy();

    // The clock is read again every minute: at 22:01 the evening shift is off the list, the night shift still on.
    await act(() => jest.advanceTimersByTime(61 * 60_000));
    expect(screen.queryByTestId('on-duty-group-shift:5')).toBeNull();
    expect(screen.getByTestId('on-duty-group-shift:3')).toBeTruthy();
    expect(mockFetchRoster).toHaveBeenCalledTimes(1);
  });

  it('shows an error (never an empty roster) when the read fails with nothing kept, and retries', async () => {
    // SAFETY: a DataError fixture; the screens read only its code and status.
    seed({ failed: { [KEY]: { code: 'network', status: null, messageKey: 'errors.network' } as never } });
    await render(<OnDutyScreen />);

    expect(screen.getByTestId('on-duty-error')).toBeTruthy();
    expect(screen.queryByTestId('on-duty-empty')).toBeNull();
    mockFetchRoster.mockClear();
    await fireEvent.press(screen.getByTestId('on-duty-error-retry'));
    expect(mockFetchRoster).toHaveBeenCalledWith({ start: '2026-12-06', end: TODAY }, { bypassCache: true });
  });

  it('keeps showing the roster it read, marked stale, when a later read fails or the device is offline', async () => {
    const readAt = Date.parse('2026-12-08T01:42:00Z');

    // SAFETY: a DataError fixture; the screens read only its code and status.
    seed({ rosters: { [KEY]: roster([night]) }, readAt: { [KEY]: readAt }, failed: { [KEY]: { code: 'network', status: null, messageKey: 'errors.network' } as never } });
    const { unmount } = await render(<OnDutyScreen />);

    expect(screen.getByTestId('on-duty-stale')).toHaveTextContent(/^shift_roster\.stale:Dec 7, 7:42/);
    expect(screen.getByTestId(`on-duty-segment-night-${night.StartsOnUtc}`)).toBeTruthy();
    await unmount();

    // SAFETY: jest.mock replaces useNetInfo with a jest.fn in this file.
    (useNetInfo as jest.Mock).mockReturnValue({ isConnected: false, isInternetReachable: false });
    seed({ failed: {} });
    await render(<OnDutyScreen />);
    expect(screen.getByTestId('on-duty-stale')).toBeTruthy();
  });

  it('shows the empty state when no one is on now or later today', async () => {
    seed({ rosters: { [KEY]: roster([ended, tomorrow]) }, readAt: { [KEY]: NOW.getTime() } });
    await render(<OnDutyScreen />);

    expect(screen.getByTestId('on-duty-empty')).toBeTruthy();
  });

  it('says the server has no roster when it answers 404', async () => {
    // SAFETY: a DataError fixture; the screens read only its code and status.
    seed({ availability: 'unavailable', failed: { [KEY]: { code: 'http', status: 404, messageKey: 'errors.not_found' } as never } });
    await render(<OnDutyScreen />);

    expect(screen.getByTestId('on-duty-unavailable')).toBeTruthy();
  });

  it('reads the roster again on a roster change, a hub rejoin and a refresh', async () => {
    seed({ rosters: { [KEY]: roster([night]) }, readAt: { [KEY]: NOW.getTime() } });
    await render(<OnDutyScreen />);
    mockFetchRoster.mockClear();

    await act(() => emitRealtimeEvent('shiftRosterUpdated', '41', { shiftId: 3, shiftDayId: 41, day: TODAY, change: 'assigned' }));
    expect(mockFetchRoster).toHaveBeenCalledWith({ start: '2026-12-06', end: TODAY }, { bypassCache: true });

    mockFetchRoster.mockClear();
    await act(() => emitRealtimeEvent('eventingHubJoined', { hub: 'eventing', rejoin: true, at: NOW.getTime() }));
    expect(mockFetchRoster).toHaveBeenCalledTimes(1);

    mockFetchRoster.mockClear();
    await fireEvent.press(screen.getByTestId('on-duty-refresh'));
    expect(mockFetchRoster).toHaveBeenCalledWith({ start: '2026-12-06', end: TODAY }, { bypassCache: true });
  });

  it('stacks the lists on a phone and lays them side by side on a tablet', async () => {
    seed({ rosters: { [KEY]: roster([night, late]) }, readAt: { [KEY]: NOW.getTime() } });
    const { unmount } = await render(<OnDutyScreen />);

    expect(screen.queryByTestId('on-duty-columns')).toBeNull();
    await unmount();

    await setWindow(1024, 768);
    await render(<OnDutyScreen />);
    expect(screen.getByTestId('on-duty-columns')).toBeTruthy();
  });
});
