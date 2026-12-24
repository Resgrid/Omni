import React, { act } from 'react';

import { MapProvider } from '../provider/map-provider';
import { Camera, Images, LineLayer, MapView, MarkerView, ShapeSource } from '../rg';
import { loadMapLibre } from '../rg/maplibre-loader.web';
import type { MapPressEvent, MapViewRef } from '../rg/types';
import { type FakeMap, mockCalls, mockMaps, mockMarkers, resetMaplibreGlFakes } from './fakes/maplibre-gl';

interface Root {
  render(node: React.ReactNode): void;
  unmount(): void;
}
// react-dom ships without types in this workspace (no @types/react-dom).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createRoot } = require('react-dom/client') as { createRoot: (element: Element) => Root };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DAY = 'https://maps.example.org/day.json';
const NIGHT = 'https://maps.example.org/night.json';
const line = {
  type: 'Feature' as const,
  properties: {},
  geometry: {
    type: 'LineString' as const,
    coordinates: [
      [0, 0],
      [1, 1],
    ],
  },
};

let container: HTMLDivElement;
let root: Root;

beforeAll(async () => {
  // jsdom has no layout: report a size so the renderer creates the map.
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });
  // maplibre-gl loads with the first map; loaded up front, every map below is created synchronously.
  await loadMapLibre();
});

beforeEach(() => {
  resetMaplibreGlFakes();
  jest.useFakeTimers();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  jest.useRealTimers();
});

const tree = (scheme: 'light' | 'dark', onPress?: (event: MapPressEvent) => void, extra?: React.ReactNode) => (
  <MapProvider config={{ MapLibreStyleUrlDay: DAY, MapLibreStyleUrlNight: NIGHT, MapAttribution: '© OpenStreetMap' }} colorScheme={scheme}>
    <MapView testID="map" onPress={onPress}>
      <Images images={{ pin: 'https://example.org/pin.png' }} />
      <ShapeSource id="route" shape={line}>
        <LineLayer id="route-line" style={{ lineColor: '#f00', lineWidth: 3, lineJoin: 'round' }} />
      </ShapeSource>
      {extra}
    </MapView>
  </MapProvider>
);

const loadedMap = (): FakeMap => {
  const map = mockMaps[0];
  act(() => map.emit('load'));
  return map;
};

