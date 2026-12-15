import '../../status/__tests__/test-setup';

import { useNetInfo } from '@react-native-community/netinfo';
import { featureFlagsStore } from '@resgrid/auth';
import { type DataError, rosterKey, useShiftRosterStore } from '@resgrid/data';
import { useDepartmentConfigStore } from '@resgrid/features/department-config';
import { StatusProvider } from '@resgrid/features/status';
import { type GetConfigResultData, type RosterResultData, type RosterSegmentResultData, RosterSegmentSource, RosterSegmentState } from '@resgrid/models';
import { emitRealtimeEvent } from '@resgrid/realtime';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { splitUnitCrew, unitCrewSegments } from '../lib/unit-crew';
import UnitCrewScreen from '../screens/unit-crew-screen';

// 21:00 on Monday 7 December 2026 in Chicago (UTC-6): the department's today is the 7th, the device clock is already the 8th in UTC.
const NOW = new Date('2026-12-08T03:00:00Z');
const TODAY = '2026-12-07';
const KEY = rosterKey({ start: TODAY, end: TODAY });

const NETWORK_ERROR: DataError = { code: 'network', messageKey: 'errors.data.network' };

const NOT_FOUND: DataError = { code: 'not_found', status: 404, messageKey: 'errors.data.not_found' };

const segment = (UserId: string, StartsOnUtc: string, EndsOnUtc: string, extra: Partial<RosterSegmentResultData> = {}): RosterSegmentResultData => ({
  UserId,
  Name: `Member ${UserId}`,
  ShiftName: 'Engine crew',
  UnitId: '7',
  StartsOnUtc,
  EndsOnUtc,
  Hours: 12,
  Source: RosterSegmentSource.StaticCrew,
  State: RosterSegmentState.Confirmed,
  OnDuty: true,
  OnLeave: false,
  IsHiddenMember: false,
  ...extra,
});

// The night crew: 19:00 → 07:00 Chicago (crosses the department's midnight).
const night = segment('night', '2026-12-08T01:00:00Z', '2026-12-08T13:00:00Z');

// Comes on at 22:00 Chicago, still today in the department.
const late = segment('late', '2026-12-08T04:00:00Z', '2026-12-08T16:00:00Z', { Name: 'Late Member', State: RosterSegmentState.WaitingForApproval });

// The day crew ended at 19:00 Chicago.
const day = segment('day', '2026-12-07T13:00:00Z', '2026-12-08T01:00:00Z');

// On another unit.
const otherUnit = segment('other', '2026-12-08T01:00:00Z', '2026-12-08T13:00:00Z', { UnitId: '8' });

// A member on the roster without a unit (not a crew member).
const noUnit = segment('loose', '2026-12-08T01:00:00Z', '2026-12-08T13:00:00Z', { UnitId: null });

const roster = (Segments: RosterSegmentResultData[], extra: Partial<RosterResultData> = {}): RosterResultData => ({
  TimeZone: 'America/Chicago',
  FromUtc: '2026-12-07T06:00:00Z',
  ToUtc: '2026-12-08T06:00:00Z',
  StaticCrewsOnDuty: true,
  Segments,
  ...extra,
});

const mockFetchRoster = jest.fn(async () => null);

const renderScreen = (unitId: string | null = '7') =>
  render(
    <StatusProvider activeUnitId={unitId}>
      <UnitCrewScreen />
    </StatusProvider>
  );

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  mockFetchRoster.mockClear();
  // SAFETY: the test setup replaces useNetInfo with a jest.fn.
  (useNetInfo as jest.Mock).mockReturnValue({ isConnected: true, isInternetReachable: true });
  featureFlagsStore.setState({ flags: { 'Shifts.Workspace': { enabled: true, value: null } }, isLoaded: true });
  // SAFETY: the screens read only the department's time zone from the config.
  useDepartmentConfigStore.setState({ config: { TimeZoneId: 'America/Chicago' } as GetConfigResultData });
  useShiftRosterStore.setState({ availability: 'unknown', rosters: {}, ranges: {}, readAt: {}, failed: {}, loading: {}, errors: {}, fetchedAt: {}, fetchRoster: mockFetchRoster });
});

afterEach(async () => {
  await act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
});

describe('unit crew lib', () => {
  it("keeps only the unit's segments and splits them into on now and later today", () => {
    const crew = unitCrewSegments([night, late, day, otherUnit, noUnit], '7');

    expect(crew.map((entry) => entry.UserId)).toEqual(['night', 'late', 'day']);
    expect(unitCrewSegments([night], null)).toEqual([]);
    // Hidden members stay off the crew, as on the personnel list and Dispatch's on duty.
    expect(unitCrewSegments([night, segment('hidden', '2026-12-08T01:00:00Z', '2026-12-08T13:00:00Z', { IsHiddenMember: true })], '7').map((entry) => entry.UserId)).toEqual(['night']);

    const split = splitUnitCrew(crew, NOW.getTime());

    expect(split.onNow.map((entry) => entry.UserId)).toEqual(['night']);
    expect(split.later.map((entry) => entry.UserId)).toEqual(['late']);
  });

  it('counts a window as on from its start and off at its end (end exclusive)', () => {
    expect(splitUnitCrew([night], Date.parse(night.StartsOnUtc)).onNow).toHaveLength(1);
    expect(splitUnitCrew([night], Date.parse(night.EndsOnUtc))).toEqual({ onNow: [], later: [] });
  });
});

