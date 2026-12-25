import './test-setup';

import { useNetInfo } from '@react-native-community/netinfo';
import type { VariantId } from '@resgrid/config';
import { useCustomMapsStore, useMapMarkersStore } from '@resgrid/data';
import { NavigationHandoffProvider } from '@resgrid/features/contacts';
import { StatusProvider } from '@resgrid/features/status';
import type { CameraRef } from '@resgrid/maps';
import type { GetMapLayersData } from '@resgrid/models';
import { emitRealtimeEvent } from '@resgrid/realtime';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import React, { createRef } from 'react';
import { Dimensions, Linking } from 'react-native';

import { activateVariant, hidden, setRights } from '../../calls/__tests__/test-utils';
import { useHomeFrame } from '../hooks/use-home-frame';
import { useMapViewStore } from '../hooks/use-map-view-store';
import type { CameraTarget } from '../lib/map-camera';
import MapScreen, { type MapScreenLinks } from '../screens/map-screen';
import { facilityMapsState } from './facility-fixtures';
import { pin } from './fixtures';

const { mockCamera, mockMapStyle, mockMapView, useFollowCamera } = jest.requireMock('@resgrid/maps') as {
  mockCamera: { setCamera: jest.Mock };
  mockMapStyle: { isOffline: boolean };
  mockMapView: { queryRenderedFeatures: jest.Mock };
  useFollowCamera: jest.Mock;
};

const { mockCurrentLocation } = jest.requireMock('@resgrid/location') as { mockCurrentLocation: { value: unknown } };

// NetInfo is the calls test setup's mock (connected); a test switches it and re-renders.
const setConnected = (isConnected: boolean) => {
  // SAFETY: test-setup (through the calls test setup) mocks `useNetInfo` with a jest.fn.
  const mockUseNetInfo = useNetInfo as jest.Mock;

  mockUseNetInfo.mockReturnValue({ isConnected, isInternetReachable: isConnected });
};

const PINS = [
  pin('c12', 0, { Title: 'Structure fire', Address: '12 Main St' }),
  pin('c13', 0, { Title: 'Medical aid', Latitude: 39.6 }),
  pin('u7', 1, { Title: 'Engine 7' }),
  pin('pAB12', 3, { Title: 'Pat Doe' }),
  pin('poi5', 4, { Title: 'Airport', PoiTypeId: 3, PoiTypeName: 'Airports' }),
];

/** Every link a full variant has (Dispatch); Unit's wrapper returns null for unit/member/POI pages. */
const ALL_LINKS: MapScreenLinks = {
  callDetail: (id) => `/call/${id}`,
  unitDetail: (id) => `/units/${id}`,
  personnelDetail: (id) => `/personnel/${id}`,
  poiDetail: (id) => `/poi/${id}`,
  customMaps: () => null,
  searchMaps: () => null,
};

const UNIT_LINKS: MapScreenLinks = { ...ALL_LINKS, unitDetail: () => null, personnelDetail: () => null, poiDetail: () => null, customMaps: () => '/maps' };

const mocks = {
  fetchMarkers: jest.fn(async () => undefined),
  fetchActiveLayers: jest.fn(async () => undefined),
  fetchMapLayers: jest.fn(async () => undefined),
  fetchLayerGeoJSON: jest.fn(async () => null),
  navigateTo: jest.fn(async () => true),
  onActiveCallChange: jest.fn(),
};

const setWindow = async (width: number, height: number) => {
  const metrics = { width, height, scale: 2, fontScale: 1 };
  await act(() => Dimensions.set({ window: metrics, screen: metrics }));
};

interface RenderOptions {
  variant?: VariantId;
  links?: MapScreenLinks;
  activeCallId?: string | null;
  activeUnitId?: string | null;
  realtime?: boolean;
}

const renderMap = async ({ variant = 'dispatch', links = ALL_LINKS, activeCallId = null, activeUnitId = null, realtime = false }: RenderOptions = {}) => {
  activateVariant(variant);

  return render(
    <NavigationHandoffProvider value={{ navigateTo: mocks.navigateTo }}>
      <StatusProvider activeCallId={activeCallId} activeUnitId={activeUnitId} onActiveCallChange={mocks.onActiveCallChange}>
        <MapScreen links={links} realtime={realtime} />
      </StatusProvider>
    </NavigationHandoffProvider>
  );
};

const markedPin = () => String(screen.getByTestId('mock-map-pins').props.accessibilityLabel);

