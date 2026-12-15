// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { featureFlagsStore, useAuthStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { useRotationsStore, useShiftsStore } from '@resgrid/data';
import type { PositionFillData, ReliefDayData, RotationAccessResultData, RotationCrewData, SeatSuggestionData, ShiftDayPositionsData, ShiftRotationDetailData } from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import commonEnglish from '../../../../i18n/src/translations/common/en.json';
import { makeDay, mockShiftActions } from '../../shifts/__tests__/fixtures';
import ShiftDayScreen from '../../shifts/screens/shift-day';
import { ShiftDaySeats } from '../components/shift-day-seats';
import { rotationsVisibility } from '../hooks/use-rotations-visibility';
import strings from '../i18n.en.json';
import {
  addRotationDays,
  crewDuty,
  crewDutyAction,
  crewDutyKey,
  crewForShift,
  crewNextWorkDay,
  crewSubtitle,
  formatMinuteOfDay,
  formatRotationDate,
  isShortSeat,
  myReliefDays,
  orderPositions,
  positionHours,
  reliefShiftIds,
  reliefTimeOffTypeNames,
  rotationErrorKey,
  rotationToday,
  seatKind,
  seatSuggestions,
} from '../lib/rotation-format';
import { rotationRoutes } from '../routes';
import CrewsScreen from '../screens/crews';

const FLAGS = { 'Shifts.Rotations': { enabled: true } };

const access = (overrides: Partial<RotationAccessResultData> = {}): RotationAccessResultData => ({ Enabled: true, CanManageDepartment: false, CanManage: false, LockedToGroup: false, ...overrides });

const crew = (overrides: Partial<RotationCrewData> = {}): RotationCrewData => ({
  Crew: 'A',
  ShiftId: 7,
  ShiftName: 'Station 1',
  PatternName: '24/48',
  WorksToday: true,
  OnDutyNow: true,
  NextWorkDay: '2026-12-07',
  MemberCount: 6,
  ...overrides,
});

const fill = (id: number, overrides: Partial<PositionFillData> = {}): PositionFillData => ({
  Position: { ShiftPositionId: id, ShiftId: 7, Name: `Seat ${id}`, RequiredRoleId: 3, MinimumCount: 1, IsRequired: true, QualificationMode: 0, SortOrder: id },
  RoleName: 'Captain',
  Active: true,
  Shortfall: 0,
  Seats: [],
  BlockedCount: 0,
  ...overrides,
});

const seatsDay = (overrides: Partial<ShiftDayPositionsData> = {}): ShiftDayPositionsData => ({
  ShiftId: 7,
  ShiftDayId: 812,
  RequiredShortfall: 1,
  Positions: [
    fill(1, {
      Position: { ...fill(1).Position, Name: 'Officer' },
      Seats: [{ UserId: 'user-a', Name: 'Alex Crew', Acting: true, ViaRoleName: 'Lieutenant', QualificationWarning: false }],
    }),
    fill(2, {
      Position: { ...fill(2).Position, Name: 'Driver', IsRequired: true, QualificationMode: 1 },
      RoleName: 'Engineer',
      Shortfall: 1,
      BlockedCount: 2,
      Seats: [],
    }),
    fill(3, {
      Position: { ...fill(3).Position, Name: 'Firefighter', IsRequired: false, ActiveFromMinute: 420, ActiveToMinute: 1140 },
      RoleName: 'Firefighter',
      Active: false,
      Seats: [
        { UserId: 'me', Name: 'Me Myself', Acting: false, ViaRoleName: 'Engineer', QualificationWarning: true },
        { UserId: 'user-c', Name: 'Casey Hose', Acting: false, ViaRoleName: 'Firefighter', QualificationWarning: false },
      ],
    }),
  ],
  ...overrides,
});

const relief = (id: number, overrides: Partial<ReliefDayData> = {}): ReliefDayData => ({
  ShiftReliefDayId: id,
  ReliefRuleId: 2,
  ShiftId: 7,
  UserId: 'me',
  Name: 'Me Myself',
  Day: '2099-01-10',
  Cancelled: false,
  ...overrides,
});

