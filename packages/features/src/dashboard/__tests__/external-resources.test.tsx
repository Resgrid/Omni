import './test-setup';

import { usePersonnelStore, useUnitsStore } from '@resgrid/data';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { pin } from '../../map/__tests__/fixtures';
import { PersonnelStatusSummaryWidget } from '../components/widgets/personnel-option-summary-widget';
import { PersonnelWidget } from '../components/widgets/personnel-widget';
import { UnitAlertsWidget } from '../components/widgets/unit-alerts-widget';
import { UnitsSummaryWidget } from '../components/widgets/units-summary-widget';
import { UnitsWidget } from '../components/widgets/units-widget';
import { useWidgetSettingsStore } from '../hooks/use-widget-settings-store';
import { filterMapPins } from '../lib/map-pins';
import { DEFAULT_WIDGET_SETTINGS, normalizeWidgetSettings } from '../lib/widget-settings';
import ConfigureDashboardScreen from '../screens/configure-dashboard';
import { setConfig, stubDataStores, utcAgo } from './fixtures';

const props = { isEditMode: false, width: 600, height: 400 };
const DISPATCHED = 6;

// SAFETY: the widgets read only these fields.
const unit = (UnitId: string, IsExternal?: boolean) =>
  ({ UnitId, IsExternal, Name: `Unit ${UnitId}`, GroupId: '1', CurrentStatus: 'Dispatched', CurrentStatusBaseType: DISPATCHED, CurrentStatusTimestampUtc: utcAgo(600), CurrentUnitStateId: Number(UnitId) }) as never;

// SAFETY: the widgets read only these fields.
const person = (UserId: string, IsExternal?: boolean) =>
  ({ UserId, IsExternal, FirstName: UserId, LastName: 'Medic', GroupId: '1', StatusId: '1', StatusBaseType: 0, Status: 'Available', Staffing: 'On', Roles: [] }) as never;

const showExternal = () => act(() => useWidgetSettingsStore.getState().updateSettings('board', { showExternal: true }));

beforeEach(() => {
  stubDataStores();
  useWidgetSettingsStore.getState().resetAllSettings();
  setConfig({ UnitStatusThresholds: [{ BaseType: DISPATCHED, WarnSeconds: 120, AlertSeconds: 240 }], UnitStatusAlertNoteRequirement: 0 });
  useUnitsStore.setState({ unitInfos: [unit('1'), unit('2', true)] });
  // SAFETY: the summary reads only these fields of a status option.
  usePersonnelStore.setState({ personnel: [person('own'), person('partner', true)], statusOptions: [{ Id: 1, Text: 'Available', BaseType: 0 } as never] });
});

describe('external resources on the board', () => {
  it('lists and counts the own units and people until the board shows external ones', async () => {
    await render(
      <>
        <UnitsWidget {...props} />
        <UnitsSummaryWidget {...props} />
        <PersonnelWidget {...props} />
        <PersonnelStatusSummaryWidget {...props} />
      </>
    );

    expect(screen.queryByText('Unit 2')).toBeNull();
    expect(screen.queryByText('partner Medic')).toBeNull();
    expect(screen.getByTestId('units-summary-total')).toHaveTextContent(/1$/);
    expect(screen.getByTestId('personnel-status-summary-widget-row-1')).toHaveTextContent(/1$/);

    await showExternal();

    expect(screen.getByText('Unit 2')).toBeTruthy();
    expect(screen.getByText('partner Medic')).toBeTruthy();
    expect(screen.getByTestId('units-summary-total')).toHaveTextContent(/2$/);
    expect(screen.getByTestId('personnel-status-summary-widget-row-1')).toHaveTextContent(/2$/);
  });

  it('raises status timers for the own units only', async () => {
    await render(<UnitAlertsWidget {...props} />);

    expect(screen.getAllByTestId('unit-alert-alert')).toHaveLength(1);
    await showExternal();
    expect(screen.getAllByTestId('unit-alert-alert')).toHaveLength(2);
  });

  it('drops external pins from the map, never calls', () => {
    const pins = [pin('c1', 0), pin('u1', 1), pin('u2', 1, { IsExternal: true }), pin('s3', 2, { IsExternal: true })];

    expect(filterMapPins(pins, DEFAULT_WIDGET_SETTINGS.map, false).map((entry) => entry.Id)).toEqual(['c1', 'u1']);
    expect(filterMapPins(pins, DEFAULT_WIDGET_SETTINGS.map, true)).toHaveLength(4);
  });

  it('is off on boards saved before the setting', () => {
    expect(normalizeWidgetSettings({ units: { showType: false } }).board).toEqual({ showExternal: false });
    expect(normalizeWidgetSettings({ board: { showExternal: true } }).board).toEqual({ showExternal: true });
  });
});

describe('the board setting', () => {
  it('is offered in the affected widgets of departments with an external group, once for the whole board', async () => {
    // SAFETY: the settings read only the id, name and flag of a group.
    usePersonnelStore.setState({ groups: [{ GroupId: '1', Name: 'Own' } as never, { GroupId: '2', Name: 'Partner', IsExternal: true } as never] });
    await render(<ConfigureDashboardScreen initialWidget="units" />);

    await fireEvent(screen.getByTestId('setting-board-showExternal'), 'valueChange', true);
    expect(useWidgetSettingsStore.getState().board.showExternal).toBe(true);

    await fireEvent.press(screen.getByTestId('configure-tab-map'));
    expect(screen.getByTestId('setting-board-showExternal').props.value).toBe(true);

    await fireEvent.press(screen.getByTestId('configure-tab-calls'));
    expect(screen.queryByTestId('setting-board-showExternal')).toBeNull();
  });

  it('is not offered without external groups', async () => {
    // SAFETY: as above.
    usePersonnelStore.setState({ groups: [{ GroupId: '1', Name: 'Own' } as never] });
    await render(<ConfigureDashboardScreen initialWidget="units" />);

    expect(screen.queryByTestId('setting-board-showExternal')).toBeNull();
  });
});
