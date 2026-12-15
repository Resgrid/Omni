import './test-setup';

import { featureFlagsStore } from '@resgrid/auth';
import { type DataError, rangeKey, useShiftRosterStore } from '@resgrid/data';
import { onDutyMemberCount } from '@resgrid/features/shift-roster';
import { type RosterRangeDayData, type RosterRangeResultData, type RosterRangeShiftDayData, type RosterSegmentResultData, RosterSegmentSource, RosterSegmentState } from '@resgrid/models';
import { emitRealtimeEvent } from '@resgrid/realtime';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { ShiftRosterWidget } from '../components/widgets/shift-roster-widget';
import { useDashboardStore } from '../hooks/use-dashboard-store';
import { useDashboardViewStore } from '../hooks/use-dashboard-view-store';
import { shiftDayMembers, shiftRosterPanel } from '../lib/shift-roster-panel';
import DashboardScreen from '../screens/dashboard';
import { setConfig, stubDataStores } from './fixtures';

// 06:00 on Tuesday 8 December 2026 in Chicago: last night's shift (listed on the 7th, its start date) is still on; the day shift is next.
const NOW = new Date('2026-12-08T12:00:00Z');
const REQUEST = { start: '2026-12-07', end: '2026-12-09' };
const KEY = rangeKey(REQUEST);

const NETWORK_ERROR: DataError = { code: 'network', messageKey: 'errors.data.network' };

const member = (UserId: string, Name: string, extra: Partial<RosterSegmentResultData> = {}): RosterSegmentResultData => ({
  UserId,
  Name,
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

const shiftDay = (ShiftDayId: string, ShiftName: string, StartsOnUtc: string, EndsOnUtc: string, extra: Partial<RosterRangeShiftDayData> = {}): RosterRangeShiftDayData => ({
  ShiftDayId,
  ShiftId: `s${ShiftDayId}`,
  ShiftName,
  Color: '#dc2626',
  AssignmentType: 0,
  RequireApproval: false,
  StartsOnUtc,
  EndsOnUtc,
  Hours: 12,
  IsActive: true,
  Filled: true,
  OpenSlots: 0,
  CanManage: false,
  Needs: [],
  RequiredShortfall: 0,
  Segments: [],
  ...extra,
});

// Monday's day shift (ended at 19:00) and night shift (19:00 → 07:00), Tuesday's day shift (07:00 → 19:00), Chicago time.
const mondayDay = shiftDay('10', 'A Days', '2026-12-07T13:00:00Z', '2026-12-08T01:00:00Z');

const mondayNight = shiftDay('11', 'B Nights', '2026-12-08T01:00:00Z', '2026-12-08T13:00:00Z', {
  Filled: false,
  OpenSlots: 1,
  Needs: [{ GroupId: 'g1', GroupName: 'Station 1', CanManage: false, Roles: [{ RoleId: 'r1', RoleName: 'Engineer', Required: 2, Needed: 1 }] }],
  Segments: [member('u2', 'Blake'), member('u1', 'Avery'), member('u1', 'Avery', { StartsOnUtc: '2026-12-08T10:00:00Z', Source: RosterSegmentSource.Holdover }), member('u3', 'Casey', { OnLeave: true, OnDuty: false })],
});

const tuesdayDay = shiftDay('12', 'A Days', '2026-12-08T13:00:00Z', '2026-12-09T01:00:00Z', { Segments: [member('u4', 'Drew')] });

const day = (Date: string, ShiftDays: RosterRangeShiftDayData[]): RosterRangeDayData => ({ Date, ShiftDays, StaticSegments: [] });

const range = (Days: RosterRangeDayData[]): RosterRangeResultData => ({ TimeZone: 'America/Chicago', FromUtc: '', ToUtc: '', StaticCrewsOnDuty: true, SeatsIncluded: false, Days });

const FULL = range([day('2026-12-07', [mondayDay, mondayNight]), day('2026-12-08', [tuesdayDay]), day('2026-12-09', [])]);

const props = { isEditMode: false, width: 600, height: 400 };

const setWorkspace = (enabled: boolean) => featureFlagsStore.setState({ flags: { 'Shifts.Workspace': { enabled, value: null } }, isLoaded: true });

let mocks: ReturnType<typeof stubDataStores>;

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  mocks = stubDataStores();
  setConfig({ TimeZoneId: 'America/Chicago' });
  setWorkspace(true);
});

afterEach(async () => {
  await act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
  featureFlagsStore.setState({ flags: {}, isLoaded: false });
});

describe('shift roster panel lib', () => {
  it("finds the shifts on now (a night shift listed on yesterday's date included) and the next one", () => {
    const panel = shiftRosterPanel(FULL.Days, NOW.getTime());

    expect(panel.current.map((entry) => entry.ShiftDayId)).toEqual(['11']);
    expect(panel.next.map((entry) => entry.ShiftDayId)).toEqual(['12']);
    expect(shiftRosterPanel(FULL.Days, Date.parse('2026-12-08T13:00:00Z')).current.map((entry) => entry.ShiftDayId)).toEqual(['12']);
    expect(shiftRosterPanel([day('2026-12-07', [{ ...mondayNight, IsActive: false }])], NOW.getTime())).toEqual({ current: [], next: [] });
  });

  it('lists each member once, in name order', () => {
    expect(shiftDayMembers(mondayNight.Segments).map((segment) => segment.UserId)).toEqual(['u1', 'u2', 'u3']);
  });

  it('leaves hidden members off the list and the on-duty count', () => {
    const segments = [...mondayNight.Segments, member('u9', 'Hidden Member', { IsHiddenMember: true })];

    expect(shiftDayMembers(segments).map((segment) => segment.UserId)).toEqual(['u1', 'u2', 'u3']);
    expect(onDutyMemberCount(segments)).toBe(2);
  });
});

