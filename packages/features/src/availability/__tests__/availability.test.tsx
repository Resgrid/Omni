// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { featureFlagsStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { type AvailabilityWriteOutcome, useAvailabilityStore } from '@resgrid/data';
import { type AvailabilityAccessResultData, AvailabilityKind, AvailabilitySource, type AvailabilityWindowData, type TeamAvailabilityDayData } from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import commonEnglish from '../../../../i18n/src/translations/common/en.json';
import { addRotationDays, rotationToday } from '../../rotations/lib/rotation-format';
import { availabilityVisibility } from '../hooks/use-availability-visibility';
import strings from '../i18n.en.json';
import {
  activeStandby,
  ALL_DAYS,
  availabilityErrorKey,
  availabilityKindLabel,
  availabilitySourceKey,
  clockToMinute,
  daysOfWeekLabel,
  durationBetween,
  endedStandby,
  minuteToClock,
  sectionWindows,
  standbyWindow,
  WEEKDAYS,
  WEEKEND_DAYS,
  weeklyHoursLabel,
  weeklyWindowActive,
} from '../lib/availability-format';
import { availabilityNav } from '../nav';
import { availabilityRoutes, readAvailabilityParam } from '../routes';
import AvailabilityScreen from '../screens/availability';
import AvailabilityWindowScreen from '../screens/availability-window';

const FLAGS = { 'Shifts.Availability': { enabled: true } };

const HOUR = 3_600_000;

/** A translate stand-in that shows the key and its values, as the mocked `t` does. */
const t = (key: string, options?: Record<string, string | number>): string => (options ? `${key}:${Object.values(options).join(',')}` : key);

const access = (overrides: Partial<AvailabilityAccessResultData> = {}): AvailabilityAccessResultData => ({
  Enabled: true,
  IsDepartmentAdmin: false,
  CanSupervise: false,
  CanManageLaborClasses: false,
  AdminOfGroupIds: [],
  StaffingSchedulesToConvert: 0,
  ...overrides,
});

const weekly = (id: number, overrides: Partial<AvailabilityWindowData> = {}): AvailabilityWindowData => ({
  MemberAvailabilityId: id,
  Kind: AvailabilityKind.Available,
  DaysOfWeek: WEEKDAYS,
  StartMinuteOfDay: 480,
  DurationMinutes: 540,
  EffectiveFrom: null,
  EffectiveTo: null,
  StartsOnUtc: null,
  EndsOnUtc: null,
  ResponseMinutes: null,
  Source: AvailabilitySource.Member,
  ...overrides,
});

const once = (id: number, startsInHours: number, hours: number, overrides: Partial<AvailabilityWindowData> = {}): AvailabilityWindowData => ({
  MemberAvailabilityId: id,
  Kind: AvailabilityKind.Unavailable,
  DaysOfWeek: 0,
  StartsOnUtc: new Date(Date.now() + startsInHours * HOUR).toISOString(),
  EndsOnUtc: new Date(Date.now() + (startsInHours + hours) * HOUR).toISOString(),
  ResponseMinutes: null,
  Source: AvailabilitySource.Member,
  ...overrides,
});

const teamDay = (date: string, overrides: Partial<TeamAvailabilityDayData> = {}): TeamAvailabilityDayData => ({
  Date: date,
  StartsOnUtc: `${date}T00:00:00Z`,
  EndsOnUtc: `${date}T23:59:59Z`,
  Available: 2,
  Unavailable: 1,
  Preferred: 0,
  Standby: 1,
  Windows: [
    { MemberAvailabilityId: 11, UserId: 'u1', Name: 'Sam Lead', Kind: AvailabilityKind.Standby, StartsOnUtc: `${date}T08:00:00Z`, EndsOnUtc: `${date}T16:00:00Z`, ResponseMinutes: 15, IsRecurring: false },
    { MemberAvailabilityId: 12, UserId: 'u2', Name: null, Kind: AvailabilityKind.Available, StartsOnUtc: `${date}T08:00:00Z`, EndsOnUtc: `${date}T17:00:00Z`, IsRecurring: true },
  ],
  ...overrides,
});

const ok = (id: number | null = 1): AvailabilityWriteOutcome => ({ success: true, error: null, id });

