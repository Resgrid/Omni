/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories run lazily, so they require modules inside. */
import '../../calls/__tests__/test-setup';

import { useMapMarkersStore, usePersonnelStore, useUnitsStore, useUnitStatusAlertsStore } from '@resgrid/data';
import { useDepartmentConfigStore } from '@resgrid/features/department-config';
import type { PersonnelInfoResultData, UnitInfoResultData } from '@resgrid/models';
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { activateVariant, setRights } from '../../calls/__tests__/test-utils';
import { ConsoleMap } from '../components/console-map';
import { PersonnelPanel } from '../components/personnel-panel';
import { StatsHeader } from '../components/stats-header';
import { UnitTimerActivity } from '../components/unit-timer-activity';
import { UnitsPanel } from '../components/units-panel';
import { ViewToggles } from '../components/view-toggles';
import { useConsoleStore } from '../hooks/use-console-store';
import { useDashboardViewStore } from '../hooks/use-dashboard-view-store';
import { type ConsoleCallFilter, filterConsolePersonnel, filterConsolePins, filterConsoleUnits } from '../lib/console-filters';

jest.mock('@resgrid/maps', () => {
  const { Text, View } = require('react-native');
  const mockReact = require('react');

  return {
    ...jest.requireActual('@resgrid/maps/lib/pin-ids'),
    ...jest.requireActual('@resgrid/maps/lib/poi'),
    MapView: ({ children }: { children?: unknown }) => mockReact.createElement(View, null, children),
    Camera: () => null,
    MapPins: ({ pins }: { pins: { Id: string }[] }) => mockReact.createElement(Text, { testID: 'mock-pins' }, pins.map((pin) => pin.Id).join(',')),
    TrafficLayer: () => null,
    MapTrafficButton: () => null,
    GeoJsonMapLayer: () => null,
    OfflineDepartmentLayers: () => null,
    useMapCapabilities: () => ({ layers: false, customIndoor: false, navigationInApp: false }),
    useMapStyle: () => ({ isAvailable: true, status: 'ready' }),
    useMapCenter: () => ({ latitude: 51, longitude: 3, zoomLevel: 9 }),
  };
});

const DISPATCHED = 6;

// SAFETY: the console reads only these fields of a unit row.
const unit = (UnitId: string, overrides: Partial<UnitInfoResultData> = {}) =>
  ({
    UnitId,
    Name: `U${UnitId}`,
    Type: 'Ambulance',
    GroupName: 'Group',
    CurrentStatus: 'Available',
    CurrentStatusBaseType: 0,
    CurrentStatusTimestampUtc: new Date().toISOString(),
    CurrentUnitStateId: Number(UnitId),
    CurrentDestinationId: '',
    ActiveCallId: null,
    Roles: [],
    CustomStatusSetId: '',
    ...overrides,
  }) as never;

// SAFETY: the console reads only these fields of a personnel row.
const person = (UserId: string, overrides: Partial<PersonnelInfoResultData> = {}) =>
  ({ UserId, FirstName: 'Pat', LastName: UserId, GroupName: 'Group', Status: 'Available', StatusBaseType: 0, Staffing: 'On shift', StaffingBaseType: 4, StatusDestinationId: '', Roles: [], ...overrides }) as never;

// SAFETY: the pin filter reads only the id and the flag; the map is a fake.
const pin = (Id: string, IsExternal?: boolean) => ({ Id, IsExternal, Latitude: 51, Longitude: 3 }) as never;

const UNITS = [unit('1'), unit('2', { IsExternal: true }), unit('3', { IsExternal: true })];
const PEOPLE = [person('own'), person('partner', { IsExternal: true })];
const PINS = [pin('c9'), pin('u1'), pin('u2', true), pin('u3', true), pin('s4', true), pin('pown'), pin('ppartner', true)];

// External unit 2 was dispatched to call 9. SAFETY: the on-call check reads only a dispatch's type, id and name.
const ON_CALL: ConsoleCallFilter = { callId: '9', dispatches: [{ Id: '2', Type: 'Unit', Name: 'U2' } as never] };

const noop = jest.fn(async () => undefined);

beforeEach(() => {
  activateVariant('dispatch');
  setRights({ CanViewPII: true });
  useConsoleStore.setState(useConsoleStore.getInitialState());
  useDashboardViewStore.setState(useDashboardViewStore.getInitialState());
  useUnitsStore.setState({ unitInfos: UNITS, loading: {}, errors: {}, fetchUnitInfos: noop });
  usePersonnelStore.setState({ personnel: PEOPLE, loading: {}, errors: {}, fetchPersonnel: noop });
  useMapMarkersStore.setState({ markers: PINS, centerLatitude: 51, centerLongitude: 3, zoomLevel: 11, fetchMarkers: noop });
  useUnitStatusAlertsStore.setState({ acknowledgements: {} });
});

