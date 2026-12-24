/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories run lazily, so they require modules inside. */
import '../../calls/__tests__/test-setup';

import { useCustomMapsStore } from '@resgrid/data';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { FacilityLocationPicker } from '../components/facility-location-picker';
import { useMapViewStore } from '../hooks/use-map-view-store';
import { CONTROL_ROOM, facilityMapsState, TANK_YARD } from './facility-fixtures';

const mockCapabilities = { layers: true, customIndoor: true, navigationInApp: false };

// A stand-in for the full-screen picker that keeps its contract: the pin, the picker context for the overlay and the
// toolbar (a room's pick moves the pin and owns the tap), the footer label and Confirm.
jest.mock('@resgrid/maps', () => {
  const mockReact = require('react');
  const { Pressable, Text, View } = require('react-native');

  type MockZone = { IndoorMapZoneId: string };

  type MockLocation = { latitude: number; longitude: number };

  const MockContext = mockReact.createContext(null);
  const mockFitBounds = jest.fn();

  const FullScreenLocationPicker = ({
    isOpen,
    initialLocation,
    onLocationSelected,
    onLocationChange,
    overlay,
    controls,
    toolbar,
    selectionLabel,
  }: {
    isOpen: boolean;
    initialLocation?: MockLocation | null;
    onLocationSelected: (location: MockLocation & { address?: string }) => void;
    onLocationChange?: (location: MockLocation | null) => void;
    overlay?: unknown;
    controls?: unknown;
    toolbar?: unknown;
    selectionLabel?: string | null;
  }) => {
    const [location, setLocation] = mockReact.useState(initialLocation ?? null);
    mockReact.useEffect(() => onLocationChange?.(location), [location, onLocationChange]);
    const context = mockReact.useMemo(() => ({ location, selectLocation: setLocation, fitBounds: mockFitBounds }), [location]);

    if (!isOpen) return null;

    return mockReact.createElement(
      MockContext.Provider,
      { value: context },
      mockReact.createElement(
        View,
        { testID: 'mock-picker' },
        mockReact.createElement(Pressable, { testID: 'mock-picker-map', onPress: () => setLocation({ latitude: 35.5, longitude: -106.1 }) }),
        overlay,
        controls,
        toolbar,
        mockReact.createElement(Text, { testID: 'mock-picker-label' }, selectionLabel ?? 'street address'),
        mockReact.createElement(Pressable, { testID: 'mock-picker-confirm', onPress: () => location && onLocationSelected({ ...location, address: 'street address' }) })
      )
    );
  };

  return {
    ...jest.requireActual('@resgrid/maps/lib/pixel-frame'),
    isSafeMapUrl: jest.requireActual('@resgrid/maps/provider/url-safety').isSafeMapUrl,
    mockFitBounds,
    FullScreenLocationPicker,
    useMapCapabilities: () => mockCapabilities,
    MapLayerAnchor: ({ id }: { id: string }) => mockReact.createElement(View, { testID: `mock-anchor-${id}` }),
    GeoJsonMapLayer: ({ id, belowLayerID, labelsBelowLayerID, onFeaturePress }: { id: string; belowLayerID?: string; labelsBelowLayerID?: string; onFeaturePress?: unknown }) =>
      mockReact.createElement(Text, { testID: `mock-${id}` }, JSON.stringify({ belowLayerID, labelsBelowLayerID, takesPresses: onFeaturePress !== undefined })),
    OfflineDepartmentLayers: () => mockReact.createElement(View, { testID: 'mock-offline-layers' }),
    MapLayersButton: ({ onPress, testID }: { onPress: () => void; testID?: string }) => mockReact.createElement(Pressable, { onPress, testID }),
    MapLayersSheet: ({ isOpen, layers, onToggle, facilityMaps }: { isOpen: boolean; layers: { Id: string; Name: string }[]; onToggle: (id: string) => void; facilityMaps?: unknown }) =>
      isOpen
        ? mockReact.createElement(
            View,
            { testID: facilityMaps ? 'mock-sheet-with-facility-maps' : 'mock-sheet' },
            layers.map((layer) => mockReact.createElement(Pressable, { key: layer.Id, testID: `mock-toggle-${layer.Id}`, onPress: () => onToggle(layer.Id) }))
          )
        : null,
    useLocationPickerContext: () => mockReact.useContext(MockContext),
    CustomMapRasterLayer: ({ layer, onRegionPress }: { layer: { IndoorMapFloorId: string; Regions?: MockZone[] }; onRegionPress?: (id: string) => void }) =>
      mockReact.createElement(
        View,
        { testID: `mock-custom-map-${layer.IndoorMapFloorId}` },
        (layer.Regions ?? []).map((region) => mockReact.createElement(Pressable, { key: region.IndoorMapZoneId, testID: `mock-zone-${region.IndoorMapZoneId}`, onPress: () => onRegionPress?.(region.IndoorMapZoneId) }))
      ),
    IndoorMapFloorLayer: ({ floor, onZonePress, selectedZoneId }: { floor: { IndoorMapFloorId: string; Zones?: MockZone[] }; onZonePress?: (id: string) => void; selectedZoneId?: string | null }) =>
      mockReact.createElement(
        View,
        { testID: `mock-indoor-floor-${floor.IndoorMapFloorId}`, accessibilityLabel: `selected:${selectedZoneId ?? ''}` },
        (floor.Zones ?? []).map((zone) => mockReact.createElement(Pressable, { key: zone.IndoorMapZoneId, testID: `mock-zone-${zone.IndoorMapZoneId}`, onPress: () => onZonePress?.(zone.IndoorMapZoneId) }))
      ),
  };
});