const store = {
  fetchAccess: jest.fn(async () => null),
  fetchMine: jest.fn(async () => null),
  fetchTeam: jest.fn(async () => null),
  saveWindow: jest.fn(async (_window: AvailabilityWindowData): Promise<AvailabilityWriteOutcome> => ok()),
  deleteWindow: jest.fn(async (_id: number): Promise<AvailabilityWriteOutcome> => ok(null)),
};

const toasts = () => useToastStore.getState().toasts.map((toast) => `${toast.type}:${toast.message}`);

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  store.saveWindow.mockImplementation(async () => ok());
  store.deleteWindow.mockImplementation(async () => ok(null));
  jest.mocked(router.push).mockClear();
  jest.mocked(router.back).mockClear();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  // Focus = mount (expo-router's focus effect without a navigator).
  jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
  featureFlagsStore.setState({ flags: FLAGS, isLoaded: true });
  useToastStore.getState().clearToasts();
  useAvailabilityStore.setState({ ...store, status: 'available', access: access(), windows: [], teamDays: null, teamRange: null, loading: {}, errors: {} });
});

describe('availability lib', () => {
  it('names the days a window repeats on', () => {
    expect(daysOfWeekLabel(ALL_DAYS, t)).toBe('availability.days.every_day');
    expect(daysOfWeekLabel(WEEKDAYS, t)).toBe('availability.days.weekdays');
    expect(daysOfWeekLabel(WEEKEND_DAYS, t)).toBe('availability.days.weekends');
    // Monday first, Sunday last (bits: Sunday = 1 … Saturday = 64).
    expect(daysOfWeekLabel(1 | 2 | 8, t, 'en-US')).toBe('Mon, Wed, Sun');
  });

  it('reads and writes times of day, a window crossing midnight ending the next day', () => {
    expect(minuteToClock(480)).toBe('08:00');
    expect(minuteToClock(1440)).toBe('');
    expect(minuteToClock(null)).toBe('');
    expect(clockToMinute('7:05')).toBe(425);
    expect(clockToMinute('24:00')).toBe(0);
    expect(clockToMinute('25:00')).toBeNull();
    expect(clockToMinute('soon')).toBeNull();
    expect(durationBetween(480, 1020)).toBe(540);
    expect(durationBetween(1320, 360)).toBe(480);
    expect(durationBetween(480, 480)).toBe(1440);
    expect(weeklyHoursLabel(t, 480, 540, 'en-US')).toBe('8:00 AM – 5:00 PM');
    expect(weeklyHoursLabel(t, 1320, 480, 'en-US')).toBe('availability.hours_next_day:10:00 PM,6:00 AM');
    expect(weeklyHoursLabel(t, 480, 2880, 'en-US')).toBe('availability.hours_long:8:00 AM,48');
  });

  it('names kinds, sources and server errors', () => {
    expect(availabilityKindLabel(AvailabilityKind.Standby).key).toBe('availability.kind.standby');
    expect(availabilityKindLabel(AvailabilityKind.Unavailable)).toEqual({ key: 'availability.kind.unavailable', action: 'error' });
    expect(availabilityKindLabel(42).key).toBe('availability.kind.available');
    expect(availabilitySourceKey(AvailabilitySource.Member)).toBeNull();
    expect(availabilitySourceKey(AvailabilitySource.Supervisor)).toBe('availability.source.supervisor');
    expect(availabilitySourceKey(AvailabilitySource.Converted)).toBe('availability.source.converted');
    expect(availabilityErrorKey('invalid_duration')).toBe('availability.errors.invalid_duration');
    expect(availabilityErrorKey(null)).toBe('availability.errors.unknown');
  });

  it('lists weekly windows by first day and start, then one-off windows not yet over, soonest first', () => {
    const now = new Date();
    const sections = sectionWindows([weekly(1, { DaysOfWeek: 1 }), weekly(2, { StartMinuteOfDay: 600 }), weekly(3), once(4, 5, 2), once(5, 1, 2), once(6, -5, 2)], now);
    expect(sections.weekly.map((entry) => entry.MemberAvailabilityId)).toEqual([3, 2, 1]);
    expect(sections.once.map((entry) => entry.MemberAvailabilityId)).toEqual([5, 4]);
  });

  it('knows when a weekly window covers now in the department zone, by the date it started on', () => {
    // Saturday 22:00 for ten hours; Sunday 6 December 2026, 03:00 UTC is inside it (it started on Saturday the 5th).
    const night = weekly(1, { DaysOfWeek: 64, StartMinuteOfDay: 1320, DurationMinutes: 600 });
    const now = new Date('2026-12-06T03:00:00Z');
    expect(weeklyWindowActive(night, now, 'UTC')).toBe(true);
    expect(weeklyWindowActive(night, new Date('2026-12-06T09:00:00Z'), 'UTC')).toBe(false);
    expect(weeklyWindowActive({ ...night, EffectiveFrom: '2026-12-06' }, now, 'UTC')).toBe(false);
    expect(weeklyWindowActive({ ...night, EffectiveTo: '2026-12-05' }, now, 'UTC')).toBe(true);
    expect(weeklyWindowActive({ ...night, EffectiveTo: '2026-12-04' }, now, 'UTC')).toBe(false);
    // Three hours later on the clock of a zone eight hours behind: still Saturday evening, before it starts.
    expect(weeklyWindowActive(night, now, 'America/Los_Angeles')).toBe(false);
  });

  it('finds the stand-by running now, and starts and ends one', () => {
    const now = new Date();
    const running = once(1, -1, 4, { Kind: AvailabilityKind.Standby, ResponseMinutes: 10 });
    expect(activeStandby([once(2, -1, 4), running], now, 'UTC')).toEqual({ kind: 'once', window: running });
    expect(activeStandby([once(3, 2, 4, { Kind: AvailabilityKind.Standby })], now, 'UTC')).toBeNull();
    expect(activeStandby([weekly(4, { Kind: AvailabilityKind.Standby, DaysOfWeek: ALL_DAYS, StartMinuteOfDay: 0, DurationMinutes: 1440 })], now, 'UTC')?.kind).toBe('weekly');
    expect(activeStandby(null, now, 'UTC')).toBeNull();

    const started = standbyWindow(now, 8, 15);
    expect(started).toEqual(expect.objectContaining({ MemberAvailabilityId: 0, Kind: AvailabilityKind.Standby, DaysOfWeek: 0, ResponseMinutes: 15, StartsOnUtc: now.toISOString() }));
    expect(new Date(started.EndsOnUtc ?? '').getTime() - now.getTime()).toBe(8 * HOUR);
    expect(endedStandby(running, now)?.EndsOnUtc).toBe(now.toISOString());
    // Not started yet: nothing to end (it is deleted instead).
    expect(endedStandby(once(5, 1, 2, { Kind: AvailabilityKind.Standby }), now)).toBeNull();
  });

  it('builds its routes and reads window ids', () => {
    expect(availabilityRoutes.list()).toBe('/shifts/availability');
    expect(availabilityRoutes.list('team')).toBe('/shifts/availability?tab=team');
    expect(availabilityRoutes.create()).toBe('/shifts/availability/new');
    expect(availabilityRoutes.edit(7)).toBe('/shifts/availability/7');
    expect(availabilityRoutes.edit('x')).toBeNull();
    expect(readAvailabilityParam('12')).toBe(12);
    expect(readAvailabilityParam(['5', '6'])).toBe(5);
    expect(readAvailabilityParam('0')).toBeNull();
    expect(readAvailabilityParam('new')).toBeNull();
    expect(availabilityNav[0]).toEqual(expect.objectContaining({ id: 'availability', href: '/shifts/availability', requiresFlag: 'Shifts.Availability', requiresModule: 'shifts' }));
  });

  it('has every string it names, in the shared English translations too', () => {
    const prefixed = (prefix: string, values: Readonly<Record<string, string>>) => Object.fromEntries(Object.entries(values).map(([key, value]) => [`${prefix}${key}`, value]));
    const { section, kind, days, source, standby, form, errors, team, ...top } = commonEnglish.availability;
    const { problem, ...formTop } = form;

    for (const value of Object.values(AvailabilityKind)) expect(Object.keys(strings)).toContain(availabilityKindLabel(value).key);
    expect({
      ...prefixed('availability.', top),
      ...prefixed('availability.section.', section),
      ...prefixed('availability.kind.', kind),
      ...prefixed('availability.days.', days),
      ...prefixed('availability.source.', source),
      ...prefixed('availability.standby.', standby),
      ...prefixed('availability.form.', formTop),
      ...prefixed('availability.form.problem.', problem),
      ...prefixed('availability.errors.', errors),
      ...prefixed('availability.team.', team),
    }).toEqual(strings);
  });
});