describe('ShiftRosterWidget', () => {
  it('renders nothing while Shifts.Workspace is off', async () => {
    setWorkspace(false);
    useShiftRosterStore.setState({ ranges: { [KEY]: FULL } });
    await render(<ShiftRosterWidget {...props} />);

    expect(screen.queryByTestId('shift-roster-widget')).toBeNull();
  });

  it('waits for the first read, then shows an error (never an empty roster) when it failed', async () => {
    await render(<ShiftRosterWidget {...props} />);
    expect(screen.getByTestId('shift-roster-widget-loading')).toBeTruthy();

    await act(() => useShiftRosterStore.setState({ failed: { [KEY]: NETWORK_ERROR } }));
    expect(screen.getByTestId('shift-roster-widget-error')).toBeTruthy();
    expect(screen.queryByTestId('shift-roster-widget-empty')).toBeNull();
  });

  it('says so when no shift is on or coming up', async () => {
    useShiftRosterStore.setState({ ranges: { [KEY]: range([day('2026-12-07', [mondayDay]), day('2026-12-08', []), day('2026-12-09', [])]) } });
    await render(<ShiftRosterWidget {...props} />);

    expect(screen.getByTestId('shift-roster-widget-empty')).toBeTruthy();
  });

  it("shows the shift on now with its roster, open slots and needs in the department's zone, then the next shift", async () => {
    useShiftRosterStore.setState({ ranges: { [KEY]: FULL } });
    await render(<ShiftRosterWidget {...props} />);

    expect(screen.getByTestId('shift-roster-widget-day-11-window')).toHaveTextContent(/7:00\sPM – 7:00\sAM shift_roster\.ends_next_day · dashboard\.shift_roster\.on_duty_count:2/);
    expect(screen.getByTestId('shift-roster-widget-day-11-slots')).toHaveTextContent('dashboard.shift_roster.open_slots:1');
    expect(screen.getByTestId('shift-roster-widget-day-11-needs')).toHaveTextContent('dashboard.shift_roster.needs:Station 1 · Engineer 1');
    expect(screen.getByTestId('shift-roster-widget-day-11-members')).toHaveTextContent('AveryBlakeCasey (shift_roster.state.off)');
    // The next shift: its slots and times, without its roster while one is on.
    expect(screen.getByTestId('shift-roster-widget-day-12-slots')).toHaveTextContent('dashboard.shift_roster.filled');
    expect(screen.getByTestId('shift-roster-widget-day-12-window')).toHaveTextContent(/7:00\sAM – 7:00\sPM/);
    expect(screen.queryByTestId('shift-roster-widget-day-12-members')).toBeNull();
    expect(screen.queryByTestId('shift-roster-widget-day-10')).toBeNull();
    expect(screen.queryByTestId('shift-roster-widget-stale')).toBeNull();
  });

  it('keeps the last roster with the stale marker when a refresh failed', async () => {
    useShiftRosterStore.setState({ ranges: { [KEY]: FULL }, failed: { [KEY]: NETWORK_ERROR } });
    await render(<ShiftRosterWidget {...props} />);

    expect(screen.getByTestId('shift-roster-widget-stale')).toBeTruthy();
    expect(screen.getByTestId('shift-roster-widget-day-11')).toBeTruthy();
  });
});

describe('the board', () => {
  it('neither offers nor shows the panel while Shifts.Workspace is off, and reads nothing for it', async () => {
    setWorkspace(false);
    useDashboardStore.setState({ widgets: [{ id: 'w1', type: 'shift_roster', x: 0, y: 0, w: 2, h: 2 }] });
    useDashboardViewStore.setState({ showAddMenu: true });
    await render(<DashboardScreen />);

    expect(screen.queryByTestId('dashboard-widget-shift_roster')).toBeNull();
    expect(screen.queryByTestId('add-widget-shift_roster')).toBeNull();
    expect(mocks.fetchRange).not.toHaveBeenCalled();
    // The saved layout keeps it for when the flag comes back.
    expect(useDashboardStore.getState().widgets.map((widget) => widget.type)).toEqual(['shift_roster']);
  });

  it("offers the panel with the flag on, reads yesterday to tomorrow in the department's zone and stays live", async () => {
    useDashboardViewStore.setState({ showAddMenu: true });
    await render(<DashboardScreen />);

    await fireEvent.press(screen.getByTestId('add-widget-shift_roster'));
    expect(await screen.findByTestId('shift-roster-widget')).toBeTruthy();
    expect(mocks.fetchRange).toHaveBeenCalledWith(REQUEST, undefined);

    mocks.fetchRange.mockClear();
    await act(() => emitRealtimeEvent('shiftRosterUpdated', '11', { shiftDayId: 11 }));
    await waitFor(() => expect(mocks.fetchRange).toHaveBeenCalledWith(REQUEST, { bypassCache: true }));
  });
});
