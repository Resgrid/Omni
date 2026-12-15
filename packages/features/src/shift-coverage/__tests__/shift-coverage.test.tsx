// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { featureFlagsStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { useShiftCoverageStore } from '@resgrid/data';
import { type CoverageAccessResultData, type CoverageAlertResultData, type CoverageLookAheadResultData, CoverageNeedKind, type CoverageNeedResultData } from '@resgrid/models';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import commonEnglish from '../../../../i18n/src/translations/common/en.json';
import { coverageVisibility } from '../hooks/use-coverage-visibility';
import strings from '../i18n.en.json';
import { COVERAGE_DAY_CHOICES, coverageNeedLabel, groupNeedsByDay, sortAlerts } from '../lib/coverage-format';
import { coverageNav } from '../nav';
import { coverageRoutes } from '../routes';
import CoverageScreen from '../screens/coverage';

const FLAGS = { 'Shifts.Coverage': { enabled: true } };

/** A translate stand-in that shows the key and its values, as the mocked `t` does. */
const t = (key: string, options?: Record<string, string | number>): string => (options ? `${key}:${Object.values(options).join(',')}` : key);

const access = (overrides: Partial<CoverageAccessResultData> = {}): CoverageAccessResultData => ({ Enabled: true, CanView: true, AllGroups: true, GroupIds: [], ...overrides });

const need = (shiftDayId: number, day: string, overrides: Partial<CoverageNeedResultData> = {}): CoverageNeedResultData => ({
  ShiftId: 7,
  ShiftName: 'Station 1',
  ShiftDayId: shiftDayId,
  Day: day,
  StartsOn: `${day}T07:00:00Z`,
  EndsOn: `${day}T19:00:00Z`,
  Kind: CoverageNeedKind.GroupRole,
  GroupId: 3,
  GroupName: 'Engine 1',
  RoleId: 4,
  RoleName: 'Driver',
  Required: 2,
  Filled: 1,
  Shortfall: 1,
  AvailableCount: 3,
  AlertId: null,
  ...overrides,
});

const alert = (alertId: number, day: string, overrides: Partial<CoverageAlertResultData> = {}): CoverageAlertResultData => ({
  AlertId: alertId,
  ShiftId: 7,
  ShiftName: 'Station 1',
  ShiftDayId: 900 + alertId,
  Day: day,
  StartsOn: `${day}T07:00:00Z`,
  EndsOn: `${day}T19:00:00Z`,
  Kind: CoverageNeedKind.MinimumComplement,
  Required: 4,
  Filled: 2,
  Shortfall: 2,
  FirstSeenOn: '2099-01-01T10:00:00Z',
  LastSeenOn: '2099-01-01T12:00:00Z',
  NotifiedOn: null,
  ...overrides,
});

const lookAhead = (overrides: Partial<CoverageLookAheadResultData> = {}): CoverageLookAheadResultData => ({
  FromDate: '2099-01-05',
  ToDate: '2099-01-18',
  Needs: [
    need(812, '2099-01-06', { AlertId: 1 }),
    need(812, '2099-01-06', { Kind: CoverageNeedKind.Position, PositionId: 9, PositionName: 'Officer', GroupId: null, GroupName: null, RoleId: null, RoleName: null, Required: 1, Filled: 0, Shortfall: 1 }),
    need(813, '2099-01-05', { Kind: CoverageNeedKind.MinimumComplement, GroupId: null, GroupName: null, RoleId: null, RoleName: null, Required: 5, Filled: 3, Shortfall: 2, AvailableCount: 0 }),
  ],
  OpenAlerts: [alert(2, '2099-01-07', { NotifiedOn: '2099-01-01T11:00:00Z' }), alert(1, '2099-01-06')],
  ...overrides,
});

const store = {
  fetchAccess: jest.fn(async () => null),
  fetchLookAhead: jest.fn(async (_days: number) => null),
};

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  jest.mocked(router.push).mockClear();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  // Focus = mount (expo-router's focus effect without a navigator).
  jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
  featureFlagsStore.setState({ flags: FLAGS, isLoaded: true });
  useShiftCoverageStore.setState({ ...store, status: 'available', access: access(), lookAhead: lookAhead(), lookAheadDays: null, loading: {}, errors: {} });
});