describe('external resources in the console filters', () => {
  const all = { query: '', availableOnly: false, showExternal: false, callFilter: null };

  it('lists the own resources, everyone when external ones are shown, and external ones on the filtered call', () => {
    expect(filterConsoleUnits(UNITS, all).map((row) => row.UnitId)).toEqual(['1']);
    expect(filterConsoleUnits(UNITS, { ...all, query: 'U2' })).toEqual([]);
    expect(filterConsoleUnits(UNITS, { ...all, showExternal: true })).toHaveLength(3);
    expect(filterConsoleUnits(UNITS, { ...all, callFilter: ON_CALL }).map((row) => row.UnitId)).toEqual(['2']);
    expect(filterConsolePersonnel(PEOPLE, all).map((row) => row.UserId)).toEqual(['own']);
    expect(filterConsolePersonnel(PEOPLE, { ...all, showExternal: true })).toHaveLength(2);
  });

  it('draws the same resources on the map', () => {
    const ids = (options: { showExternal: boolean; callFilter: ConsoleCallFilter | null }) => filterConsolePins(PINS, UNITS, PEOPLE, options).map((entry) => entry.Id);

    expect(ids({ showExternal: false, callFilter: null })).toEqual(['c9', 'u1', 'pown']);
    expect(ids({ showExternal: false, callFilter: ON_CALL })).toEqual(['c9', 'u1', 'u2', 'pown']);
    expect(ids({ showExternal: true, callFilter: null })).toHaveLength(PINS.length);
  });
});

describe('external resources on the console', () => {
  it('hides them from the panels and the map until "Show external" is on', async () => {
    await render(
      <>
        <ViewToggles />
        <UnitsPanel callFilter={null} onSelectUnit={jest.fn()} />
        <PersonnelPanel callFilter={null} onSelectPersonnel={jest.fn()} />
        <ConsoleMap />
      </>
    );

    expect(screen.queryByText('U2')).toBeNull();
    expect(screen.queryByText('Pat partner')).toBeNull();
    expect(screen.getByTestId('mock-pins')).toHaveTextContent('c9,u1,pown');

    await fireEvent.press(screen.getByTestId('toggle-show-external'));

    expect(screen.getByText('U2')).toBeTruthy();
    expect(screen.getByTestId('mock-pins')).toHaveTextContent('c9,u1,u2,u3,s4,pown,ppartner');
  });

  it('offers the toggle only to departments with external resources', async () => {
    useUnitsStore.setState({ unitInfos: [unit('1')] });
    usePersonnelStore.setState({ personnel: [person('own')] });
    await render(<ViewToggles />);

    expect(screen.getByTestId('toggle-available-only')).toBeTruthy();
    expect(screen.queryByTestId('toggle-show-external')).toBeNull();
  });

  it('keeps the toggle while it is on, so it can be turned off once the external resources are gone', async () => {
    useUnitsStore.setState({ unitInfos: [unit('1')] });
    usePersonnelStore.setState({ personnel: [person('own')] });
    useDashboardViewStore.setState({ showExternal: true });
    await render(<ViewToggles />);

    await fireEvent.press(screen.getByTestId('toggle-show-external'));
    expect(useDashboardViewStore.getState().showExternal).toBe(false);
    expect(screen.queryByTestId('toggle-show-external')).toBeNull();
  });

  it('keeps external units out of the timer count and the activity log, also when they are shown later', async () => {
    const overdue = { CurrentStatusBaseType: DISPATCHED, CurrentStatusTimestampUtc: new Date(Date.now() - 600_000).toISOString() };
    const stats = { activeCalls: 0, scheduledCalls: 0, unitsAvailable: 0, personnelAvailable: 0, personnelOnDuty: 0 };

    // SAFETY: the timers read only the thresholds and the note rule of the department config.
    useDepartmentConfigStore.setState({ config: { UnitStatusThresholds: [{ BaseType: DISPATCHED, WarnSeconds: 120, AlertSeconds: 240 }], UnitStatusAlertNoteRequirement: 0 } as never });

    const view = (
      <>
        <StatsHeader stats={stats} pendingCalls={0} extremeAlerts={0} severeAlerts={0} showClock={false} />
        <UnitTimerActivity />
      </>
    );

    const { rerender } = await render(view);

    useUnitsStore.setState({ unitInfos: [unit('1', overdue), unit('2', { IsExternal: true, ...overdue })] });
    await rerender(view);

    expect(screen.getByTestId('stat-unit-timers-alert-value')).toHaveTextContent('1');
    expect(useConsoleStore.getState().activityLog.map((entry) => entry.metadata?.unitId)).toEqual(['1']);

    useDashboardViewStore.setState({ showExternal: true });
    await rerender(view);

    expect(screen.getByTestId('stat-unit-timers-alert-value')).toHaveTextContent('2');
    expect(useConsoleStore.getState().activityLog).toHaveLength(1);
  });
});