beforeEach(async () => {
  jest.clearAllMocks();
  mockMapStyle.isOffline = false;
  mockMapView.queryRenderedFeatures.mockResolvedValue([]);
  await setWindow(390, 844);
  setRights({ CanViewPII: true });
  mockCurrentLocation.value = null;
  (useLocalSearchParams as jest.Mock).mockReturnValue({});
  useToastStore.setState({ toasts: [] });
  useMapViewStore.getState().reset();
  useMapMarkersStore.setState({ markers: PINS, centerLatitude: 40, centerLongitude: -105, zoomLevel: 12, loading: {}, errors: {}, fetchedAt: { markers: 1 }, fetchMarkers: mocks.fetchMarkers });
  useCustomMapsStore.setState({
    activeLayers: [
      { Id: 'L1', Name: 'Fire districts', LayerSource: 'maplayer', Type: 0, Color: '#ff0000', IsSearchable: false, IsOnByDefault: true },
      { Id: 'L2', Name: 'Flood zones', LayerSource: 'maplayer', Type: 0, Color: '#0000ff', IsSearchable: false, IsOnByDefault: false },
      { Id: 'R1', Name: 'Campus regions', LayerSource: 'custommaplayer', Type: 0, Color: '', IsSearchable: false, IsOnByDefault: true },
    ],
    mapLayers: [],
    layerGeoJSON: { L1: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] }, properties: {} }] } },
    fetchActiveLayers: mocks.fetchActiveLayers,
    fetchMapLayers: mocks.fetchMapLayers,
    fetchLayerGeoJSON: mocks.fetchLayerGeoJSON,
  });
});

// Toasts arm timers; clearing them lets the worker exit.
afterEach(() => useToastStore.getState().clearToasts());

describe('MapScreen pins and live refresh', () => {
  it('draws the department pins, loads the map data and layers, and refetches on SignalR pings', async () => {
    await renderMap({ realtime: true });
    expect(screen.getByTestId('pin-c12')).toBeTruthy();
    expect(screen.getByTestId('pin-pAB12')).toBeTruthy();
    expect(mocks.fetchMarkers).toHaveBeenCalledTimes(1);
    expect(mocks.fetchActiveLayers).toHaveBeenCalled();
    await act(() => emitRealtimeEvent('callAdded', '14'));
    expect(mocks.fetchMarkers).toHaveBeenLastCalledWith({ bypassCache: true });
  });

  it('hides member pins without CanViewPII', async () => {
    setRights({ CanViewPII: false });
    await renderMap();
    expect(screen.queryByTestId('pin-pAB12')).toBeNull();
    expect(markedPin()).toContain('pii:false');
  });

  it("leaves other organizations' pins off a dispatcher's map until the Layers sheet shows them", async () => {
    useMapMarkersStore.setState({ markers: [...PINS, pin('u8', 1, { Title: 'Partner 8', IsExternal: true }), pin('s9', 2, { Title: 'Partner post', IsExternal: true })] });
    const { unmount } = await renderMap();

    expect(screen.getByTestId('pin-u7')).toBeTruthy();
    expect(screen.queryByTestId('pin-u8')).toBeNull();
    expect(screen.queryByTestId('pin-s9')).toBeNull();

    await act(() => useMapViewStore.getState().toggleShowExternal());
    expect(screen.getByTestId('pin-u8')).toBeTruthy();
    await act(() => useMapViewStore.getState().toggleShowExternal());
    await unmount();

    // A link to one external unit draws that one; crews and incident commanders see everyone.
    jest.mocked(useLocalSearchParams).mockReturnValue({ unitId: '8' });
    const focused = await renderMap();

    expect(screen.getByTestId('pin-u8')).toBeTruthy();
    expect(screen.queryByTestId('pin-s9')).toBeNull();
    await focused.unmount();

    jest.mocked(useLocalSearchParams).mockReturnValue({});
    await renderMap({ variant: 'ic' });
    expect(screen.getByTestId('pin-u8')).toBeTruthy();
  });

  it('opens on the department centre from the map data on a console', async () => {
    await renderMap();
    expect(screen.getByTestId('mock-camera')).toHaveTextContent('-105,40@12');
    expect(screen.queryByTestId('map-recenter-button')).toBeNull();
  });

  it('draws department layers that are on and fetches GeoJSON for them, never custom-map region layers', async () => {
    await renderMap();
    expect(screen.getByTestId('mock-map-layer-L1')).toBeTruthy();
    expect(screen.queryByTestId('mock-map-layer-L2')).toBeNull();
    await fireEvent.press(screen.getByTestId('map-screen-layers-button'));
    expect(screen.queryByTestId('layer-toggle-layer:R1')).toBeNull();
    await fireEvent.press(screen.getByTestId('layer-toggle-layer:L2'));
    expect(mocks.fetchLayerGeoJSON).toHaveBeenCalledWith('L2');
    await fireEvent.press(screen.getByTestId('layer-toggle-layer:L1'));
    expect(screen.queryByTestId('mock-map-layer-L1')).toBeNull();
  });

  it('leaves layers whose GeoJSON is not on the device to the offline department data (§19.2)', async () => {
    await renderMap();
    // L1 is on and loaded online; L2 is off.
    expect(JSON.parse(String(screen.getByTestId('mock-map-screen-offline-layers').props.children))).toEqual({ visible: ['L1'], exclude: ['L1'] });
    await fireEvent.press(screen.getByTestId('map-screen-layers-button'));
    await fireEvent.press(screen.getByTestId('layer-toggle-layer:L2'));
    expect(JSON.parse(String(screen.getByTestId('mock-map-screen-offline-layers').props.children))).toEqual({ visible: ['L1', 'L2'], exclude: ['L1'] });
  });
});