describe('coverage lib', () => {
  it('names what a need counts', () => {
    expect(coverageNeedLabel(t, { Kind: CoverageNeedKind.GroupRole, GroupName: 'Engine 1', RoleName: 'Driver', PositionName: null })).toBe('coverage.need.group_role:Driver,Engine 1');
    expect(coverageNeedLabel(t, { Kind: CoverageNeedKind.GroupRole, GroupName: null, RoleName: 'Driver', PositionName: null })).toBe('Driver');
    expect(coverageNeedLabel(t, { Kind: CoverageNeedKind.GroupRole, GroupName: null, RoleName: '', PositionName: null })).toBe('coverage.need.unnamed');
    expect(coverageNeedLabel(t, { Kind: CoverageNeedKind.Position, GroupName: null, RoleName: null, PositionName: 'Officer' })).toBe('coverage.need.position:Officer');
    expect(coverageNeedLabel(t, { Kind: CoverageNeedKind.MinimumComplement, GroupName: null, RoleName: null, PositionName: null })).toBe('coverage.need.minimum');
  });

  it('groups needs by day, soonest first, adding up each day’s shortfall', () => {
    const days = groupNeedsByDay(lookAhead().Needs);
    expect(days.map((day) => [day.day, day.shortfall, day.needs.length])).toEqual([
      ['2099-01-05', 2, 1],
      ['2099-01-06', 2, 2],
    ]);
    expect(groupNeedsByDay([])).toEqual([]);
  });

  it('orders open alerts by day, then start, then the largest shortfall', () => {
    const sorted = sortAlerts([alert(1, '2099-01-07'), alert(2, '2099-01-06', { Shortfall: 1 }), alert(3, '2099-01-06', { Shortfall: 3 })]);
    expect(sorted.map((entry) => entry.AlertId)).toEqual([3, 2, 1]);
  });

  it('builds its route and nav entry', () => {
    expect(coverageRoutes.lookAhead()).toBe('/shifts/look-ahead');
    expect(coverageRoutes.lookAhead('alerts')).toBe('/shifts/look-ahead?tab=alerts');
    expect(COVERAGE_DAY_CHOICES).toEqual([7, 14, 31]);
    expect(coverageNav[0]).toEqual(expect.objectContaining({ id: 'coverage', href: '/shifts/look-ahead', requiresFlag: 'Shifts.Coverage', requiresModule: 'shifts' }));
  });

  it('has every string it names, in the shared English translations too', () => {
    const prefixed = (prefix: string, values: Readonly<Record<string, string>>) => Object.fromEntries(Object.entries(values).map(([key, value]) => [`${prefix}${key}`, value]));
    const { need: needs, alert: alerts, ...top } = commonEnglish.coverage;

    expect({ ...prefixed('coverage.', top), ...prefixed('coverage.need.', needs), ...prefixed('coverage.alert.', alerts) }).toEqual(strings);
  });
});