const store = {
  fetchAccess: jest.fn(async () => null),
  fetchCrews: jest.fn(async () => null),
  fetchDayPositions: jest.fn(async (_shiftDayId: string) => null),
  fetchDaySuggestions: jest.fn(async (_shiftDayId: string) => null),
  fetchReliefDays: jest.fn(async (_range: { from: string; to: string }): Promise<ReliefDayData[] | null> => null),
  fetchShiftRotation: jest.fn(async (_shiftId: number) => null),
  overrideSeat: jest.fn(async (_input: { ShiftDayId: number; ShiftPositionId: number; UserId: string }) => ({ success: true, error: null, id: 44 })),
  removeSeatOverride: jest.fn(async (_shiftDayId: number, _overrideId: number): Promise<{ success: boolean; error: 'not_found' | null; id: number | null }> => ({ success: true, error: null, id: 44 })),
};

const suggestion = (overrides: Partial<SeatSuggestionData> = {}): SeatSuggestionData => ({
  Kind: 1,
  UserId: 'user-x',
  Name: 'Xavi Standby',
  ViaRoleName: 'Engineer',
  Acting: false,
  QualificationWarning: false,
  StandBy: true,
  BackfillOnDuty: false,
  ...overrides,
});

const shiftRotation = (overrides: Partial<ShiftRotationDetailData> = {}): ShiftRotationDetailData => ({
  Rotation: null,
  Exceptions: [],
  ReliefRules: [{ ReliefRuleId: 2, ShiftId: 7, Name: 'Kelly', EveryNthTour: 3, TimeOffTypeId: 4, TimeOffTypeName: 'Kelly day', IsActive: true }],
  CanManage: false,
  ...overrides,
});

const toasts = () => useToastStore.getState().toasts.map((toast) => `${toast.type}:${toast.message}`);

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  featureFlagsStore.setState({ flags: FLAGS, isLoaded: true });
  useAuthStore.setState({ userId: 'me' });
  useRotationsStore.setState({
    ...store,
    availability: 'available',
    access: access(),
    crews: [crew(), crew({ Crew: 'B', WorksToday: true, OnDutyNow: false }), crew({ Crew: 'C', WorksToday: false, OnDutyNow: false, NextWorkDay: '2099-01-09', MemberCount: 5 })],
    positionsByDayId: {},
    missingDayIds: {},
    suggestionsByDayId: {},
    shiftRotationsById: {},
    reliefDays: [relief(1), relief(2, { UserId: 'user-b', Name: 'Sam Lead' }), relief(3, { Day: '2099-02-01', Cancelled: true }), relief(4, { Day: '2000-01-01' })],
    reliefRange: null,
    loading: {},
    errors: {},
  });
});

