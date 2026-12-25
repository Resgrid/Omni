import '../../status/__tests__/test-setup';

import { useWeatherAlertsStore } from '@resgrid/data';
import { type WeatherAlertResultData } from '@resgrid/models';
import { emitRealtimeEvent } from '@resgrid/realtime';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import React from 'react';
import { StyleSheet, Text } from 'react-native';

import { weatherAlertsRoutes } from '../routes';
import WeatherAlertDetailScreen from '../screens/weather-alert-detail';
import WeatherAlertSettingsScreen from '../screens/weather-alert-settings';
import WeatherAlertsListScreen from '../screens/weather-alerts-list';

const mockCapabilities = { weatherAlerts: { admin: false } };

jest.mock('@resgrid/config', () => ({
  ...jest.requireActual('@resgrid/config'),
  useCapability: (key: keyof typeof mockCapabilities) => mockCapabilities[key],
}));

const alert = (WeatherAlertId: string, Event: string, Severity: number, extra: Partial<WeatherAlertResultData> = {}): WeatherAlertResultData =>
  ({
    WeatherAlertId,
    Event,
    Severity,
    Status: 0,
    AlertCategory: 0,
    Urgency: 0,
    Certainty: 0,
    Headline: `${Event} headline`,
    AreaDescription: 'Denver County',
    EffectiveUtc: '2026-10-31T10:00:00Z',
    CenterGeoLocation: '39.7,-104.9',
    ...extra,
  }) as WeatherAlertResultData;

const admin = {
  fetchSettings: jest.fn(async () => undefined),
  fetchSources: jest.fn(async () => undefined),
  fetchZones: jest.fn(async () => undefined),
  saveSource: jest.fn(async () => true),
  handleAlertReceived: jest.fn(async () => undefined),
  handleAlertExpired: jest.fn(),
};

beforeEach(() => {
  mockCapabilities.weatherAlerts.admin = false;
  (router.push as jest.Mock).mockClear();
  Object.values(admin).forEach((fn) => fn.mockClear());
  useWeatherAlertsStore.setState({
    alerts: [alert('a1', 'Tornado Warning', 0), alert('a2', 'Wind Advisory', 3), alert('a3', 'Flood Watch', 2)],
    alertDetailsById: {},
    settings: null,
    sources: [],
    zones: [],
    adminError: null,
    fetchActiveAlerts: jest.fn(async () => undefined),
    fetchAlertDetail: jest.fn(async (id: string) => useWeatherAlertsStore.getState().alerts.find((item) => item.WeatherAlertId === id) ?? null),
    ...admin,
  });
});

describe('WeatherAlertsListScreen', () => {
  it('filters by severity tab and opens the canonical detail route', async () => {
    await render(<WeatherAlertsListScreen />);
    expect(screen.getByText('weather_alerts.filter.all (3)')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('weather-severity-tab-0'));
    expect(screen.getByTestId('weather-alert-card-a1')).toBeTruthy();
    expect(screen.queryByTestId('weather-alert-card-a2')).toBeNull();

    await fireEvent.press(screen.getByTestId('weather-alert-card-a1'));
    expect(router.push).toHaveBeenCalledWith('/weather-alerts/a1');
  });

  it('keeps the severity tabs on screen when a tab has no alerts so the user can switch back', async () => {
    await render(<WeatherAlertsListScreen />);
    // The empty state fills the screen; a shrinkable tab bar would be squeezed to zero height above it.
    expect(StyleSheet.flatten(screen.getByTestId('weather-severity-tabs').props.style)).toMatchObject({ flexGrow: 0, flexShrink: 0 });

    await fireEvent.press(screen.getByTestId('weather-severity-tab-1'));
    expect(screen.getByTestId('weather-alerts-empty')).toBeTruthy();
    expect(screen.queryByTestId('weather-alerts-list')).toBeNull();

    await fireEvent.press(screen.getByTestId('weather-severity-tab-all'));
    expect(screen.queryByTestId('weather-alerts-empty')).toBeNull();
    expect(screen.getByTestId('weather-alert-card-a2')).toBeTruthy();
  });

  it('hides the settings entry without the admin capability and shows it with it', async () => {
    const { unmount } = await render(<WeatherAlertsListScreen />);
    expect(screen.queryByTestId('weather-alerts-settings-button')).toBeNull();
    await unmount();

    mockCapabilities.weatherAlerts.admin = true;
    await render(<WeatherAlertsListScreen />);
    await fireEvent.press(screen.getByTestId('weather-alerts-settings-button'));
    expect(router.push).toHaveBeenCalledWith(weatherAlertsRoutes.settings());
  });

  it('applies realtime weather pings to the store', async () => {
    await render(<WeatherAlertsListScreen />);
    emitRealtimeEvent('weatherAlertReceived', 'a9');
    emitRealtimeEvent('weatherAlertExpired', 'a2');
    expect(admin.handleAlertReceived).toHaveBeenCalledWith('a9');
    expect(admin.handleAlertExpired).toHaveBeenCalledWith('a2');
  });
});

describe('WeatherAlertDetailScreen', () => {
  it('shows severity and passes the centre to the map slot', async () => {
    const renderMap = jest.fn((_alert: WeatherAlertResultData, center: { latitude: number; longitude: number } | null) => <Text testID="weather-map">{center ? `${center.latitude}` : 'none'}</Text>);
    await render(<WeatherAlertDetailScreen alertId="a1" renderMap={renderMap} />);
    await waitFor(() => expect(screen.getByTestId('weather-map')).toHaveTextContent('39.7'));
    expect(screen.getByTestId('weather-alert-detail-severity')).toHaveTextContent('weather_alerts.severity.extreme');
  });

  it('refuses the reserved and unsafe ids', () => {
    expect(weatherAlertsRoutes.detail('settings')).toBeNull();
    expect(weatherAlertsRoutes.detail('a/b')).toBeNull();
  });
});