describe('MapScreen event layers and their features', () => {
  const HOUR = 60 * 60 * 1000;

  const eventLayer = (overrides: Partial<Omit<GetMapLayersData, 'Data'>> = {}): Omit<GetMapLayersData, 'Data'> => ({
    Id: 'E1',
    DepartmentId: 1,
    Name: 'City marathon',
    Type: 0,
    Color: '#ff8800',
    IsSearchable: false,
    IsOnByDefault: true,
    AddedById: '',
    AddedOn: '',
    UpdatedById: '',
    UpdatedOn: '',
    Description: 'Route with four water points',
    EventStartsOnUtc: new Date(Date.now() - HOUR).toISOString(),
    EventEndsOnUtc: new Date(Date.now() + 5 * HOUR).toISOString(),
    EventPhase: 'active',
    Organizer: 'Running Club',
    ContactName: 'An Peeters',
    ContactPhone: '+32 9 123 45 67',
    ContactEmail: 'an@example.org',
    SourceFileName: 'marathon.kml',
    ...overrides,
  });

  const layerFeatures = (...properties: GeoJSON.GeoJsonProperties[]): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection',
    features: properties.map((props, index) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [3.7 + index / 100, 51.05] }, properties: props })),
  });

  it('lists every department layer with an event layer’s phase badge and dates, and opens its details sheet', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    useCustomMapsStore.setState({
      mapLayers: [eventLayer(), eventLayer({ Id: 'E2', Name: 'Christmas market', IsOnByDefault: false, EventStartsOnUtc: new Date(Date.now() + 48 * HOUR).toISOString(), EventEndsOnUtc: null, EventPhase: 'upcoming' })],
    });
    await renderMap();
    expect(mocks.fetchMapLayers).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('map-screen-layers-button'));
    // GetMayLayers lists layers GetAllActiveLayers leaves out (E2 is off until it starts).
    expect(within(screen.getByTestId('mock-layers-sheet')).getByText('Christmas market:off')).toBeTruthy();
    expect(screen.getByTestId('layer-badge-layer:E1')).toHaveTextContent('maps.layer_info.phase_active|primary');
    expect(screen.getByTestId('layer-detail-layer:E1')).toHaveTextContent(/^maps\.layer_info\.range:/);
    expect(screen.getByTestId('layer-badge-layer:E2')).toHaveTextContent('maps.layer_info.phase_upcoming|outline');
    expect(screen.getByTestId('layer-detail-layer:E2')).toHaveTextContent(/^maps\.layer_info\.from:/);
    // Plain layers have no details button.
    expect(screen.queryByTestId('layer-details-layer:L1')).toBeNull();

    await fireEvent.press(screen.getByTestId('layer-details-layer:E1'));
    expect(screen.queryByTestId('mock-layers-sheet')).toBeNull();
    expect(screen.getByTestId('layer-details-title', hidden)).toHaveTextContent('City marathon');
    expect(screen.getByTestId('layer-details-phase', hidden)).toHaveTextContent('maps.layer_info.phase_active');
    expect(screen.getByTestId('layer-details-description', hidden)).toHaveTextContent('Route with four water points');
    expect(screen.getByTestId('layer-details-organizer', hidden)).toHaveTextContent(/Running Club/);
    expect(screen.getByTestId('layer-details-contact', hidden)).toHaveTextContent(/An Peeters/);
    expect(screen.getByTestId('layer-details-source', hidden)).toHaveTextContent('maps.layer_info.source_file:marathon.kml');
    await fireEvent.press(screen.getByTestId('layer-details-phone', hidden));
    expect(openURL).toHaveBeenLastCalledWith('tel:+3291234567');
    await fireEvent.press(screen.getByTestId('layer-details-email', hidden));
    expect(openURL).toHaveBeenLastCalledWith('mailto:an@example.org');
    await fireEvent.press(screen.getByTestId('layer-details-close', hidden));
    expect(screen.queryByTestId('layer-details-title', hidden)).toBeNull();
    openURL.mockRestore();
  });

  it('opens a tapped feature’s name, category and description as plain text', async () => {
    useCustomMapsStore.setState({
      layerGeoJSON: { L1: layerFeatures({ color: '#00ff00' }, { name: 'Food truck 3', category: 'Vendor', description: '<b>Fries</b>\r\nCash only' }) },
    });
    await renderMap();
    await fireEvent.press(screen.getByTestId('mock-map-layer-L1-press'));
    await act(async () => undefined);
    expect(screen.getByTestId('layer-feature-layer', hidden)).toHaveTextContent('Fire districts');
    expect(screen.getByTestId('layer-feature-title', hidden)).toHaveTextContent('Food truck 3');
    expect(screen.getByTestId('layer-feature-category', hidden)).toHaveTextContent(/Vendor/);
    // Markup in an imported description is shown literally, never rendered.
    expect(screen.getByTestId('layer-feature-description', hidden)).toHaveTextContent('<b>Fries</b> Cash only');

    // A pin tap replaces the feature panel.
    await fireEvent.press(screen.getByTestId('pin-c12'));
    await act(async () => undefined);
    expect(screen.queryByTestId('layer-feature-title', hidden)).toBeNull();
    expect(screen.getByTestId('map-pin-sheet', hidden)).toBeTruthy();
  });

  it('ignores taps on features without a name or description', async () => {
    useCustomMapsStore.setState({ layerGeoJSON: { L1: layerFeatures({ color: '#00ff00', category: 'Vendor' }) } });
    await renderMap();
    await fireEvent.press(screen.getByTestId('mock-map-layer-L1-press'));
    await act(async () => undefined);
    expect(screen.queryByTestId('layer-feature-details', hidden)).toBeNull();
  });
});