describe('coverage gating', () => {
  it('decides visibility from the Shifts module, the flag and the access answer', () => {
    const base = { hasModule: true, flags: 'enabled' as const, status: 'available' as const };
    expect(coverageVisibility(base)).toBe('visible');
    expect(coverageVisibility({ ...base, hasModule: false })).toBe('hidden');
    expect(coverageVisibility({ ...base, flags: 'disabled' })).toBe('hidden');
    expect(coverageVisibility({ ...base, flags: 'unknown' })).toBe('loading');
    expect(coverageVisibility({ ...base, status: 'unknown' })).toBe('loading');
    expect(coverageVisibility({ ...base, status: 'unavailable' })).toBe('hidden');
    expect(coverageVisibility({ ...base, status: 'unavailable', rechecking: true })).toBe('loading');
  });

  it('sends the member home without Shifts.Coverage, reading nothing', async () => {
    featureFlagsStore.setState({ flags: { 'Shifts.Coverage': { enabled: false } }, isLoaded: true });
    await render(<CoverageScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(store.fetchLookAhead).not.toHaveBeenCalled();
  });

  it('tells a member who supervises no shifts that it is for supervisors, and reads nothing', async () => {
    useShiftCoverageStore.setState({ access: access({ CanView: false }) });
    await render(<CoverageScreen />);
    expect(screen.getByTestId('coverage-not-allowed')).toBeTruthy();
    expect(store.fetchLookAhead).not.toHaveBeenCalled();
  });

  it('waits for the first access answer, and offers another try when it fails', async () => {
    useShiftCoverageStore.setState({ status: 'unknown', access: null });
    await render(<CoverageScreen />);
    expect(screen.getByTestId('coverage-gate-loading')).toBeTruthy();
    expect(store.fetchAccess).toHaveBeenCalled();

    await act(async () => useShiftCoverageStore.setState({ errors: { access: { code: 'network', messageKey: 'errors.data.network' } } }));
    await waitFor(() => expect(screen.getByTestId('coverage-gate-failed')).toBeTruthy());
  });
});

describe('coverage screen', () => {
  it('lists the short shift days ahead, each need opening its shift day', async () => {
    await render(<CoverageScreen />);

    expect(store.fetchLookAhead).toHaveBeenCalledWith(14, { bypassCache: true });
    expect(screen.getByTestId('coverage-range')).toHaveTextContent(/coverage.range:/);
    expect(screen.getByTestId('coverage-day-2099-01-05')).toHaveTextContent(/coverage.short:2/);
    expect(screen.getByTestId('coverage-need-812-0-3-4-0')).toHaveTextContent(/coverage.need.group_role:Driver,Engine 1/);
    expect(screen.getByTestId('coverage-need-812-0-3-4-0')).toHaveTextContent(/coverage.filled:1,2/);
    expect(screen.getByTestId('coverage-need-812-0-3-4-0')).toHaveTextContent(/coverage.available:3/);
    expect(screen.getByTestId('coverage-need-alert-812-0-3-4-0')).toHaveTextContent('coverage.alerted');
    expect(screen.getByTestId('coverage-need-812-1-0-0-9')).toHaveTextContent(/coverage.need.position:Officer/);
    expect(screen.queryByTestId('coverage-need-alert-812-1-0-0-9')).toBeNull();
    expect(screen.getByTestId('coverage-need-813-2-0-0-0')).toHaveTextContent(/coverage.need.minimum/);

    await fireEvent.press(screen.getByTestId('coverage-need-813-2-0-0-0'));
    expect(router.push).toHaveBeenCalledWith('/shifts/day/813');
  });

  it('reads a longer look-ahead when one is picked', async () => {
    await render(<CoverageScreen />);
    await fireEvent.press(screen.getByTestId('coverage-days-31'));
    await waitFor(() => expect(store.fetchLookAhead).toHaveBeenLastCalledWith(31, { bypassCache: true }));
  });

  it('lists the open alerts, soonest first, with whether supervisors were told', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ tab: 'alerts' });
    await render(<CoverageScreen />);

    expect(screen.getByTestId('coverage-alert-1')).toHaveTextContent(/coverage.filled:2,4/);
    expect(screen.getByTestId('coverage-alert-notified-1')).toHaveTextContent('coverage.alert.not_notified');
    expect(screen.getByTestId('coverage-alert-notified-2')).toHaveTextContent(/coverage.alert.notified:/);
    await fireEvent.press(screen.getByTestId('coverage-alert-2'));
    expect(router.push).toHaveBeenCalledWith('/shifts/day/902');
  });

  it('says when every shift day ahead is covered and no alert is open', async () => {
    useShiftCoverageStore.setState({ lookAhead: lookAhead({ Needs: [], OpenAlerts: [] }) });
    await render(<CoverageScreen />);
    expect(screen.getByTestId('coverage-short-empty')).toBeTruthy();
  });

  it('offers another try when the look-ahead could not be read', async () => {
    useShiftCoverageStore.setState({ lookAhead: null, errors: { lookAhead: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<CoverageScreen />);
    await waitFor(() => expect(screen.getByTestId('coverage-short-failed')).toBeTruthy());
  });
});