// SAFETY: the @resgrid/maps mock above exports `mockFitBounds`.
const { mockFitBounds } = jest.requireMock('@resgrid/maps') as { mockFitBounds: jest.Mock };

const mocks = {
  fetchCustomMaps: jest.fn(async () => undefined),
  fetchIndoorMaps: jest.fn(async () => undefined),
  fetchCustomMap: jest.fn(async () => undefined),
  fetchIndoorMap: jest.fn(async () => undefined),
  fetchIndoorFloor: jest.fn(async () => undefined),
  fetchActiveLayers: jest.fn(async () => undefined),
  fetchMapLayers: jest.fn(async () => undefined),
  fetchLayerGeoJSON: jest.fn(async () => null),
};

const ZONES = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-106.6, 35],
            [-106, 35],
            [-106, 36],
            [-106.6, 35],
          ],
        ],
      },
      properties: { name: 'North sector' },
    },
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockCapabilities.layers = true;
  useMapViewStore.getState().reset();
  useCustomMapsStore.setState({ ...facilityMapsState(), ...mocks, activeLayers: [], mapLayers: [], layerGeoJSON: {} });
});

const renderPicker = async (props: Partial<React.ComponentProps<typeof FacilityLocationPicker>> = {}) => {
  const onSelect = jest.fn();
  await render(<FacilityLocationPicker isOpen={true} onClose={jest.fn()} onSelect={onSelect} initial={{ latitude: 35.1, longitude: -106.2 }} facilityMaps={true} {...props} />);

  return onSelect;
};