describe('MapScreen offline layer features', () => {
  const MAP_PRESS = { point: [120, 340], coordinates: [3.7, 51.05], geometry: { type: 'Point', coordinates: [3.7, 51.05] } };
  const OFFLINE_LAYER_IDS = ['map-screen-offline-layers-labels', 'map-screen-offline-layers-points', 'map-screen-offline-layers-line', 'map-screen-offline-layers-fill'];

  const bundleFeature = (properties: GeoJSON.GeoJsonProperties): GeoJSON.Feature => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [3.7, 51.05] }, properties });

  it('looks a tapped offline feature up in the offline layers and names it after the live layer list', async () => {
    mockMapStyle.isOffline = true;
    mockMapView.queryRenderedFeatures.mockResolvedValue([
      bundleFeature({ layerId: 'L9', layerName: 'Old name', color: '#ff0000' }),
      bundleFeature({ layerId: 'L1', layerName: 'Districts (bundle)', name: 'Water point 2', category: 'Water', description: 'Cups and sponges' }),
    ]);
    await renderMap();
    await fireEvent(screen.getByTestId('map-screen-map'), 'press', MAP_PRESS);
    await act(async () => undefined);
    expect(mockMapView.queryRenderedFeatures).toHaveBeenCalledWith([120, 340], { layerIds: OFFLINE_LAYER_IDS });
    expect(screen.getByTestId('layer-feature-layer', hidden)).toHaveTextContent('Fire districts');
    expect(screen.getByTestId('layer-feature-title', hidden)).toHaveTextContent('Water point 2');
    expect(screen.getByTestId('layer-feature-description', hidden)).toHaveTextContent('Cups and sponges');
  });

  it('falls back to the bundle’s layer name for a layer the device does not list', async () => {
    mockMapStyle.isOffline = true;
    mockMapView.queryRenderedFeatures.mockResolvedValue([bundleFeature({ layerId: 'L404', layerName: 'Street fair', name: 'Stage A' })]);
    await renderMap();
    await fireEvent(screen.getByTestId('map-screen-map'), 'press', MAP_PRESS);
    await act(async () => undefined);
    expect(screen.getByTestId('layer-feature-layer', hidden)).toHaveTextContent('Street fair');
  });

  it('keeps the pin when a pin is pressed before the lookup answers', async () => {
    mockMapStyle.isOffline = true;
    let answer: (features: GeoJSON.Feature[]) => void = () => undefined;
    mockMapView.queryRenderedFeatures.mockImplementation(() => new Promise<GeoJSON.Feature[]>((resolve) => (answer = resolve)));
    await renderMap();
    await fireEvent(screen.getByTestId('map-screen-map'), 'press', MAP_PRESS);
    await act(async () => undefined);
    await fireEvent.press(screen.getByTestId('pin-c12'));
    await act(async () => answer([bundleFeature({ layerId: 'L1', name: 'Water point 2' })]));
    expect(screen.queryByTestId('layer-feature-title', hidden)).toBeNull();
    expect(screen.getByTestId('map-pin-sheet', hidden)).toBeTruthy();
  });

  it('does not look anything up while the map is online (online layers press their own features)', async () => {
    await renderMap();
    expect(screen.getByTestId('map-screen-map').props.onPress).toBeUndefined();
  });
});