describe('rotations lib', () => {
  it('reads where a crew stands and what to say about it', () => {
    expect(crewDuty({ OnDutyNow: true, WorksToday: true })).toBe('on_duty');
    expect(crewDuty({ OnDutyNow: false, WorksToday: true })).toBe('works_today');
    expect(crewDuty({ OnDutyNow: false, WorksToday: false })).toBe('off');
    expect(crewDutyKey('works_today')).toBe('rotations.duty.works_today');
    expect(crewDutyAction('on_duty')).toBe('success');
    expect(crewDutyAction('off')).toBe('muted');
    expect(crewNextWorkDay(crew())).toBeNull();
    expect(crewNextWorkDay(crew({ WorksToday: false, OnDutyNow: false, NextWorkDay: '2026-12-09' }))).toBe('2026-12-09');
    expect(crewNextWorkDay(crew({ WorksToday: false, OnDutyNow: false, NextWorkDay: null }))).toBeNull();
    expect(crewSubtitle(crew())).toBe('Station 1 · 24/48');
    expect(crewSubtitle(crew({ PatternName: ' ' }))).toBe('Station 1');
  });

  it('works in department-local dates and shift-day minutes', () => {
    expect(rotationToday('UTC', new Date('2026-12-07T23:30:00Z'))).toBe('2026-12-07');
    expect(addRotationDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addRotationDays('soon', 1)).toBe('soon');
    expect(formatRotationDate('2026-12-07', 'en-US')).toBe('Mon, Dec 7, 2026');
    expect(formatRotationDate('soon', 'en-US')).toBe('');
    expect(formatMinuteOfDay(420, 'en-US')).toBe('7:00 AM');
    expect(formatMinuteOfDay(1440, 'en-US')).toBe('');
    expect(positionHours({ ActiveFromMinute: 420, ActiveToMinute: 1140 }, 'en-US')).toEqual({ from: '7:00 AM', to: '7:00 PM' });
    expect(positionHours({ ActiveFromMinute: null, ActiveToMinute: null })).toBeNull();
  });

  it('tells acting, covering and own-role seats apart', () => {
    expect(seatKind({ Acting: true, ViaRoleName: 'Lieutenant' }, { RoleName: 'Captain' })).toBe('acting');
    expect(seatKind({ Acting: false, ViaRoleName: 'Engineer' }, { RoleName: 'Firefighter' })).toBe('covering');
    expect(seatKind({ Acting: false, ViaRoleName: 'firefighter' }, { RoleName: 'Firefighter' })).toBe('holder');
    // A seat with no required role takes anyone in their own role.
    expect(seatKind({ Acting: false, ViaRoleName: 'Engineer' }, { RoleName: null })).toBe('holder');
    expect(orderPositions([fill(3), fill(1), fill(2)]).map((row) => row.Position.ShiftPositionId)).toEqual([1, 2, 3]);
  });

  it('lists only the member’s own relief days from today, soonest first', () => {
    const days = [relief(1, { Day: '2026-12-20' }), relief(2, { UserId: 'other' }), relief(3, { Day: '2026-12-10', Cancelled: true }), relief(4, { Day: '2026-12-01' })];
    expect(myReliefDays(days, 'ME', '2026-12-07').map((day) => day.ShiftReliefDayId)).toEqual([3, 1]);
    expect(myReliefDays(days, null, '2026-12-07')).toEqual([]);
    expect(myReliefDays(null, 'me', '2026-12-07')).toEqual([]);
  });

  it('builds the crews route', () => {
    expect(rotationRoutes.crews()).toBe('/shifts/crews');
  });

  it('finds a shift’s crew, the short seats and their suggestions, the relief types and the seat error messages', () => {
    const crews = [crew(), crew({ Crew: 'B', ShiftId: 8 })];
    expect(crewForShift(crews, '8')?.Crew).toBe('B');
    expect(crewForShift(crews, 9)).toBeNull();
    expect(crewForShift(null, 7)).toBeNull();
    expect(crewForShift(crews, 'guid')).toBeNull();

    expect(isShortSeat({ Active: true, Shortfall: 1 })).toBe(true);
    expect(isShortSeat({ Active: false, Shortfall: 1 })).toBe(false);
    expect(isShortSeat({ Active: true, Shortfall: 0 })).toBe(false);

    const suggested = seatsDay({ Positions: [fill(2, { Suggestions: [suggestion({ Kind: 0, UserId: 'up' }), suggestion({ UserId: 'in-1' }), suggestion({ UserId: 'in-2', StandBy: false })] })] });
    const groups = seatSuggestions(suggested, 2);
    expect(groups.moveUps.map((item) => item.UserId)).toEqual(['up']);
    // The server's order stands (stand-by first).
    expect(groups.backfills.map((item) => item.UserId)).toEqual(['in-1', 'in-2']);
    expect(seatSuggestions(suggested, 5)).toEqual({ moveUps: [], backfills: [] });
    expect(seatSuggestions(null, 2)).toEqual({ moveUps: [], backfills: [] });

    expect(reliefShiftIds([relief(1), relief(2), relief(3, { ShiftId: 9 })])).toEqual([7, 9]);
    const types = reliefTimeOffTypeNames({ '7': shiftRotation(), '9': shiftRotation({ ReliefRules: [{ ReliefRuleId: 5, ShiftId: 9, EveryNthTour: 2, TimeOffTypeName: ' ', IsActive: true }] }) });
    expect([...types.entries()]).toEqual([[2, 'Kelly day']]);

    expect(rotationErrorKey('not_blocked')).toBe('rotations.errors.not_blocked');
    expect(rotationErrorKey('disabled')).toBe('rotations.errors.unavailable');
    expect(rotationErrorKey('invalid_grid')).toBe('rotations.errors.unknown');
    expect(rotationErrorKey(null)).toBe('rotations.errors.unknown');
  });

  it('has every string it names, in the shared English translations too', () => {
    const prefixed = (prefix: string, values: Readonly<Record<string, string>>): Record<string, string> => Object.fromEntries(Object.entries(values).map(([key, value]) => [`${prefix}${key}`, value]));
    const { duty, relief, seats, suggestions, errors, ...top } = commonEnglish.rotations;

    for (const state of ['on_duty', 'works_today', 'off'] as const) expect(Object.keys(strings)).toContain(crewDutyKey(state));

    for (const code of ['not_allowed', 'not_found', 'not_blocked', 'network', 'unavailable', 'unknown', 'invalid_grid'] as const) expect(Object.keys(strings)).toContain(rotationErrorKey(code));
    expect({
      ...prefixed('rotations.', top),
      ...prefixed('rotations.duty.', duty),
      ...prefixed('rotations.relief.', relief),
      ...prefixed('rotations.seats.', seats),
      ...prefixed('rotations.suggestions.', suggestions),
      ...prefixed('rotations.errors.', errors),
    }).toEqual(strings);
  });
});

