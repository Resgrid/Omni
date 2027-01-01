import '../../status/__tests__/test-setup';

import { securityStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { usePersonnelStatusStore, usePersonnelStore, useUnitsStore, useUnitStatusStore } from '@resgrid/data';
import { setDepartmentConfig } from '@resgrid/features/department-config';
import { ActionBaseTypes, StaffingBaseTypes } from '@resgrid/features/status';
import { UnitDetailScreen, UnitsListScreen, useUnitsViewStore } from '@resgrid/features/units';
import { type DepartmentRightsResultData, GetConfigResultData, type PersonnelInfoResultData, type UnitInfoResultData } from '@resgrid/models';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import React from 'react';
import { StyleSheet } from 'react-native';

import dispatchManifest from '../../../../../apps/omni/variants/dispatch/variant.json';
import { usePersonnelViewStore } from '../hooks/use-personnel-view-store';
import { filterPersonnel } from '../lib/personnel-filters';
import PersonnelDetailScreen from '../screens/personnel-detail';
import PersonnelListScreen from '../screens/personnel-list';

const mockCapabilities = { status: { subject: 'personnel', onBehalf: true, staffing: true } };
jest.mock('@resgrid/config', () => ({
  ...jest.requireActual('@resgrid/config'),
  useCapability: (key: keyof typeof mockCapabilities) => mockCapabilities[key],
}));

const unit = (UnitId: string, Name: string, extra: Partial<UnitInfoResultData> = {}): UnitInfoResultData =>
  ({ UnitId, Name, Type: 'Engine', Roles: [], CurrentStatus: 'Available', CurrentStatusColor: '#00aa00', ...extra }) as UnitInfoResultData;
const person = (UserId: string, FirstName: string, extra: Partial<PersonnelInfoResultData> = {}): PersonnelInfoResultData =>
  ({
    UserId,
    FirstName,
    LastName: 'Smith',
    Roles: [],
    EmailAddress: `${FirstName.toLowerCase()}@example.org`,
    MobilePhone: '555-0100',
    IdentificationNumber: 'ID-7',
    Status: 'Available',
    ...extra,
  }) as PersonnelInfoResultData;

const setRights = (canViewPII: boolean) => securityStore.setState({ rights: { CanViewPII: canViewPII } as DepartmentRightsResultData });

beforeEach(() => {
  // The units list reads the variant's modules (navigation ETAs show in Dispatch and BigBoard).
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(dispatchManifest));
  (router.push as jest.Mock).mockClear();
  useUnitsViewStore.setState({ query: '', selectedFilters: [], availability: 'all' });
  usePersonnelViewStore.setState({ query: '', selectedFilters: [], availability: 'all' });
  useUnitsStore.setState({
    unitInfos: [
      unit('u1', 'Engine 1', { CurrentStatusBaseType: ActionBaseTypes.InQuarters }),
      unit('u2', 'Medic 2', { CurrentStatus: 'Transporting', CurrentStatusBaseType: ActionBaseTypes.Transporting, CurrentDestinationName: 'General Hospital' }),
    ],
    filterOptions: [
      { Id: 'G:1', Type: 'Groups', Name: 'Station 1' },
      { Id: 'G:2', Type: 'Groups', Name: 'Station 2' },
    ],
    filteredUnitInfos: [],
    unitInfosFilter: null,
    fetchUnitInfos: jest.fn(async () => undefined),
    fetchFilterOptions: jest.fn(async () => undefined),
  });
  useUnitStatusStore.setState({ queuedStatuses: {} });
  usePersonnelStore.setState({
    personnel: [person('p1', 'Alex', { StatusBaseType: ActionBaseTypes.Responding, Status: 'Responding' }), person('p2', 'Blair', { StaffingBaseType: StaffingBaseTypes.OffDuty, Staffing: 'Off Duty' })],
    filterOptions: [],
    fetchPersonnel: jest.fn(async () => undefined),
    getPersonnelFilterOptions: jest.fn(async () => undefined),
  });
  usePersonnelStatusStore.setState({ queuedWrites: {} });
});