describe('MapScreen layers sheet and legend', () => {
  it('lists pin kinds (department terms), POI types and layers, and hides what is switched off', async () => {
    await renderMap();
    await fireEvent.press(screen.getByTestId('map-screen-layers-button'));
    const sheet = screen.getByTestId('mock-layers-sheet');
    expect(within(sheet).getByText('maps.legend.calls:on')).toBeTruthy();
    expect(within(sheet).getByText('maps.legend.personnel:on')).toBeTruthy();
    expect(within(sheet).getByText('Airports:on')).toBeTruthy();
    expect(within(sheet).getByText('Fire districts:on')).toBeTruthy();
    expect(within(sheet).getByText('Flood zones:off')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('layer-toggle-kind:unit'));
    expect(screen.queryByTestId('pin-u7')).toBeNull();
    await fireEvent.press(screen.getByTestId('layer-toggle-poi:3'));
    expect(screen.queryByTestId('pin-poi5')).toBeNull();
    expect(within(screen.getByTestId('mock-layers-sheet')).getByText('maps.legend.units:off')).toBeTruthy();
  });

  it('offers the custom maps browser where the variant has custom/indoor maps and the route', async () => {
    await renderMap({ variant: 'unit', links: UNIT_LINKS });
    await fireEvent.press(screen.getByTestId('map-screen-layers-button'));
    await fireEvent.press(screen.getByTestId('layers-browse-maps'));
    expect(router.push).toHaveBeenCalledWith('/maps');
  });

  it('opens the legend with the personal-data right and department terms', async () => {
    await renderMap();
    expect(screen.queryByTestId('mock-legend-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('map-screen-legend-button'));
    expect(screen.getByTestId('mock-legend-sheet')).toHaveTextContent('pii:true|maps.legend.calls');
  });
});

describe('MapScreen pin details', () => {
  it('shows a call in a sheet on phones with set-as-current, view and directions on a field device', async () => {
    await renderMap({ variant: 'responder' });
    await fireEvent.press(screen.getByTestId('pin-c12'));
    expect(screen.getByTestId('map-pin-sheet', hidden)).toBeTruthy();
    expect(screen.getByTestId('map-pin-title', hidden)).toHaveTextContent('Structure fire');
    expect(screen.getByTestId('map-pin-kind', hidden)).toHaveTextContent('map.kind_call');
    expect(screen.getByTestId('map-pin-address', hidden)).toHaveTextContent('map.pin_address12 Main St');
    expect(markedPin()).toContain('selected:c12');

    await fireEvent.press(screen.getByTestId('map-pin-action-set-current-call', hidden));
    expect(mocks.onActiveCallChange).toHaveBeenCalledWith('12');
    expect(useToastStore.getState().toasts[0]).toMatchObject({ type: 'success', message: 'map.call_set_as_current' });

    await fireEvent.press(screen.getByTestId('pin-c12'));
    await fireEvent.press(screen.getByTestId('map-pin-action-view-call', hidden));
    expect(router.push).toHaveBeenCalledWith('/call/12');

    await fireEvent.press(screen.getByTestId('pin-c12'));
    await act(async () => fireEvent.press(screen.getByTestId('map-pin-action-directions', hidden)));
    expect(mocks.navigateTo).toHaveBeenCalledWith({ latitude: 39.5, longitude: -119.8, label: 'Structure fire' });
  });

  it('tells the member when no navigation app opened', async () => {
    mocks.navigateTo.mockResolvedValueOnce(false);
    await renderMap();
    await fireEvent.press(screen.getByTestId('pin-u7'));
    await act(async () => fireEvent.press(screen.getByTestId('map-pin-action-directions', hidden)));
    expect(useToastStore.getState().toasts[0]).toMatchObject({ type: 'error', message: 'map.failed_to_open_maps' });
  });

  it('docks the details beside the map on a landscape tablet and opens units, members and POIs (console: no current call)', async () => {
    await setWindow(1366, 1024);
    await renderMap();
    await fireEvent.press(screen.getByTestId('pin-c12'));
    expect(screen.getByTestId('map-pin-docked')).toBeTruthy();
    expect(screen.queryByTestId('map-pin-sheet', hidden)).toBeNull();
    expect(screen.queryByTestId('map-pin-action-set-current-call')).toBeNull();
    // The controls move left while the card covers the right edge.
    expect(screen.getByTestId('map-screen-legend-button').props.accessibilityHint).toBe('left:140');

    await fireEvent.press(screen.getByTestId('pin-u7'));
    await fireEvent.press(screen.getByTestId('map-pin-action-view-unit'));
    expect(router.push).toHaveBeenLastCalledWith('/units/7');
    await fireEvent.press(screen.getByTestId('pin-pAB12'));
    await fireEvent.press(screen.getByTestId('map-pin-action-view-personnel'));
    expect(router.push).toHaveBeenLastCalledWith('/personnel/AB12');
    await fireEvent.press(screen.getByTestId('pin-poi5'));
    await fireEvent.press(screen.getByTestId('map-pin-action-view-poi'));
    expect(router.push).toHaveBeenLastCalledWith('/poi/5');
    expect(screen.queryByTestId('map-pin-docked')).toBeNull();
  });

  it('hides actions for screens the variant does not have', async () => {
    await renderMap({ variant: 'unit', links: UNIT_LINKS });
    await fireEvent.press(screen.getByTestId('pin-u7'));
    expect(screen.queryByTestId('map-pin-action-view-unit', hidden)).toBeNull();
    expect(screen.getByTestId('map-pin-action-directions', hidden)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('map-pin-close', hidden));
    expect(screen.queryByTestId('map-pin-sheet', hidden)).toBeNull();
  });
});

describe('MapScreen by capability', () => {
  const fix = { latitude: 38.9, longitude: -119.9, heading: 90, accuracy: 8, speed: 12, altitude: null, timestamp: 1, source: 'watcher' } as never;

  it('Unit haloes its unit and the crew’s call, badges them and follows the vehicle until the crew pans', async () => {
    mockCurrentLocation.value = fix;
    await renderMap({ variant: 'unit', links: UNIT_LINKS, activeCallId: '12', activeUnitId: '7' });
    expect(screen.getByTestId('mock-source-map-screen-highlights-source').props.accessibilityLabel).toBe('2');
    expect(screen.getByTestId('mock-own-location')).toHaveTextContent('38.9,-119.9');
    expect(markedPin()).toContain('selected:c12');
    expect(screen.getByTestId('mock-focus-title')).toHaveTextContent('Structure fire');
    expect(screen.getByTestId('mock-focus-detail')).toHaveTextContent('map.current_call');
    expect(useFollowCamera).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ latitude: 38.9, speed: 12 }), true);

    await fireEvent.press(screen.getByTestId('pin-u7'));
    expect(screen.getByTestId('map-pin-badge', hidden)).toHaveTextContent('map.your_unit');
    await fireEvent.press(screen.getByTestId('map-pin-close', hidden));

    await fireEvent(screen.getByTestId('map-screen-map'), 'cameraChanged', { isUserInteraction: true });
    expect(useFollowCamera).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), false);
    await fireEvent.press(screen.getByTestId('map-screen-recenter-button'));
    expect(useFollowCamera).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), true);
    expect(screen.queryByTestId('map-screen-recenter-button')).toBeNull();
  });

  it('Responder centres on its own position and only haloes the active call', async () => {
    mockCurrentLocation.value = fix;
    await renderMap({ variant: 'responder', activeCallId: '12', activeUnitId: '7' });
    expect(screen.getByTestId('mock-source-map-screen-highlights-source').props.accessibilityLabel).toBe('1');
    expect(useFollowCamera).toHaveBeenLastCalledWith(expect.anything(), null, false);
    expect(mockCamera.setCamera).toHaveBeenCalledWith({ centerCoordinate: [-119.9, 38.9], zoomLevel: 14, animationDuration: 800 });
    await fireEvent.press(screen.getByTestId('pin-c12'));
    expect(screen.getByTestId('map-pin-badge', hidden)).toHaveTextContent('map.current_call');
    expect(screen.queryByTestId('map-pin-action-set-current-call', hidden)).toBeNull();
  });

  it('a console does not follow the device and shows no current-call banner', async () => {
    mockCurrentLocation.value = fix;
    await renderMap({ variant: 'dispatch', activeCallId: '12' });
    expect(screen.queryByTestId('mock-focus-banner')).toBeNull();
    expect(screen.getByTestId('mock-camera')).toHaveTextContent('-105,40@12');
    await fireEvent(screen.getByTestId('map-screen-map'), 'cameraChanged', { isUserInteraction: false });
    expect(screen.queryByTestId('map-screen-recenter-button')).toBeNull();
    await fireEvent(screen.getByTestId('map-screen-map'), 'cameraChanged', { isUserInteraction: true });
    await fireEvent.press(screen.getByTestId('map-screen-recenter-button'));
    expect(mockCamera.setCamera).toHaveBeenLastCalledWith({ centerCoordinate: [-105, 40], zoomLevel: 12, animationDuration: 800 });
  });
});