describe('FacilityLocationPicker', () => {
  it('shows a chosen facility map and sets the point, a name and the indoor location from a tapped room', async () => {
    const onSelect = await renderPicker();
    expect(mocks.fetchCustomMaps).toHaveBeenCalled();
    expect(screen.queryByTestId('mock-indoor-floor-floor-1')).toBeNull();

    await fireEvent.press(screen.getByTestId('facility-picker-map-indoor:bldg-a'));
    expect(screen.getByTestId('mock-indoor-floor-floor-1')).toBeTruthy();
    // Framed on the building once it is read.
    expect(mockFitBounds).toHaveBeenCalledWith({ ne: [-106.49, 35.01], sw: [-106.5, 35.0] });
    expect(screen.getByTestId('facility-picker-levels')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('mock-zone-control'));
    expect(screen.getByTestId('mock-picker-label')).toHaveTextContent('maps.facility.feature_address:Control room,Building A');
    expect(screen.getByTestId('mock-indoor-floor-floor-1').props.accessibilityLabel).toBe('selected:control');

    await fireEvent.press(screen.getByTestId('mock-picker-confirm'));
    expect(onSelect).toHaveBeenCalledWith({
      latitude: CONTROL_ROOM.CenterLatitude,
      longitude: CONTROL_ROOM.CenterLongitude,
      address: 'maps.facility.feature_address:Control room,Building A',
      indoor: { zoneId: 'control', floorId: 'floor-1', name: 'maps.facility.feature_address:Control room,Building A' },
    });
  });

  it('treats a tap away from the room as an ordinary point (the indoor location is left alone)', async () => {
    const onSelect = await renderPicker();
    await fireEvent.press(screen.getByTestId('facility-picker-map-custom:site'));
    expect(screen.getByTestId('mock-custom-map-site-evac')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('mock-zone-yard'));
    await fireEvent.press(screen.getByTestId('mock-picker-map'));
    expect(screen.getByTestId('mock-picker-label')).toHaveTextContent('street address');
    await fireEvent.press(screen.getByTestId('mock-picker-confirm'));
    expect(onSelect).toHaveBeenCalledWith({ latitude: 35.5, longitude: -106.1, address: 'street address' });
  });

  it('picks a custom map region on the chosen layer', async () => {
    const onSelect = await renderPicker();
    await fireEvent.press(screen.getByTestId('facility-picker-map-custom:site'));
    await fireEvent.press(screen.getByTestId('facility-picker-level-site-base'));
    expect(screen.queryByTestId('mock-custom-map-site-evac')).toBeNull();
    await fireEvent.press(screen.getByTestId('mock-zone-yard'));
    await fireEvent.press(screen.getByTestId('mock-picker-confirm'));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ latitude: TANK_YARD.CenterLatitude, longitude: TANK_YARD.CenterLongitude, indoor: expect.objectContaining({ zoneId: 'yard', floorId: 'site-base' }) }));
  });

  it('opens on the call’s indoor location map and floor with its room highlighted', async () => {
    await renderPicker({ initialIndoor: { zoneId: 'control', floorId: 'floor-1' } });
    await act(async () => undefined);
    expect(screen.getByTestId('facility-picker-map-indoor:bldg-a').props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByTestId('mock-indoor-floor-floor-1').props.accessibilityLabel).toBe('selected:control');
  });

  it('keeps a map the member chose while the call’s room was still being read', async () => {
    // The call's floor is not on the device yet: the picker cannot open on its map.
    useCustomMapsStore.setState({ indoorMapById: {}, floorById: {} });
    await renderPicker({ initialIndoor: { zoneId: 'control', floorId: 'floor-1' } });
    await fireEvent.press(screen.getByTestId('facility-picker-map-custom:site'));

    // The read lands: the member's choice stays.
    await act(async () => useCustomMapsStore.setState({ indoorMapById: facilityMapsState().indoorMapById, floorById: facilityMapsState().floorById }));
    expect(screen.getByTestId('facility-picker-map-custom:site').props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByTestId('facility-picker-map-indoor:bldg-a').props.accessibilityState).toEqual({ selected: false });
    expect(screen.getByTestId('mock-custom-map-site-base')).toBeTruthy();
  });

  it('offers no facility maps for the destination, or when the department has none', async () => {
    await renderPicker({ facilityMaps: false });
    expect(screen.queryByTestId('facility-picker-toolbar')).toBeNull();
    expect(mocks.fetchCustomMaps).not.toHaveBeenCalled();
  });
});