describe('availability gating', () => {
  it('decides visibility from the Shifts module, the flag and the access answer', () => {
    const base = { hasModule: true, flags: 'enabled' as const, status: 'available' as const };
    expect(availabilityVisibility(base)).toBe('visible');
    expect(availabilityVisibility({ ...base, hasModule: false })).toBe('hidden');
    expect(availabilityVisibility({ ...base, flags: 'disabled' })).toBe('hidden');
    expect(availabilityVisibility({ ...base, flags: 'unknown' })).toBe('loading');
    expect(availabilityVisibility({ ...base, status: 'unknown' })).toBe('loading');
    expect(availabilityVisibility({ ...base, status: 'unavailable' })).toBe('hidden');
    expect(availabilityVisibility({ ...base, status: 'unavailable', rechecking: true })).toBe('loading');
  });

  it('sends the member home without Shifts.Availability, reading nothing', async () => {
    featureFlagsStore.setState({ flags: { 'Shifts.Availability': { enabled: false } }, isLoaded: true });
    await render(<AvailabilityScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(store.fetchMine).not.toHaveBeenCalled();
  });

  it('waits for the first access answer, and offers another try when it fails', async () => {
    useAvailabilityStore.setState({ status: 'unknown', access: null });
    await render(<AvailabilityScreen />);
    expect(screen.getByTestId('availability-gate-loading')).toBeTruthy();
    expect(store.fetchAccess).toHaveBeenCalled();

    await act(async () => useAvailabilityStore.setState({ errors: { access: { code: 'network', messageKey: 'errors.data.network' } } }));
    await waitFor(() => expect(screen.getByTestId('availability-gate-failed')).toBeTruthy());
  });
});

describe('my availability', () => {
  it('lists my weekly and coming windows, each opening its edit screen, and Add', async () => {
    useAvailabilityStore.setState({
      windows: [
        weekly(1, { Source: AvailabilitySource.Supervisor, EffectiveFrom: '2099-01-05' }),
        once(2, 24, 8),
        once(3, -10, 2),
        weekly(4, { Kind: AvailabilityKind.Standby, DaysOfWeek: WEEKEND_DAYS, ResponseMinutes: 15 }),
      ],
    });
    await render(<AvailabilityScreen />);

    expect(store.fetchMine).toHaveBeenCalledWith({ bypassCache: true });
    expect(screen.getByTestId('availability-weekly')).toBeTruthy();
    expect(screen.getByTestId('availability-window-1')).toHaveTextContent(/availability.kind.available/);
    expect(screen.getByTestId('availability-window-1')).toHaveTextContent(/availability.days.weekdays/);
    expect(screen.getByTestId('availability-window-1')).toHaveTextContent(/availability.source.supervisor/);
    expect(screen.getByTestId('availability-window-1')).toHaveTextContent(/availability.effective_from:/);
    expect(screen.getByTestId('availability-window-response-4')).toHaveTextContent('availability.response:15');
    expect(screen.getByTestId('availability-once')).toBeTruthy();
    expect(screen.getByTestId('availability-window-2')).toHaveTextContent(/availability.kind.unavailable/);
    // A one-off window that is over is left out.
    expect(screen.queryByTestId('availability-window-3')).toBeNull();
    // A member who supervises no one has no team view.
    expect(screen.queryByText('availability.tab_team')).toBeNull();

    await fireEvent.press(screen.getByTestId('availability-window-2'));
    expect(router.push).toHaveBeenCalledWith('/shifts/availability/2');
    await fireEvent.press(screen.getByTestId('availability-new'));
    expect(router.push).toHaveBeenCalledWith('/shifts/availability/new');
  });

  it('says when there is no availability yet, and offers another try when it could not be read', async () => {
    await render(<AvailabilityScreen />);
    expect(screen.getByTestId('availability-mine-empty')).toBeTruthy();
    expect(screen.getByTestId('availability-standby-off')).toBeTruthy();

    await act(async () => useAvailabilityStore.setState({ windows: null, errors: { mine: { code: 'network', messageKey: 'errors.data.network' } } }));
    await waitFor(() => expect(screen.getByTestId('availability-mine-failed')).toBeTruthy());
  });

  it('goes on stand-by for the hours and response time picked', async () => {
    await render(<AvailabilityScreen />);
    await fireEvent.press(screen.getByTestId('availability-standby-hours-2'));
    await fireEvent.press(screen.getByTestId('availability-standby-response-15'));
    await fireEvent.press(screen.getByTestId('availability-standby-start'));

    await waitFor(() => expect(store.saveWindow).toHaveBeenCalledTimes(1));
    const [sent] = store.saveWindow.mock.calls[0] ?? [];
    expect(sent).toEqual(expect.objectContaining({ MemberAvailabilityId: 0, Kind: AvailabilityKind.Standby, DaysOfWeek: 0, ResponseMinutes: 15 }));
    expect(new Date(sent?.EndsOnUtc ?? '').getTime() - new Date(sent?.StartsOnUtc ?? '').getTime()).toBe(2 * HOUR);
    expect(toasts()).toContain('success:availability.standby.started');
  });

  it('shows the stand-by running now and ends it, saying why when the server refuses', async () => {
    const running = once(9, -1, 4, { Kind: AvailabilityKind.Standby, ResponseMinutes: 10 });
    useAvailabilityStore.setState({ windows: [running] });
    store.saveWindow.mockImplementationOnce(async () => ({ success: false, error: 'not_allowed', id: null }));
    await render(<AvailabilityScreen />);

    expect(screen.getByTestId('availability-standby-on')).toHaveTextContent(/availability.standby.on_until:/);
    await fireEvent.press(screen.getByTestId('availability-standby-end'));
    await waitFor(() => expect(toasts()).toContain('error:availability.errors.not_allowed'));
    const [sent] = store.saveWindow.mock.calls[0] ?? [];
    expect(sent).toEqual(expect.objectContaining({ MemberAvailabilityId: 9, StartsOnUtc: running.StartsOnUtc }));
    expect(new Date(sent?.EndsOnUtc ?? '').getTime()).toBeLessThanOrEqual(Date.now());

    await fireEvent.press(screen.getByTestId('availability-standby-end'));
    await waitFor(() => expect(toasts()).toContain('success:availability.standby.ended'));
  });

  it('says a weekly stand-by covers now', async () => {
    useAvailabilityStore.setState({ windows: [weekly(5, { Kind: AvailabilityKind.Standby, DaysOfWeek: ALL_DAYS, StartMinuteOfDay: 0, DurationMinutes: 1440 })] });
    await render(<AvailabilityScreen />);
    expect(screen.getByTestId('availability-standby-weekly')).toHaveTextContent('availability.standby.on_weekly');
    expect(screen.queryByTestId('availability-standby-start')).toBeNull();
  });
});

describe('team availability', () => {
  it('shows supervisors each day of the next two weeks: the counts and who is available', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ tab: 'team' });
    const today = rotationToday(null);
    useAvailabilityStore.setState({ access: access({ CanSupervise: true }), teamDays: [teamDay(today)] });
    await render(<AvailabilityScreen />);

    await waitFor(() => expect(store.fetchTeam).toHaveBeenCalledWith({ from: today, to: addRotationDays(today, 13) }, { bypassCache: true }));
    expect(screen.getByTestId(`availability-team-counts-${today}`)).toHaveTextContent('availability.team.counts:2,1,0,1');
    expect(screen.getByTestId(`availability-team-${today}-11`)).toHaveTextContent(/Sam Lead/);
    expect(screen.getByTestId(`availability-team-${today}-11`)).toHaveTextContent(/availability.response:15/);
    expect(screen.getByTestId(`availability-team-${today}-12`)).toHaveTextContent(/availability.team.member/);
    expect(screen.getByTestId(`availability-team-${today}-12`)).toHaveTextContent(/availability.team.weekly/);
    // Add belongs to my own windows.
    expect(screen.queryByTestId('availability-new')).toBeNull();
  });

  it('says when no one has availability in the range', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ tab: 'team' });
    useAvailabilityStore.setState({ access: access({ CanSupervise: true }), teamDays: [] });
    await render(<AvailabilityScreen />);
    expect(screen.getByTestId('availability-team-empty')).toBeTruthy();
  });
});