describe('MapScreen opening position', () => {
  it('opens on the department even when its centre arrives before the map can move', async () => {
    useMapMarkersStore.setState({ centerLatitude: null, centerLongitude: null, zoomLevel: null });
    await renderMap();
    await act(async () => useMapMarkersStore.setState({ centerLatitude: 40, centerLongitude: -105, zoomLevel: 12 }));

    // The camera mounts once the style has loaded, with this; a move made before that has nothing to act on.
    expect(screen.getByTestId('mock-camera')).toHaveTextContent('-105,40@12');
    expect(mockCamera.setCamera).toHaveBeenLastCalledWith({ centerCoordinate: [-105, 40], zoomLevel: 12, animationDuration: 600 });
  });

  it('frames a centre that arrived behind another screen once the map is back, and only then', async () => {
    const setCamera = jest.fn();
    const camera = createRef<CameraRef>();
    camera.current = { setCamera, flyTo: jest.fn(), moveTo: jest.fn(), zoomTo: jest.fn(), fitBounds: jest.fn() };
    const target: CameraTarget = { centerCoordinate: [-105, 40], zoomLevel: 12 };
    const view = await renderHook(({ isFocused, homeKey }: { isFocused: boolean; homeKey: string }) => useHomeFrame(camera, homeKey, target, isFocused), { initialProps: { isFocused: false, homeKey: 'a' } });
    expect(setCamera).not.toHaveBeenCalled();

    await view.rerender({ isFocused: true, homeKey: 'a' });
    await view.rerender({ isFocused: false, homeKey: 'a' });
    await view.rerender({ isFocused: true, homeKey: 'a' });
    expect(setCamera).toHaveBeenCalledTimes(1);
  });
});