describe('rg wrapper — web renderer (maplibre-gl)', () => {
  it('creates a maplibre-gl map with the provider style and an always-on attribution control', () => {
    act(() => root.render(tree('light')));
    expect(mockMaps).toHaveLength(1);
    expect(mockMaps[0].options).toMatchObject({ style: DAY, attributionControl: false, maplibreLogo: false });
    const map = loadedMap();
    const attribution = map.controls.find((entry) => entry.control.constructor.name === 'AttributionControl');
    expect(attribution?.control.options).toEqual({ compact: true, customAttribution: '© OpenStreetMap' });
    expect(attribution?.position).toBe('bottom-right');
  });

  it('leaves the icons already in the style alone when the pins change, and drops the ones no longer used', () => {
    const decoded: { src: string; onload: (() => void) | null }[] = [];

    class DecodingImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      crossOrigin = '';
      src = '';
      constructor() {
        decoded.push(this);
      }
    }

    const original = window.Image;

    Object.defineProperty(window, 'Image', { configurable: true, writable: true, value: DecodingImage });

    try {
      const pins = (images: Record<string, string>) => (
        <MapProvider config={{ MapLibreStyleUrlDay: DAY }} colorScheme="light">
          <MapView testID="map">
            <Images images={images} />
          </MapView>
        </MapProvider>
      );

      act(() => root.render(pins({ engine: 'https://example.org/engine.png', medic: 'https://example.org/medic.png' })));
      const map = loadedMap();

      expect(decoded.map((image) => image.src)).toEqual(['https://example.org/engine.png', 'https://example.org/medic.png']);
      const removed = jest.spyOn(map, 'removeImage');

      // A pin moved while the icons still decode: a new object with the same icons.
      act(() => root.render(pins({ engine: 'https://example.org/engine.png', medic: 'https://example.org/medic.png' })));
      act(() => decoded.forEach((image) => image.onload?.()));
      expect(map.hasImage('engine')).toBe(true);
      act(() => root.render(pins({ engine: 'https://example.org/engine.png', medic: 'https://example.org/medic.png' })));
      expect(decoded).toHaveLength(2);
      expect(removed).not.toHaveBeenCalled();

      act(() => root.render(pins({ engine: 'https://example.org/engine-2.png' })));
      expect(removed.mock.calls.map(([name]) => name).sort()).toEqual(['engine', 'medic']);
      expect(decoded).toHaveLength(3);
      act(() => decoded[2]?.onload?.());
      expect(map.hasImage('engine')).toBe(true);
      expect(map.hasImage('medic')).toBe(false);
    } finally {
      window.Image = original;
    }
  });

  it('looks up rendered features around a point in the layers the style has, as plain GeoJSON features', async () => {
    const ref = React.createRef<MapViewRef>();
    act(() =>
      root.render(
        <MapProvider config={{ MapLibreStyleUrlDay: DAY }} colorScheme="light">
          <MapView testID="map" ref={ref} />
        </MapProvider>
      )
    );
    const map = loadedMap();
    // A layer of the style itself (as the offline style's department layers are).
    map.addLayer({ id: 'route-line', type: 'line' });
    map.queryRenderedFeatures.mockReturnValue([{ type: 'Feature', id: 7, geometry: line.geometry, properties: { name: 'Stage A' }, layer: { id: 'route-line' }, source: 'route' }]);

    await expect(ref.current?.queryRenderedFeatures([100, 200], { layerIds: ['route-line', 'not-in-style'] })).resolves.toEqual([{ type: 'Feature', id: 7, geometry: line.geometry, properties: { name: 'Stage A' } }]);
    expect(map.queryRenderedFeatures).toHaveBeenLastCalledWith(
      [
        [90, 190],
        [110, 210],
      ],
      { layers: ['route-line'] }
    );
    map.queryRenderedFeatures.mockClear();
    await expect(ref.current?.queryRenderedFeatures([100, 200], { layerIds: ['not-in-style'] })).resolves.toEqual([]);
    expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
    map.queryRenderedFeatures.mockImplementation(() => {
      throw new Error('style mid-swap');
    });
    await expect(ref.current?.queryRenderedFeatures([100, 200], { layerIds: ['route-line'] })).resolves.toEqual([]);
  });

  it('adds sources and layers (camelCase style converted to paint/layout) once the map has loaded', () => {
    act(() => root.render(tree('light')));
    expect(mockCalls.addSource).toEqual([]);
    const map = loadedMap();
    expect(map.getSource('route')).toMatchObject({ type: 'geojson', data: line });
    expect(map.getLayer('route-line')).toEqual({ id: 'route-line', type: 'line', source: 'route', paint: { 'line-color': '#f00', 'line-width': 3 }, layout: { 'line-join': 'round' } });
  });

  it('re-adds sources and layers after a theme switch rebuilds the style', () => {
    act(() => root.render(tree('light')));
    const map = loadedMap();
    expect(mockCalls.addLayer.map((call) => call.id)).toEqual(['route-line']);

    act(() => root.render(tree('dark')));
    expect(mockCalls.setStyle).toEqual([{ style: NIGHT, options: { diff: false } }]);
    expect(map.getLayer('route-line')).toBeUndefined();

    act(() => map.emit('style.load'));
    act(() => {
      jest.runOnlyPendingTimers();
    });
    expect(mockCalls.addSource).toEqual(['route', 'route']);
    expect(mockCalls.addLayer.map((call) => call.id)).toEqual(['route-line', 'route-line']);
    expect(map.getLayer('route-line')).toBeDefined();
    expect(map.getSource('route')).toBeDefined();
  });

  it('normalizes clicks into press events', () => {
    const onPress = jest.fn();
    act(() => root.render(tree('light', onPress)));
    const map = loadedMap();
    act(() => map.emit('click', { lngLat: { lng: 3.7, lat: 50.9 }, point: { x: 4, y: 5 } }));
    expect(onPress).toHaveBeenCalledWith({ coordinates: [3.7, 50.9], point: [4, 5], geometry: { type: 'Point', coordinates: [3.7, 50.9] } });
  });

  it('renders MarkerView children into a maplibre-gl Marker through a portal', () => {
    act(() =>
      root.render(
        tree(
          'light',
          undefined,
          <MarkerView id="selected" coordinate={[3.7, 50.9]} anchor={{ x: 0.5, y: 1 }} testID="selected-marker">
            <span data-testid="marker-content">pin</span>
          </MarkerView>
        )
      )
    );
    const map = loadedMap();
    expect(mockMarkers).toHaveLength(1);
    const marker = mockMarkers[0];
    expect(marker.map).toBe(map);
    expect(marker.lngLat).toEqual([3.7, 50.9]);
    expect(marker.options.anchor).toBe('bottom');
    const element = marker.options.element as HTMLElement;
    expect(element.getAttribute('data-testid')).toBe('selected-marker');
    expect(element.querySelector('[data-testid="marker-content"]')?.textContent).toBe('pin');
  });

  it('applies a locked camera’s new bounds before it moves to its new spot, so the old bounds never clamp it', () => {
    const lockedAt = (longitude: number) => {
      const center: [number, number] = [longitude, 0];

      return <Camera centerCoordinate={center} zoomLevel={12} animationDuration={0} maxBounds={{ ne: [longitude + 0.1, 0.1], sw: [longitude - 0.1, -0.1] }} />;
    };

    act(() => root.render(tree('light', undefined, lockedAt(0))));
    const map = loadedMap();
    const jumpTo = jest.spyOn(map, 'jumpTo');

    act(() => root.render(tree('light', undefined, lockedAt(10))));
    expect(map.setMaxBounds).toHaveBeenLastCalledWith([
      [9.9, -0.1],
      [10.1, 0.1],
    ]);
    expect(jumpTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [10, 0], zoom: 12 }), expect.anything());
    const boundsOrder = map.setMaxBounds.mock.invocationCallOrder.at(-1) ?? 0;
    const placeOrder = jumpTo.mock.invocationCallOrder.at(-1) ?? 0;

    expect(boundsOrder).toBeLessThan(placeOrder);
  });

  it('shows the unavailable placeholder instead of a map when there is no style', () => {
    act(() =>
      root.render(
        <MapProvider config={{}} colorScheme="light">
          <MapView testID="map" />
        </MapProvider>
      )
    );
    expect(mockMaps).toHaveLength(0);
    expect(document.querySelector('[data-testid="map-unavailable"]')).not.toBeNull();
  });
});
