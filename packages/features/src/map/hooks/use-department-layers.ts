import { useCustomMapsStore } from '@resgrid/data';
import type { ActiveLayerResultData } from '@resgrid/models';
import { useCallback, useEffect, useMemo } from 'react';

import { type LayerDetails, type MapLayerDetailsSource, mergeDepartmentLayers } from '../lib/layer-details';
import { toFeatureCollection } from '../lib/layer-geojson';
import { useMapViewStore } from './use-map-view-store';

export interface DepartmentMapLayer {
  id: string;
  name: string;
  color: string;
  isOn: boolean;
  /** The layer's GeoJSON once fetched (null while loading or when the server sent nothing usable). */
  data: GeoJSON.FeatureCollection | null;
  /** Description, event dates and contact from `Mapping/GetMayLayers`; null for a layer only GetAllActiveLayers listed. */
  details: LayerDetails | null;
}

/** Whose on/off choices a map follows. Omit for the member's own (`useMapViewStore`), as the Map screen does. */
export interface DepartmentLayerChoices {
  /** Layer id → on/off; a layer without an entry starts as the department set it. */
  toggles: Readonly<Record<string, boolean>>;
  setLayer: (layerId: string, isOn: boolean) => void;
  /** The map of a call form: a layer without an entry starts as the department set it for call maps. */
  isCallMap?: boolean;
}

const EMPTY_ACTIVE: ActiveLayerResultData[] = [];
const EMPTY_LAYERS: MapLayerDetailsSource[] = [];

/**
 * A map left open (a wall board, the dispatch console) re-reads the on-by-default list this often, so a layer imported
 * — or an event that starts — while it is open shows without a reload. That list is a light summary with no geometry;
 * the full list (every layer's shapes) is still read only when a map opens.
 */
export const ACTIVE_LAYERS_REFRESH_MS = 5 * 60 * 1000;

/**
 * Department map layers / geofences drawn as GeoJSON. The list is every layer from `Mapping/GetMayLayers` (with its
 * description, event dates and contact; the shapes it carries are dropped by the store) plus the on-by-default ones from
 * `Mapping/GetAllActiveLayers`, so the map works before, or without, the full list. A layer starts as the department set
 * it (`IsOnByDefault`, which Core turns on while a layer's event runs) until the member toggles it, or as `choices` says
 * for a map that keeps its own (a BigBoard widget's settings, the call form's map); GeoJSON is fetched
 * (`GetMapLayerGeoJSON/{id}`) only for layers that are on; the on-by-default list is re-read every
 * `ACTIVE_LAYERS_REFRESH_MS` while the map stays open. Custom-map region layers (`LayerSource` "custommaplayer")
 * are left to the custom maps screens: the store has no region-GeoJSON slice yet.
 */
export function useDepartmentLayers(enabled: boolean, choices?: DepartmentLayerChoices): { layers: DepartmentMapLayer[]; toggleLayer: (layerId: string) => void } {
  const activeLayers = useCustomMapsStore((state) => (enabled ? state.activeLayers : EMPTY_ACTIVE));
  const mapLayers = useCustomMapsStore((state) => (enabled ? state.mapLayers : EMPTY_LAYERS));
  const layerGeoJSON = useCustomMapsStore((state) => state.layerGeoJSON);
  const memberToggles = useMapViewStore((state) => state.layerToggles);
  const layerToggles = choices?.toggles ?? memberToggles;
  const isCallMap = choices?.isCallMap === true;
  const setLayer = choices?.setLayer;

  useEffect(() => {
    if (!enabled) return;
    const store = useCustomMapsStore.getState();
    // The on-by-default list is read past the API cache whenever a map opens (it is light): a layer uploaded a minute
    // ago shows at once. Offline, the cached copy still answers.
    void store.fetchActiveLayers({ bypassCache: true });
    void store.fetchMapLayers();
    const timer = setInterval(() => void useCustomMapsStore.getState().fetchActiveLayers({ bypassCache: true }), ACTIVE_LAYERS_REFRESH_MS);

    return () => clearInterval(timer);
  }, [enabled]);

  const merged = useMemo(() => mergeDepartmentLayers(activeLayers, mapLayers), [activeLayers, mapLayers]);

  const layers = useMemo<DepartmentMapLayer[]>(
    () =>
      merged.map((layer) => ({
        id: layer.id,
        name: layer.name,
        color: layer.color,
        isOn: layerToggles[layer.id] ?? (isCallMap ? layer.isOnForCallMaps : layer.isOnByDefault),
        data: toFeatureCollection(layerGeoJSON[layer.id]),
        details: layer.details,
      })),
    [isCallMap, merged, layerGeoJSON, layerToggles]
  );

  // Fetch GeoJSON for layers that are on and not cached (the store single-flights per layer).
  const missing = layers
    .filter((layer) => layer.isOn && layerGeoJSON[layer.id] === undefined)
    .map((layer) => layer.id)
    .join('|');
  useEffect(() => {
    if (!missing) return;
    for (const layerId of missing.split('|')) void useCustomMapsStore.getState().fetchLayerGeoJSON(layerId);
  }, [missing]);

  const toggleLayer = useCallback(
    (layerId: string) => {
      const layer = layers.find((entry) => entry.id === layerId);

      if (layer) (setLayer ?? useMapViewStore.getState().setLayer)(layerId, !layer.isOn);
    },
    [layers, setLayer]
  );

  return { layers, toggleLayer };
}