describe('MapScreen focus links', () => {
  it('frames the pin a /map?callId= link asks for and names it in the banner', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ callId: '13' });
    await renderMap({ variant: 'responder' });
    expect(screen.getByTestId('mock-camera')).toHaveTextContent('-119.8,39.6@15');
    expect(mockCamera.setCamera).toHaveBeenCalledWith({ centerCoordinate: [-119.8, 39.6], zoomLevel: 15, animationDuration: 600 });
    expect(markedPin()).toContain('selected:c13');
    expect(screen.getByTestId('mock-focus-title')).toHaveTextContent('Medical aid');
    expect(screen.getByTestId('mock-focus-detail')).toHaveTextContent('map.kind_call');
    await fireEvent(screen.getByTestId('map-screen-map'), 'cameraChanged', { isUserInteraction: true });
    await fireEvent.press(screen.getByTestId('mock-focus-recenter'));
    expect(mockCamera.setCamera).toHaveBeenLastCalledWith({ centerCoordinate: [-119.8, 39.6], zoomLevel: 15, animationDuration: 800 });
  });

  it('says so when the focused entity is not on the map', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ unitId: '99' });
    await renderMap();
    expect(screen.getByTestId('mock-focus-title')).toHaveTextContent('map.focus_not_found');
    expect(screen.queryByTestId('mock-focus-recenter')).toBeNull();
  });

  it('never names a member from a link without CanViewPII', async () => {
    setRights({ CanViewPII: false });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ userId: 'ab12' });
    await renderMap();
    expect(screen.getByTestId('mock-focus-title')).toHaveTextContent('map.focus_not_found');
    expect(screen.queryByText('Pat Doe')).toBeNull();
  });
});