describe('availability window', () => {
  it('adds a weekly window once a day is picked', async () => {
    await render(<AvailabilityWindowScreen />);

    expect(screen.getByTestId('availability-window-header')).toHaveTextContent(/availability.form.new_title/);
    expect(screen.getByTestId('availability-form-problem')).toHaveTextContent('availability.form.problem.no_days');
    expect(screen.getByTestId('availability-form-save')).toBeDisabled();
    expect(screen.queryByTestId('availability-form-delete')).toBeNull();

    await fireEvent.press(screen.getByTestId('availability-form-day-1'));
    await fireEvent.press(screen.getByTestId('availability-form-day-3'));
    await fireEvent.press(screen.getByTestId('availability-form-kind-2'));
    expect(screen.queryByTestId('availability-form-problem')).toBeNull();
    await fireEvent.press(screen.getByTestId('availability-form-save'));

    await waitFor(() => expect(store.saveWindow).toHaveBeenCalledTimes(1));
    expect(store.saveWindow).toHaveBeenCalledWith(
      expect.objectContaining({ MemberAvailabilityId: 0, Kind: AvailabilityKind.Preferred, DaysOfWeek: 2 | 8, StartMinuteOfDay: 480, DurationMinutes: 540, ResponseMinutes: null, StartsOnUtc: null, EndsOnUtc: null })
    );
    expect(toasts()).toContain('success:availability.form.saved');
    expect(router.back).toHaveBeenCalled();
  });

  it('adds a one-off stand-by with a response time', async () => {
    await render(<AvailabilityWindowScreen />);
    await fireEvent.press(screen.getByTestId('availability-form-repeat-once'));
    await fireEvent.press(screen.getByTestId('availability-form-kind-3'));
    await fireEvent.press(screen.getByTestId('availability-form-response-30'));
    expect(screen.getByTestId('availability-form-once')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('availability-form-save'));

    await waitFor(() => expect(store.saveWindow).toHaveBeenCalledTimes(1));
    const [sent] = store.saveWindow.mock.calls[0] ?? [];
    expect(sent).toEqual(expect.objectContaining({ Kind: AvailabilityKind.Standby, DaysOfWeek: 0, ResponseMinutes: 30, StartMinuteOfDay: null }));
    expect(new Date(sent?.EndsOnUtc ?? '').getTime() - new Date(sent?.StartsOnUtc ?? '').getTime()).toBe(9 * HOUR);
  });

  it('keeps the form open and says why when the server refuses', async () => {
    store.saveWindow.mockImplementationOnce(async () => ({ success: false, error: 'invalid_duration', id: null }));
    await render(<AvailabilityWindowScreen />);
    await fireEvent.press(screen.getByTestId('availability-form-day-1'));
    await fireEvent.press(screen.getByTestId('availability-form-save'));

    await waitFor(() => expect(screen.getByTestId('availability-form-error')).toHaveTextContent('availability.errors.invalid_duration'));
    expect(router.back).not.toHaveBeenCalled();
  });

  it('changes a window longer than a day without losing its length, and deletes one after asking', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: '6' });
    useAvailabilityStore.setState({ windows: [weekly(6, { DaysOfWeek: 2, StartMinuteOfDay: 420, DurationMinutes: 2880, StaffingLevel: 4 })] });
    await render(<AvailabilityWindowScreen />);

    expect(store.fetchMine).toHaveBeenCalledWith();
    expect(screen.getByTestId('availability-window-header')).toHaveTextContent(/availability.form.edit_title/);
    expect(screen.getByTestId('availability-form-long')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('availability-form-save'));
    await waitFor(() => expect(store.saveWindow).toHaveBeenCalledWith(expect.objectContaining({ MemberAvailabilityId: 6, DaysOfWeek: 2, StartMinuteOfDay: 420, DurationMinutes: 2880, StaffingLevel: 4 })));

    await fireEvent.press(screen.getByTestId('availability-form-delete'));
    expect(screen.getByTestId('availability-form-delete-confirm')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('availability-form-delete-yes'));
    await waitFor(() => expect(store.deleteWindow).toHaveBeenCalledWith(6));
    expect(toasts()).toContain('success:availability.form.deleted');
  });

  it('says a window that is not mine, or not a window id, was not found', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: '99' });
    await render(<AvailabilityWindowScreen />);
    expect(screen.getByTestId('availability-window-missing')).toBeTruthy();

    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'abc' });
    await render(<AvailabilityWindowScreen />);
    expect(screen.getByTestId('availability-window-missing')).toBeTruthy();
  });

  it('waits for my windows, and offers another try when they could not be read', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: '6' });
    useAvailabilityStore.setState({ windows: null });
    await render(<AvailabilityWindowScreen />);
    expect(screen.getByTestId('availability-window-loading')).toBeTruthy();

    await act(async () => useAvailabilityStore.setState({ errors: { mine: { code: 'network', messageKey: 'errors.data.network' } } }));
    await waitFor(() => expect(screen.getByTestId('availability-window-failed')).toBeTruthy());
  });
});