describe('a failed read', () => {
  it('is never shown as "no weather alerts"', async () => {
    useWeatherAlertsStore.setState({ alerts: [], errors: { alerts: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<WeatherAlertsListScreen />);
    expect(screen.getByTestId('weather-alerts-error')).toHaveTextContent(/errors\.data\.network/);
    expect(screen.queryByTestId('weather-alerts-empty')).toBeNull();
    await fireEvent.press(screen.getByTestId('weather-alerts-error-retry'));
    await waitFor(() => expect(useWeatherAlertsStore.getState().fetchActiveAlerts).toHaveBeenLastCalledWith({ bypassCache: true }));
  });
});

describe('WeatherAlertSettingsScreen', () => {
  const q = { includeHiddenElements: true } as const;
  const settings = { WeatherAlertsEnabled: false, MinimumSeverity: 0, AutoMessageSeverity: 0, CallIntegrationEnabled: true, AutoMessageSchedule: [], ExcludedEvents: 'Fog' };

  beforeEach(() => {
    mockCapabilities.weatherAlerts.admin = true;
    useWeatherAlertsStore.setState({ loading: {}, errors: {}, saveSettings: jest.fn(async () => true), saveZone: jest.fn(async () => true) });
  });

  it('offers nothing to save until the settings are read, and a retry when they cannot be', async () => {
    const failure = { code: 'network' as const, messageKey: 'errors.data.network' };
    useWeatherAlertsStore.setState({ errors: { settings: failure, zones: failure, sources: failure } });
    await render(<WeatherAlertSettingsScreen />);
    expect(screen.queryByTestId('weather-settings-save')).toBeNull();
    expect(screen.queryByText('weather_alerts.settings.no_zones')).toBeNull();
    expect(screen.queryByText('weather_alerts.settings.no_sources')).toBeNull();
    admin.fetchSettings.mockClear();
    await fireEvent.press(screen.getByTestId('weather-settings-load-error-retry'));
    expect(admin.fetchSettings).toHaveBeenCalledTimes(1);
  });

  it('keeps an edit when the settings are read again, and saves the rest as the server has it', async () => {
    useWeatherAlertsStore.setState({ settings });
    await render(<WeatherAlertSettingsScreen />);
    await fireEvent.changeText(screen.getByTestId('weather-settings-excluded'), 'Frost');
    await act(() => useWeatherAlertsStore.setState({ settings: { ...settings, MinimumSeverity: 3 } }));
    expect(screen.getByTestId('weather-settings-excluded').props.value).toBe('Frost');
    await fireEvent.press(screen.getByTestId('weather-settings-save'));
    await waitFor(() => expect(useWeatherAlertsStore.getState().saveSettings).toHaveBeenCalledWith({ ...settings, MinimumSeverity: 3, ExcludedEvents: 'Frost' }));
  });

  it('reads a zone radius with a decimal comma and refuses one it cannot read', async () => {
    useWeatherAlertsStore.setState({ settings });
    await render(<WeatherAlertSettingsScreen />);
    await fireEvent.press(screen.getByTestId('weather-settings-add-zone'));
    await fireEvent.changeText(screen.getByTestId('weather-zone-name', q), 'County');

    for (const radius of ['', '0', '25 mi']) {
      await fireEvent.changeText(screen.getByTestId('weather-zone-radius', q), radius);
      await fireEvent.press(screen.getByTestId('weather-zone-save', q));
      expect(screen.getByTestId('weather-zone-error', q)).toHaveTextContent('weather_alerts.settings.radius_invalid');
    }

    expect(useWeatherAlertsStore.getState().saveZone).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('weather-zone-radius', q), '12,5');
    await fireEvent.press(screen.getByTestId('weather-zone-save', q));
    await waitFor(() => expect(useWeatherAlertsStore.getState().saveZone).toHaveBeenCalledWith(expect.objectContaining({ RadiusMiles: 12.5 })));
  });

  it('is unavailable and never calls the admin endpoints without the capability', async () => {
    mockCapabilities.weatherAlerts.admin = false;
    await render(<WeatherAlertSettingsScreen />);
    expect(screen.getByTestId('weather-alert-settings-unavailable')).toBeTruthy();
    expect(admin.fetchSettings).not.toHaveBeenCalled();
  });

  it('loads the admin slices and saves a new source with the capability', async () => {
    mockCapabilities.weatherAlerts.admin = true;
    await render(<WeatherAlertSettingsScreen />);
    expect(admin.fetchSettings).toHaveBeenCalled();
    expect(admin.fetchSources).toHaveBeenCalled();
    expect(admin.fetchZones).toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('weather-settings-add-source'));
    const q = { includeHiddenElements: true } as const;
    await fireEvent.press(screen.getByTestId('weather-source-save', q));
    expect(screen.getByTestId('weather-source-error', q)).toHaveTextContent('weather_alerts.settings.name_required');

    await fireEvent.changeText(screen.getByTestId('weather-source-name', q), 'NWS Denver');
    await fireEvent.press(screen.getByTestId('weather-source-save', q));
    await waitFor(() => expect(admin.saveSource).toHaveBeenCalledWith(expect.objectContaining({ Name: 'NWS Denver', SourceType: 0, PollIntervalMinutes: 15, Active: true })));
  });
});