describe('UnitsListScreen', () => {
  it('filters by availability meaning and search, and opens the unit detail', async () => {
    await render(<UnitsListScreen />);
    expect(screen.getByTestId('unit-card-u1')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('units-availability-committed'));
    expect(screen.queryByTestId('unit-card-u1')).toBeNull();
    expect(screen.getByTestId('unit-card-u2')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('units-availability-all'));
    await fireEvent.changeText(screen.getByTestId('units-search'), 'engine 1');
    expect(screen.queryByTestId('unit-card-u2')).toBeNull();
    await fireEvent.press(screen.getByTestId('unit-card-u1'));
    expect(router.push).toHaveBeenCalledWith('/units/u1');
  });

  it('keeps the availability chips to their own height instead of sharing the screen with the list', async () => {
    await render(<UnitsListScreen />);
    expect(StyleSheet.flatten(screen.getByTestId('units-availability').props.style)).toMatchObject({ flexGrow: 0 });
  });

  it('applies a server filter option through activeFilter', async () => {
    await render(<UnitsListScreen />);
    await fireEvent.press(screen.getByTestId('units-filter-button'));
    await fireEvent.press(screen.getByTestId('units-filter-sheet-option-G:1', { includeHiddenElements: true }));
    expect(useUnitsStore.getState().fetchUnitInfos).toHaveBeenLastCalledWith({ activeFilter: 'G:1', bypassCache: false });
    // Core splits the filter on `|`.
    await fireEvent.press(screen.getByTestId('units-filter-sheet-option-G:2', { includeHiddenElements: true }));
    expect(useUnitsStore.getState().fetchUnitInfos).toHaveBeenLastCalledWith({ activeFilter: 'G:1|G:2', bypassCache: false });
    // The whole roster is not what the filter answered, so it is not shown as if it were.
    expect(screen.queryByTestId('unit-card-u1')).toBeNull();
  });

  it('retries a failed load from the error state, without leaving the screen', async () => {
    useUnitsStore.setState({ unitInfos: [], errors: { unitInfos: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<UnitsListScreen />);
    expect(screen.getByTestId('units-empty')).toHaveTextContent(/common\.errorOccurred/);

    await fireEvent.press(screen.getByTestId('units-empty-retry'));
    expect(useUnitsStore.getState().fetchUnitInfos).toHaveBeenLastCalledWith({ activeFilter: '', bypassCache: true });
  });

  it('refetches from the empty state', async () => {
    useUnitsStore.setState({ unitInfos: [], errors: {} });
    await render(<UnitsListScreen />);

    await fireEvent.press(screen.getByTestId('units-empty-retry'));
    expect(useUnitsStore.getState().fetchUnitInfos).toHaveBeenLastCalledWith({ activeFilter: '', bypassCache: true });
  });

  it('marks a unit with a status queued on the device', async () => {
    useUnitStatusStore.setState({ queuedStatuses: { e1: { localId: 'e1', unitId: 'u1', statusType: '3', respondingTo: '', respondingToType: null, note: '', createdAt: 1, state: 'queued' } } });
    await render(<UnitsListScreen />);
    expect(screen.getByTestId('unit-card-u1-status-pending')).toBeTruthy();
  });
});

describe('status times', () => {
  // The same instant for a unit and a person reads as the same time: the department's, whatever zone the device is in.
  beforeEach(() => setDepartmentConfig(Object.assign(new GetConfigResultData(), { TimeZoneId: 'India Standard Time' })));
  afterEach(() => setDepartmentConfig(null));

  it('shows a unit and a person in the department zone', async () => {
    useUnitsStore.setState({ unitInfos: [unit('u1', 'Engine 1', { CurrentStatusTimestampUtc: '2026-12-29T21:27:37Z' })] });
    await render(<UnitDetailScreen unitId="u1" />);
    expect(screen.getByText(/Dec 30, 2026.*2:57\sAM/)).toBeTruthy();

    usePersonnelStore.setState({ personnel: [person('p1', 'Alex', { StatusTimestamp: '2026-12-30T02:57:37', StatusTimestampUtc: '2026-12-29T21:27:37Z' })] });
    await render(<PersonnelDetailScreen userId="p1" />);
    expect(screen.getByText(/Dec 30, 2026.*2:57\sAM/)).toBeTruthy();
  });

  it('shows the department wall clock an older server sends without a UTC time', async () => {
    usePersonnelStore.setState({ personnel: [person('p1', 'Alex', { StatusTimestamp: '2026-12-30T02:57:37' })] });
    await render(<PersonnelDetailScreen userId="p1" />);
    expect(screen.getByText(/Dec 30, 2026.*2:57\sAM/)).toBeTruthy();
  });
});

describe('UnitDetailScreen', () => {
  it('says "No Destination" only when the unit has none, not when an older server sent an id without its name', async () => {
    useUnitsStore.setState({ unitInfos: [unit('none', 'Engine 9'), unit('unnamed', 'Engine 8', { CurrentDestinationId: '38' })] });
    await render(<UnitDetailScreen unitId="none" />);
    expect(screen.getByText('status.no_destination')).toBeTruthy();

    await render(<UnitDetailScreen unitId="unnamed" />);
    expect(screen.queryByText('status.no_destination')).toBeNull();
  });

  it('shows status, destination and the on-behalf status button', async () => {
    await render(<UnitDetailScreen unitId="u2" />);
    expect(screen.queryByText('status.availability.committed')).toBeNull();
    expect(screen.getByText('General Hospital')).toBeTruthy();
    expect(screen.getByTestId('unit-detail-set-status')).toBeTruthy();
  });

  it('leaves the vehicle details card out when the unit has none', async () => {
    useUnitsStore.setState({ unitInfos: [unit('bare', 'Engine 9'), unit('full', 'Engine 8', { PlateNumber: 'RG-8' })] });
    await render(<UnitDetailScreen unitId="bare" />);
    expect(screen.queryByTestId('unit-detail-info')).toBeNull();

    await render(<UnitDetailScreen unitId="full" />);
    expect(screen.getByTestId('unit-detail-info')).toHaveTextContent(/RG-8/);
  });

  it('shows not found for an unknown unit, with a retry that reloads the units', async () => {
    useUnitsStore.setState({ unitInfos: [] });
    await render(<UnitDetailScreen unitId="missing" />);
    expect(screen.getByTestId('unit-detail-missing')).toBeTruthy();

    jest.mocked(useUnitsStore.getState().fetchUnitInfos).mockClear();
    await fireEvent.press(screen.getByTestId('unit-detail-missing-retry'));
    expect(useUnitsStore.getState().fetchUnitInfos).toHaveBeenCalledWith({ bypassCache: true });
  });
});

describe('Personnel', () => {
  it('hides email and phone without CanViewPII and never matches them in search', async () => {
    setRights(false);
    await render(<PersonnelListScreen />);
    expect(screen.queryByTestId('personnel-card-p1-email')).toBeNull();
    expect(screen.queryByTestId('personnel-card-p1-phone')).toBeNull();
    expect(filterPersonnel(usePersonnelStore.getState().personnel, { query: 'alex@example', availability: 'all' }, false)).toHaveLength(0);
  });

  it('shows contact details with CanViewPII', async () => {
    setRights(true);
    await render(<PersonnelListScreen />);
    expect(screen.getByTestId('personnel-card-p1-email')).toHaveTextContent('alex@example.org');
    expect(filterPersonnel(usePersonnelStore.getState().personnel, { query: 'alex@example', availability: 'all' }, true)).toHaveLength(1);
  });

  it('filters by status meaning and opens the member', async () => {
    setRights(true);
    await render(<PersonnelListScreen />);
    await fireEvent.press(screen.getByTestId('personnel-availability-committed'));
    expect(screen.queryByTestId('personnel-card-p2')).toBeNull();
    await fireEvent.press(screen.getByTestId('personnel-card-p1'));
    expect(router.push).toHaveBeenCalledWith('/personnel/p1');
  });

  it('detail hides the contact block without CanViewPII and offers on-behalf status and staffing', async () => {
    setRights(false);
    await render(<PersonnelDetailScreen userId="p1" />);
    expect(screen.queryByTestId('personnel-detail-contact')).toBeNull();
    expect(screen.queryByText('ID-7')).toBeNull();
    expect(screen.getByTestId('personnel-detail-set-status')).toBeTruthy();
    expect(screen.getByTestId('personnel-detail-set-staffing')).toBeTruthy();
  });

  it('detail shows the status and staffing names alone, with no availability word beside them', async () => {
    usePersonnelStore.setState((state) => ({ personnel: state.personnel.map((row) => ({ ...row, Status: 'Standing By', StatusBaseType: 0, Staffing: 'Day Crew', StaffingBaseType: 0 })) }));
    await render(<PersonnelDetailScreen userId="p1" />);
    expect(screen.getByTestId('personnel-detail-status')).toHaveTextContent(/^personnel\.statusStanding By$/);
    expect(screen.getByTestId('personnel-detail-staffing')).toHaveTextContent(/^personnel\.staffingDay Crew$/);
  });

  it('detail shows contact details with CanViewPII', async () => {
    setRights(true);
    await render(<PersonnelDetailScreen userId="p1" />);
    expect(screen.getByTestId('personnel-detail-contact')).toBeTruthy();
    expect(screen.getByText('ID-7')).toBeTruthy();
  });
});