describe('rotations gating', () => {
  it('decides visibility from the Shifts module, the flag and the access answer', () => {
    const base = { hasModule: true, flags: 'enabled' as const, availability: 'available' as const };
    expect(rotationsVisibility(base)).toBe('visible');
    expect(rotationsVisibility({ ...base, hasModule: false })).toBe('hidden');
    expect(rotationsVisibility({ ...base, flags: 'disabled' })).toBe('hidden');
    expect(rotationsVisibility({ ...base, flags: 'unknown' })).toBe('loading');
    expect(rotationsVisibility({ ...base, availability: 'unknown' })).toBe('loading');
    expect(rotationsVisibility({ ...base, availability: 'unavailable' })).toBe('hidden');
    expect(rotationsVisibility({ ...base, availability: 'unavailable', rechecking: true })).toBe('loading');
  });

  it('sends the member home without Shifts.Rotations, reading no crews', async () => {
    featureFlagsStore.setState({ flags: { 'Shifts.Rotations': { enabled: false } }, isLoaded: true });
    await render(<CrewsScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(store.fetchCrews).not.toHaveBeenCalled();
  });

  it('waits for the first access answer, and offers another try when it fails', async () => {
    useRotationsStore.setState({ availability: 'unknown', access: null });
    await render(<CrewsScreen />);
    expect(screen.getByTestId('rotations-gate-loading')).toBeTruthy();
    expect(store.fetchAccess).toHaveBeenCalled();

    await act(async () => useRotationsStore.setState({ errors: { access: { code: 'network', messageKey: 'errors.data.network' } } }));
    await waitFor(() => expect(screen.getByTestId('rotations-gate-failed')).toBeTruthy());
  });
});

describe('crews screen', () => {
  it('lists each crew with its shift, pattern, duty, next work day and members', async () => {
    await render(<CrewsScreen />);

    expect(store.fetchCrews).toHaveBeenCalledWith({ bypassCache: true });
    expect(screen.getByTestId('rotations-crew-7-A')).toHaveTextContent(/rotations.crew_title:A/);
    expect(screen.getByTestId('rotations-crew-7-A')).toHaveTextContent(/Station 1 · 24\/48/);
    expect(screen.getByTestId('rotations-crew-7-A-duty')).toHaveTextContent('rotations.duty.on_duty');
    expect(screen.getByTestId('rotations-crew-7-B-duty')).toHaveTextContent('rotations.duty.works_today');
    expect(screen.getByTestId('rotations-crew-7-C-duty')).toHaveTextContent('rotations.duty.off');
    expect(screen.queryByTestId('rotations-crew-7-A-next')).toBeNull();
    expect(screen.getByTestId('rotations-crew-7-C-next')).toHaveTextContent(/rotations.next_work_day:Fri, Jan 9, 2099/);
    expect(screen.getByTestId('rotations-crew-7-C-members')).toHaveTextContent('rotations.member_count:5');
  });

  it('names the time-off type each relief day is booked as, reading each shift’s rotation once', async () => {
    const mine = [relief(1, { TimeOffRequestId: 90 }), relief(3, { Day: '2099-02-01', Cancelled: true }), relief(5, { ShiftId: 9, ReliefRuleId: 6, Day: '2099-03-01', TimeOffRequestId: 91 })];
    store.fetchReliefDays.mockResolvedValueOnce(mine);
    useRotationsStore.setState({ reliefDays: mine, shiftRotationsById: { '7': shiftRotation() } });
    await render(<CrewsScreen />);

    await waitFor(() => expect(store.fetchShiftRotation).toHaveBeenCalledTimes(2));
    expect(store.fetchShiftRotation).toHaveBeenCalledWith(7, { bypassCache: true });
    expect(store.fetchShiftRotation).toHaveBeenCalledWith(9, { bypassCache: true });
    expect(screen.getByTestId('rotations-relief-type-1')).toHaveTextContent('rotations.relief.time_off_type:Kelly day');
    // An approved time-off request whose rule's type is not known here; nothing on a cancelled day.
    expect(screen.getByTestId('rotations-relief-type-5')).toHaveTextContent('rotations.relief.booked_time_off');
    expect(screen.queryByTestId('rotations-relief-type-3')).toBeNull();
  });

  it('shows the member’s own relief days ahead, a cancelled one marked, from today for six months', async () => {
    await render(<CrewsScreen />);

    const [range] = store.fetchReliefDays.mock.calls[0] ?? [];
    expect(range?.to).toBe(addRotationDays(range?.from ?? '', 179));
    expect(screen.getByTestId('rotations-relief-1')).toHaveTextContent(/Station 1/);
    expect(screen.queryByTestId('rotations-relief-2')).toBeNull();
    expect(screen.queryByTestId('rotations-relief-4')).toBeNull();
    expect(screen.getByTestId('rotations-relief-cancelled-3')).toHaveTextContent('rotations.relief.cancelled');
    expect(screen.queryByTestId('rotations-relief-cancelled-1')).toBeNull();
  });

  it('says when there are no crews or relief days yet', async () => {
    useRotationsStore.setState({ crews: [], reliefDays: [] });
    await render(<CrewsScreen />);
    expect(screen.getByTestId('rotations-crews-empty')).toBeTruthy();
    expect(screen.getByTestId('rotations-relief-empty')).toBeTruthy();
  });

  it('offers another try when the crews could not be read', async () => {
    useRotationsStore.setState({ crews: null, errors: { crews: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<CrewsScreen />);
    await waitFor(() => expect(screen.getByTestId('rotations-crews-failed')).toBeTruthy());
  });
});

describe('shift day seats', () => {
  it('shows each position, who sits in it and the required seats still empty', async () => {
    useRotationsStore.setState({ positionsByDayId: { '812': seatsDay() } });
    await render(<ShiftDaySeats shiftDayId="812" />);

    expect(store.fetchDayPositions).toHaveBeenCalledWith('812', { bypassCache: true });
    expect(screen.getByTestId('shift-day-seats-shortfall')).toHaveTextContent('rotations.seats.required_empty:1');
    // Acting up.
    expect(screen.getByTestId('seat-position-1-kind')).toHaveTextContent('rotations.seats.required');
    expect(screen.getByTestId('seat-1-user-a-acting')).toHaveTextContent('rotations.seats.acting');
    expect(screen.queryByTestId('seat-1-user-a-via')).toBeNull();
    // An empty required seat, and members kept out in Block mode.
    expect(screen.getByTestId('seat-position-2-empty')).toBeTruthy();
    expect(screen.getByTestId('seat-position-2-open')).toHaveTextContent('rotations.seats.open:1');
    expect(screen.getByTestId('seat-position-2-blocked')).toHaveTextContent('rotations.seats.kept_out:2');
    // An optional seat outside its hours: covering as another role, a qualification that is not current, and the member's own role.
    expect(screen.getByTestId('seat-position-3-kind')).toHaveTextContent('rotations.seats.optional');
    expect(screen.getByTestId('seat-position-3-inactive')).toHaveTextContent('rotations.seats.outside_hours');
    expect(screen.getByTestId('seat-position-3-hours')).toHaveTextContent(/rotations.seats.hours:7:00 AM,7:00 PM/);
    expect(screen.getByTestId('seat-3-me-via')).toHaveTextContent('rotations.seats.as_role:Engineer');
    expect(screen.getByTestId('seat-3-me-qualification')).toHaveTextContent('rotations.seats.qualification_lapsed');
    expect(screen.getByTestId('seat-3-me')).toHaveTextContent(/rotations.you/);
    expect(screen.queryByTestId('seat-3-user-c-via')).toBeNull();
    expect(screen.queryByTestId('seat-position-3-empty')).toBeNull();
  });

  it('says every required seat is filled', async () => {
    useRotationsStore.setState({ positionsByDayId: { '812': seatsDay({ RequiredShortfall: 0 }) } });
    await render(<ShiftDaySeats shiftDayId="812" />);
    expect(screen.getByTestId('shift-day-seats-shortfall')).toHaveTextContent('rotations.seats.all_required_filled');
  });

  it('shows nothing for a shift without positions or a day the server does not find', async () => {
    useRotationsStore.setState({ positionsByDayId: { '812': seatsDay({ Positions: [], RequiredShortfall: 0 }) } });
    await render(<ShiftDaySeats shiftDayId="812" />);
    expect(screen.queryByTestId('shift-day-seats')).toBeNull();

    await act(async () => useRotationsStore.setState({ positionsByDayId: {}, missingDayIds: { '99': true }, errors: { dayPositions: { code: 'not_found', messageKey: 'errors.data.not_found' } } }));
    await render(<ShiftDaySeats shiftDayId="99" />);
    expect(screen.queryByTestId('shift-day-seats')).toBeNull();
    expect(screen.queryByTestId('shift-day-seats-failed')).toBeNull();
  });

  it('offers another try when the seats could not be read', async () => {
    useRotationsStore.setState({ errors: { dayPositions: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<ShiftDaySeats shiftDayId="812" />);
    await waitFor(() => expect(screen.getByTestId('shift-day-seats-failed')).toBeTruthy());
  });

  it('asks nothing without Shifts.Rotations, or for a static shift day', async () => {
    useRotationsStore.setState({ positionsByDayId: { '812': seatsDay() } });
    await render(<ShiftDaySeats shiftDayId="812" workshift />);
    expect(screen.queryByTestId('shift-day-seats')).toBeNull();

    await act(async () => featureFlagsStore.setState({ flags: { 'Shifts.Rotations': { enabled: false } }, isLoaded: true }));
    await render(<ShiftDaySeats shiftDayId="812" />);
    expect(screen.queryByTestId('shift-day-seats')).toBeNull();
    expect(store.fetchDayPositions).not.toHaveBeenCalled();
    expect(store.fetchAccess).not.toHaveBeenCalled();
  });

  it('follows the shift day details on the shift day screen, and reads the seats again when the day is read again', async () => {
    mockShiftActions();
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: '812' });
    useShiftsStore.setState({ shiftDaysById: { '812': makeDay('812', { ShiftName: 'A Shift' }) } });
    useRotationsStore.setState({ positionsByDayId: { '812': seatsDay() } });
    await render(<ShiftDayScreen />);

    expect(screen.getByTestId('shift-day-details')).toBeTruthy();
    expect(screen.getByTestId('shift-day-seats')).toBeTruthy();
    expect(store.fetchDayPositions).toHaveBeenCalledTimes(1);

    await act(async () => useShiftsStore.setState({ shiftDaysById: { '812': makeDay('812', { ShiftName: 'A Shift', OpenSlots: 0 }) } }));
    await waitFor(() => expect(store.fetchDayPositions).toHaveBeenCalledTimes(2));
  });
});

describe('shift day crew, seat overrides and suggestions', () => {
  const blockedDay = (overrides: Partial<ShiftDayPositionsData> = {}): ShiftDayPositionsData =>
    seatsDay({
      CanManage: true,
      Positions: [
        fill(1, {
          Position: { ...fill(1).Position, Name: 'Officer', QualificationMode: 1 },
          Seats: [{ UserId: 'user-o', Name: 'Olive Over', Acting: false, ViaRoleName: 'Captain', QualificationWarning: true, Overridden: true, ShiftSeatOverrideId: 44 }],
        }),
        fill(2, {
          Position: { ...fill(2).Position, Name: 'Driver', QualificationMode: 1 },
          RoleName: 'Engineer',
          Shortfall: 1,
          BlockedCount: 1,
          Blocked: [{ UserId: 'user-b', Name: 'Blake Lapsed' }],
        }),
        fill(3, { Position: { ...fill(3).Position, Name: 'Hose' }, Shortfall: 1 }),
      ],
      ...overrides,
    });

  afterEach(() => useToastStore.getState().clearToasts());

  it('labels the shift with its crew on the shift day, even without positions', async () => {
    useRotationsStore.setState({ positionsByDayId: { '812': seatsDay({ Positions: [], RequiredShortfall: 0 }) } });
    await render(<ShiftDaySeats shiftDayId="812" />);

    expect(screen.getByTestId('shift-day-crew')).toHaveTextContent(/rotations.crew_title:A/);
    expect(screen.getByTestId('shift-day-crew')).toHaveTextContent(/24\/48/);
    expect(screen.queryByTestId('shift-day-seats')).toBeNull();
    expect(store.fetchCrews).toHaveBeenCalledWith();
  });

  it('shows overridden seats and who is kept out, without the supervisor actions for a member', async () => {
    useRotationsStore.setState({ positionsByDayId: { '812': blockedDay({ CanManage: false }) } });
    await render(<ShiftDaySeats shiftDayId="812" />);

    expect(screen.getByTestId('seat-1-user-o-overridden')).toHaveTextContent('rotations.seats.overridden');
    expect(screen.getByTestId('seat-1-user-o-qualification')).toBeTruthy();
    expect(screen.getByTestId('seat-position-2-blocked')).toHaveTextContent('rotations.seats.kept_out:1');
    expect(screen.getByTestId('seat-blocked-2-user-b')).toHaveTextContent(/Blake Lapsed/);
    expect(screen.queryByTestId('seat-blocked-2-user-b-seat-anyway')).toBeNull();
    expect(screen.queryByTestId('seat-1-user-o-remove-override')).toBeNull();
    expect(screen.queryByTestId('shift-day-suggestions')).toBeNull();
  });

  it('lets a supervisor seat a kept-out member anyway, after confirming', async () => {
    useRotationsStore.setState({ positionsByDayId: { '812': blockedDay() } });
    await render(<ShiftDaySeats shiftDayId="812" />);

    await fireEvent.press(screen.getByTestId('seat-blocked-2-user-b-seat-anyway'));
    expect(screen.getByTestId('shift-day-seat-confirm-message')).toHaveTextContent('rotations.seats.override_confirm:Blake Lapsed,Driver');
    expect(store.overrideSeat).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('shift-day-seat-confirm-confirm'));
    await waitFor(() => expect(store.overrideSeat).toHaveBeenCalledWith({ ShiftDayId: 812, ShiftPositionId: 2, UserId: 'user-b' }));
    await waitFor(() => expect(toasts()).toContain('success:rotations.seats.override_done'));
  });

  it('lets a supervisor remove an override, and says why when Core refuses', async () => {
    store.removeSeatOverride.mockResolvedValueOnce({ success: false, error: 'not_found', id: null });
    useRotationsStore.setState({ positionsByDayId: { '812': blockedDay() } });
    await render(<ShiftDaySeats shiftDayId="812" />);

    await fireEvent.press(screen.getByTestId('seat-1-user-o-remove-override'));
    expect(screen.getByTestId('shift-day-seat-confirm-message')).toHaveTextContent('rotations.seats.remove_override_confirm:Olive Over,Officer');
    await fireEvent.press(screen.getByTestId('shift-day-seat-confirm-confirm'));

    await waitFor(() => expect(store.removeSeatOverride).toHaveBeenCalledWith(812, 44));
    await waitFor(() => expect(toasts()).toContain('error:rotations.errors.not_found'));
  });

  it('cancelling the confirmation writes nothing', async () => {
    useRotationsStore.setState({ positionsByDayId: { '812': blockedDay() } });
    await render(<ShiftDaySeats shiftDayId="812" />);

    await fireEvent.press(screen.getByTestId('seat-blocked-2-user-b-seat-anyway'));
    await fireEvent.press(screen.getByTestId('shift-day-seat-confirm-cancel'));
    expect(store.overrideSeat).not.toHaveBeenCalled();
  });

  it('shows move-up and backfill suggestions for each short seat once the supervisor asks', async () => {
    useRotationsStore.setState({ positionsByDayId: { '812': blockedDay() } });
    await render(<ShiftDaySeats shiftDayId="812" />);

    expect(screen.queryByTestId('seat-position-2-suggestions')).toBeNull();
    await fireEvent(screen.getByTestId('shift-day-suggestions-toggle'), 'valueChange', true);
    expect(store.fetchDaySuggestions).toHaveBeenCalledWith('812');

    await act(async () =>
      useRotationsStore.setState({
        suggestionsByDayId: {
          '812': blockedDay({
            Positions: [
              fill(2, {
                Shortfall: 1,
                Suggestions: [
                  suggestion({ Kind: 0, UserId: 'user-m', Name: 'Morgan Move', Acting: true, StandBy: false, FromShiftPositionId: 3, FromPositionName: 'Hose', BackfillUserId: 'user-x', BackfillName: 'Xavi Standby' }),
                  suggestion({ Kind: 0, UserId: 'user-n', Name: 'Nico Move', StandBy: false, FromShiftPositionId: 3, FromPositionName: 'Hose' }),
                  suggestion(),
                ],
              }),
            ],
          }),
        },
      })
    );

    expect(screen.getByTestId('seat-position-2-suggestions-up-user-m-acting')).toHaveTextContent('rotations.seats.acting');
    expect(screen.getByTestId('seat-position-2-suggestions-up-user-m-from')).toHaveTextContent('rotations.suggestions.from_seat:Hose · rotations.suggestions.backfill_off_duty:Xavi Standby');
    expect(screen.getByTestId('seat-position-2-suggestions-up-user-n-from')).toHaveTextContent('rotations.suggestions.from_seat:Hose · rotations.suggestions.no_backfill');
    expect(screen.getByTestId('seat-position-2-suggestions-in-user-x-stand-by')).toHaveTextContent('rotations.suggestions.stand_by');
    // A short seat the server suggested no one for, and nothing under a seat that is not short.
    expect(screen.getByTestId('seat-position-3-suggestions-none')).toHaveTextContent('rotations.suggestions.none');
    expect(screen.queryByTestId('seat-position-1-suggestions-none')).toBeNull();

    await fireEvent(screen.getByTestId('shift-day-suggestions-toggle'), 'valueChange', false);
    expect(screen.queryByTestId('seat-position-2-suggestions')).toBeNull();
  });

  it('offers another try when the suggestions could not be read', async () => {
    useRotationsStore.setState({ positionsByDayId: { '812': blockedDay() } });
    await render(<ShiftDaySeats shiftDayId="812" />);
    await fireEvent(screen.getByTestId('shift-day-suggestions-toggle'), 'valueChange', true);

    await act(async () => useRotationsStore.setState({ errors: { daySuggestions: { code: 'network', messageKey: 'errors.data.network' } } }));
    expect(screen.getByTestId('shift-day-suggestions-failed')).toBeTruthy();
  });

  it('offers no suggestions toggle when every seat is filled', async () => {
    useRotationsStore.setState({ positionsByDayId: { '812': blockedDay({ Positions: [fill(1, { Seats: [{ UserId: 'user-a', Acting: false, QualificationWarning: false }] })] }) } });
    await render(<ShiftDaySeats shiftDayId="812" />);
    expect(screen.getByTestId('shift-day-seats')).toBeTruthy();
    expect(screen.queryByTestId('shift-day-suggestions')).toBeNull();
  });
});
