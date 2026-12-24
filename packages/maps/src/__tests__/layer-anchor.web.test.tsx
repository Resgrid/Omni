import type { IndoorMapFloorResultData } from '@resgrid/models';
import React, { act } from 'react';

import { GeoJsonMapLayer, IndoorMapFloorLayer } from '../components/department-map-layers';
import { MapProvider } from '../provider/map-provider';
import { LineLayer, MapLayerAnchor, MapView } from '../rg';
import { loadMapLibre } from '../rg/maplibre-loader.web';
import { mockMaps, resetMaplibreGlFakes } from './fakes/maplibre-gl';

interface Root {
  render(node: React.ReactNode): void;
  unmount(): void;
}

// SAFETY: react-dom ships without types in this workspace (no @types/react-dom); createRoot has this signature.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createRoot } = require('react-dom/client') as { createRoot: (element: Element) => Root };

// SAFETY: React reads this flag from the global object; nothing types it.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CONFIG = { MapLibreStyleUrlDay: 'https://maps.example.org/day.json' };

const LAYER: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [3.7, 51] }, properties: { name: 'Gate 4' } }],
};

const FLOOR: IndoorMapFloorResultData = {
  IndoorMapFloorId: 'f1',
  IndoorMapId: 'b1',
  Name: 'Ground',
  FloorOrder: 0,
  HasImage: false,
  BoundsNELat: 51.1,
  BoundsNELon: 3.8,
  BoundsSWLat: 51,
  BoundsSWLon: 3.7,
  Opacity: 1,
  Zones: [
    {
      IndoorMapZoneId: 'z1',
      IndoorMapFloorId: 'f1',
      Name: 'Hall',
      Description: null,
      ZoneType: 0,
      PixelGeometry: null,
      GeoGeometry: '{"type":"Polygon","coordinates":[[[3.7,51],[3.8,51],[3.8,51.1],[3.7,51]]]}',
      CenterPixelX: 0,
      CenterPixelY: 0,
      CenterLatitude: 51,
      CenterLongitude: 3.7,
      Color: '#22c55e',
      Metadata: null,
      IsSearchable: true,
    },
  ],
};

let container: HTMLDivElement;
let root: Root;

beforeAll(async () => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });
  await loadMapLibre();
});

beforeEach(() => {
  resetMaplibreGlFakes();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const draw = (hasLayer: boolean, hasFloor: boolean): void =>
  act(() =>
    root.render(
      <MapProvider config={CONFIG} colorScheme="light">
        <MapView testID="map">
          <MapLayerAnchor id="shapes" belowLabels />
          <MapLayerAnchor id="names" />
          <GeoJsonMapLayer id="dept" data={hasLayer ? LAYER : null} showLabels belowLayerID="shapes" labelsBelowLayerID="names" />
          {hasFloor ? <IndoorMapFloorLayer floor={FLOOR} belowLabels /> : null}
          <GeoJsonMapLayer id="board" data={LAYER} />
        </MapView>
      </MapProvider>
    )
  );

describe('MapLayerAnchor — drawing order on the web', () => {
  it('is there for a layer of a source the style already has, also after a style swap', () => {
    act(() =>
      root.render(
        <MapProvider config={CONFIG} colorScheme="light">
          <MapView testID="map">
            <MapLayerAnchor id="shapes" belowLabels />
            <LineLayer id="offline-line" sourceID="offline" belowLayerID="shapes" />
          </MapView>
        </MapProvider>
      )
    );
    const map = mockMaps[0];

    if (!map) throw new Error('no map');

    for (const event of ['load', 'style.load']) {
      map.sources.clear();
      map.addSource('offline', { type: 'geojson' });
      map.layers = [{ id: 'road-label', type: 'symbol', source: 'base' }];
      act(() => map.emit(event));
      expect(map.layers.map((layer: { id: string }) => layer.id)).toEqual(['offline-line', 'shapes', 'road-label']);
    }
  });

  it.each([
    ['the department layer loads last', { layer: false, floor: true }],
    ['the facility map is switched on last', { layer: true, floor: false }],
  ])('keeps shapes under the facility map and names under the board when %s', (_name, first) => {
    draw(first.layer, first.floor);
    const map = mockMaps[0];

    if (!map) throw new Error('no map');
    map.layers.push({ id: 'road', type: 'line', source: 'base' }, { id: 'road-label', type: 'symbol', source: 'base' });
    act(() => map.emit('load'));
    draw(true, true);

    expect(map.layers.map((layer: { id: string }) => layer.id)).toEqual([
      'road',
      'dept-fill',
      'dept-line',
      'dept-points',
      'shapes',
      'indoor-floor-f1-zones-fill',
      'indoor-floor-f1-zones-line',
      'indoor-floor-f1-zones-label',
      'road-label',
      'dept-labels',
      'names',
      'board-fill',
      'board-line',
      'board-points',
    ]);
  });
});