describe('FacilityLocationPicker department layers', () => {
  const activeLayer = { Id: 'L1', Name: 'Sectors', LayerSource: 'maplayer', Type: 0, Color: '#ff8800', IsSearchable: false, IsOnByDefault: true };

  beforeEach(() => useCustomMapsStore.setState({ activeLayers: [activeLayer], layerGeoJSON: { L1: ZONES } }));

  it('draws them under the facility maps and the nearest-unit board, without taking presses', async () => {
    const onSelect = await renderPicker({ facilityMaps: false });
    expect(mocks.fetchActiveLayers).toHaveBeenCalled();

    const drawn = JSON.parse(String(screen.getByTestId('mock-location-picker-layer-L1').props.children));
    expect(drawn).toEqual({ belowLayerID: 'location-picker-areas-anchor', labelsBelowLayerID: 'location-picker-names-anchor', takesPresses: false });
    expect(screen.getByTestId('mock-anchor-location-picker-areas-anchor')).toBeTruthy();

    // A tap on the shape is a tap on the map: the pin moves.
    await fireEvent.press(screen.getByTestId('mock-picker-map'));
    await fireEvent.press(screen.getByTestId('mock-picker-confirm'));
    expect(onSelect).toHaveBeenCalledWith({ latitude: 35.5, longitude: -106.1, address: 'street address' });
  });

  it('starts with the layers the department shows on call maps; a switch lasts until the picker closes', async () => {
    useCustomMapsStore.setState({
      activeLayers: [
        { ...activeLayer, IsOnForCallMaps: false },
        { ...activeLayer, Id: 'L2', IsOnByDefault: false, IsOnForCallMaps: true },
      ],
      layerGeoJSON: { L1: ZONES, L2: ZONES },
    });
    // The Map screen's own choices do not reach the call form.
    useMapViewStore.getState().setLayer('L1', true);
    const { rerender } = await render(<FacilityLocationPicker isOpen onClose={jest.fn()} onSelect={jest.fn()} />);
    expect(screen.queryByTestId('mock-location-picker-layer-L1')).toBeNull();
    expect(screen.getByTestId('mock-location-picker-layer-L2')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('location-picker-layers-button'));
    await fireEvent.press(screen.getByTestId('mock-toggle-L1'));
    expect(screen.getByTestId('mock-location-picker-layer-L1')).toBeTruthy();
    expect(useMapViewStore.getState().layerToggles).toEqual({ L1: true });

    await rerender(<FacilityLocationPicker isOpen={false} onClose={jest.fn()} onSelect={jest.fn()} />);
    await rerender(<FacilityLocationPicker isOpen onClose={jest.fn()} onSelect={jest.fn()} />);
    expect(screen.queryByTestId('mock-location-picker-layer-L1')).toBeNull();
  });

  it('leaves a facility room its own tap while the layers are drawn', async () => {
    const onSelect = await renderPicker();
    await fireEvent.press(screen.getByTestId('facility-picker-map-indoor:bldg-a'));
    expect(screen.getByTestId('mock-location-picker-layer-L1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('mock-zone-control'));
    await fireEvent.press(screen.getByTestId('mock-picker-confirm'));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ indoor: expect.objectContaining({ zoneId: 'control' }) }));
  });

  it('switches a layer off and on from the Layers button; facility maps stay in the picker’s own chooser', async () => {
    await renderPicker();
    await fireEvent.press(screen.getByTestId('location-picker-layers-button'));
    expect(screen.getByTestId('mock-sheet')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('mock-toggle-L1'));
    expect(screen.queryByTestId('mock-location-picker-layer-L1')).toBeNull();
    await fireEvent.press(screen.getByTestId('mock-toggle-L1'));
    expect(screen.getByTestId('mock-location-picker-layer-L1')).toBeTruthy();
  });

  it('draws nothing and offers no button without maps.layers, and no button without layers', async () => {
    mockCapabilities.layers = false;
    await renderPicker();
    expect(mocks.fetchActiveLayers).not.toHaveBeenCalled();
    expect(screen.queryByTestId('mock-location-picker-layer-L1')).toBeNull();
    expect(screen.queryByTestId('location-picker-layers-button')).toBeNull();

    mockCapabilities.layers = true;
    useCustomMapsStore.setState({ activeLayers: [] });
    await renderPicker();
    expect(screen.queryByTestId('location-picker-layers-button')).toBeNull();
  });
});