describe('UnitCrewScreen', () => {
  it('sends the member home while Shifts.Workspace is off', async () => {
    featureFlagsStore.setState({ flags: { 'Shifts.Workspace': { enabled: false, value: null } }, isLoaded: true });
    await renderScreen();

    expect(screen.getByTestId('redirect')).toBeTruthy();
    expect(mockFetchRoster).not.toHaveBeenCalled();
  });

  it('asks for a unit when the device has none', async () => {
    await renderScreen(null);

    expect(screen.getByTestId('unit-crew-no-unit')).toBeTruthy();
    expect(mockFetchRoster).not.toHaveBeenCalled();
  });

  it("reads the department's today (not the device's UTC date) and waits for it", async () => {
    await renderScreen();

    expect(screen.getByTestId('unit-crew-loading')).toBeTruthy();
    expect(mockFetchRoster).toHaveBeenCalledWith({ start: TODAY, end: TODAY }, undefined);
  });

  it('shows an error, never an empty crew, when the read failed with nothing kept', async () => {
    useShiftRosterStore.setState({ failed: { [KEY]: NETWORK_ERROR } });
    await renderScreen();

    expect(screen.getByTestId('unit-crew-error')).toBeTruthy();
    expect(screen.queryByTestId('unit-crew-empty')).toBeNull();
  });

  it('says so when the server has no roster read', async () => {
    useShiftRosterStore.setState({ availability: 'unavailable', failed: { [KEY]: NOT_FOUND } });
    await renderScreen();

    expect(screen.getByTestId('unit-crew-unavailable')).toBeTruthy();
  });

  it("lists who is on the unit now and later today, with the night shift's next-day end in the department's zone", async () => {
    useShiftRosterStore.setState({ rosters: { [KEY]: roster([night, late, day, otherUnit, noUnit]) }, readAt: { [KEY]: NOW.getTime() } });
    await renderScreen();

    expect(screen.getByTestId('unit-crew-on-now-heading')).toHaveTextContent('shift_roster.unit_crew.on_now:1');
    expect(screen.getByTestId('unit-crew-later-heading')).toHaveTextContent('shift_roster.unit_crew.later_today:1');
    expect(screen.getByTestId(`unit-crew-row-night-${night.StartsOnUtc}-window`)).toHaveTextContent(/7:00\sPM – 7:00\sAM shift_roster\.ends_next_day/);
    expect(screen.getByTestId(`unit-crew-row-late-${late.StartsOnUtc}-state`)).toHaveTextContent('shift_roster.state.pending');
    expect(screen.queryByTestId(`unit-crew-row-day-${day.StartsOnUtc}`)).toBeNull();
    expect(screen.queryByTestId(`unit-crew-row-other-${otherUnit.StartsOnUtc}`)).toBeNull();
    expect(screen.queryByTestId(`unit-crew-row-loose-${noUnit.StartsOnUtc}`)).toBeNull();
    expect(screen.queryByTestId('unit-crew-stale')).toBeNull();
    expect(screen.queryByTestId('unit-crew-static-not-on-duty')).toBeNull();
  });

  it('notes when unit crews do not count as on duty', async () => {
    useShiftRosterStore.setState({ rosters: { [KEY]: roster([night], { StaticCrewsOnDuty: false }) }, readAt: { [KEY]: NOW.getTime() } });
    await renderScreen();

    expect(screen.getByTestId('unit-crew-static-not-on-duty')).toBeTruthy();
  });

  it('shows the empty state when no one is on the unit today', async () => {
    useShiftRosterStore.setState({ rosters: { [KEY]: roster([otherUnit, day]) }, readAt: { [KEY]: NOW.getTime() } });
    await renderScreen();

    expect(screen.getByTestId('unit-crew-empty')).toBeTruthy();
  });

  it('keeps the last crew read with its time when the refresh failed or the device is offline', async () => {
    const readAt = Date.parse('2026-12-08T02:30:00Z');

    useShiftRosterStore.setState({ rosters: { [KEY]: roster([night]) }, readAt: { [KEY]: readAt }, failed: { [KEY]: NETWORK_ERROR } });
    const view = await renderScreen();

    expect(screen.getByTestId('unit-crew-stale')).toHaveTextContent(/shift_roster\.stale:8:30\sPM/);
    expect(screen.getByTestId(`unit-crew-row-night-${night.StartsOnUtc}`)).toBeTruthy();

    // SAFETY: the test setup replaces useNetInfo with a jest.fn.
    (useNetInfo as jest.Mock).mockReturnValue({ isConnected: false, isInternetReachable: false });
    await act(() => useShiftRosterStore.setState({ failed: {} }));
    await view.rerender(
      <StatusProvider activeUnitId="7">
        <UnitCrewScreen />
      </StatusProvider>
    );

    expect(screen.getByTestId('unit-crew-stale')).toBeTruthy();
  });

  it('reads the crew again when the roster changes', async () => {
    useShiftRosterStore.setState({ rosters: { [KEY]: roster([night]) }, readAt: { [KEY]: NOW.getTime() } });
    await renderScreen();
    mockFetchRoster.mockClear();

    await act(() => emitRealtimeEvent('shiftRosterUpdated', '41', { shiftDayId: 41 }));

    await waitFor(() => expect(mockFetchRoster).toHaveBeenCalledWith({ start: TODAY, end: TODAY }, { bypassCache: true }));
  });
});