describe('MapScreen facility maps', () => {
  const facilityMocks = {
    fetchCustomMaps: jest.fn(async () => undefined),
    fetchIndoorMaps: jest.fn(async () => undefined),
    fetchCustomMap: jest.fn(async () => undefined),
    fetchIndoorMap: jest.fn(async () => undefined),
    fetchIndoorFloor: jest.fn(async () => undefined),
  };

  beforeEach(() => {
    useCustomMapsStore.setState({ ...facilityMapsState(), ...facilityMocks });
    setConnected(true);
  });

  it('lists the department’s custom and indoor maps in the Layers sheet and draws one switched on, in every app', async () => {
    await renderMap({ variant: 'responder' });
    expect(facilityMocks.fetchCustomMaps).toHaveBeenCalled();
    expect(facilityMocks.fetchIndoorMaps).toHaveBeenCalled();
    expect(screen.queryByTestId('mock-indoor-floor-floor-1')).toBeNull();

    await fireEvent.press(screen.getByTestId('map-screen-layers-button'));
    expect(screen.getByTestId('facility-toggle-custom:site')).toHaveTextContent('Site emergency plan|maps.outdoor:off|level:all');
    expect(screen.getByTestId('facility-toggle-indoor:bldg-a')).toHaveTextContent('Building A|maps.indoor:off|level:all');

    await fireEvent.press(screen.getByTestId('facility-toggle-indoor:bldg-a'));
    expect(screen.getByTestId('mock-indoor-floor-floor-1')).toBeTruthy();
    // The floor chooser offers the map's floors, the default one shown.
    expect(screen.getByTestId('facility-toggle-indoor:bldg-a')).toHaveTextContent('Building A|maps.indoor:on|level:floor-1');
    expect(screen.queryByTestId('facility-level-indoor:bldg-a-all')).toBeNull();
    await fireEvent.press(screen.getByTestId('facility-level-indoor:bldg-a-floor-2'));
    expect(screen.getByTestId('mock-indoor-floor-floor-2')).toBeTruthy();
    expect(facilityMocks.fetchIndoorFloor).toHaveBeenCalledWith('floor-2');

    // The choice is the session's: the console and the IC maps follow it.
    expect(useMapViewStore.getState().facilityMaps).toEqual({ 'indoor:bldg-a': 'floor-2' });
  });

  it('names a tapped room in the details panel and highlights it', async () => {
    useMapViewStore.getState().toggleFacilityMap('custom:site');
    await renderMap();
    expect(screen.getByTestId('mock-custom-map-site-evac')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('mock-zone-yard'));
    await act(async () => undefined);
    expect(screen.getByTestId('layer-feature-title', hidden)).toHaveTextContent('Tank yard');
    expect(screen.getByTestId('layer-feature-layer', hidden)).toHaveTextContent('Site emergency plan · Site plan');
    expect(screen.getByTestId('mock-custom-map-site-base').props.accessibilityLabel).toBe('selected:yard');
  });

  it('closes a room’s details once its layer is not drawn, and does not bring them back with it', async () => {
    useMapViewStore.getState().toggleFacilityMap('custom:site');
    await renderMap();
    await fireEvent.press(screen.getByTestId('mock-zone-yard'));
    await act(async () => undefined);
    expect(screen.getByTestId('layer-feature-title', hidden)).toHaveTextContent('Tank yard');

    // Another layer chosen: the room's layer is no longer drawn.
    await fireEvent.press(screen.getByTestId('map-screen-layers-button'));
    await fireEvent.press(screen.getByTestId('facility-level-custom:site-site-evac'));
    expect(screen.queryByTestId('mock-custom-map-site-base')).toBeNull();
    expect(screen.queryByTestId('layer-feature-title', hidden)).toBeNull();

    // Every layer again: the room is drawn, its details stay closed.
    await fireEvent.press(screen.getByTestId('facility-level-custom:site-all'));
    expect(screen.getByTestId('mock-custom-map-site-base').props.accessibilityLabel).toBe('selected:');
    expect(screen.queryByTestId('layer-feature-title', hidden)).toBeNull();

    // Switching the map off closes them too.
    await fireEvent.press(screen.getByTestId('mock-zone-yard'));
    await act(async () => undefined);
    expect(screen.getByTestId('layer-feature-title', hidden)).toHaveTextContent('Tank yard');
    await fireEvent.press(screen.getByTestId('facility-toggle-custom:site'));
    expect(screen.queryByTestId('layer-feature-title', hidden)).toBeNull();
  });

  it('reads a facility map the device does not have once it is back online, not while it is offline', async () => {
    setConnected(false);
    useCustomMapsStore.setState({ customMapById: {} });
    useMapViewStore.getState().toggleFacilityMap('custom:site');
    await renderMap();
    expect(facilityMocks.fetchCustomMap).not.toHaveBeenCalled();

    // Back online (NetInfo re-renders the screen).
    setConnected(true);
    await act(async () => useCustomMapsStore.setState({ customMaps: [...useCustomMapsStore.getState().customMaps] }));
    expect(facilityMocks.fetchCustomMap).toHaveBeenCalledWith('site');
  });

  it('offers them on BigBoard too, which has no custom maps browser', async () => {
    await renderMap({ variant: 'bigboard' });
    await fireEvent.press(screen.getByTestId('map-screen-layers-button'));
    expect(screen.getByTestId('facility-toggle-indoor:bldg-a')).toBeTruthy();
    expect(screen.queryByTestId('layers-browse-maps')).toBeNull();
  });
});
