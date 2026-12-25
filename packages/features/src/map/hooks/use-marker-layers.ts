import { useTerm } from '@resgrid/auth';
import { useTranslation } from '@resgrid/i18n';
import type { MapLayerToggleItem } from '@resgrid/maps';
import type { MapMakerInfoData } from '@resgrid/models';
import { useMemo } from 'react';

import { filterMarkers, type PoiTypeLayer, poiTypeLayers, presentMarkerKinds, TOGGLEABLE_MARKER_KINDS, type ToggleableMarkerKind } from '../lib/map-markers';
import { useMapViewStore } from './use-map-view-store';

const KIND_ID_PREFIX = 'kind:';

/** What a Layers sheet offers for the pins a map draws: their kinds (calls, units, hydrants, …) and the POI types. */
export interface MarkerLayers {
  kindItems: MapLayerToggleItem[];
  poiItems: MapLayerToggleItem[];
  /** Item id → drawn. */
  toggles: Record<string, boolean>;
  /** Switches the item with this id; false when the id is not one of these. */
  toggle: (id: string) => boolean;
  /** The pins the toggles leave on. */
  visiblePins: MapMakerInfoData[];
}

/** Every pin kind's name as the department calls it, in the Layers sheets and the board's settings. */
export function useMarkerKindLabels(): Record<ToggleableMarkerKind, string> {
  const { t } = useTranslation();
  const call = useTerm('module.calls', t('maps.legend.calls'));
  const unit = useTerm('module.units', t('maps.legend.units'));
  const personnel = useTerm('module.personnel', t('maps.legend.personnel'));

  return useMemo(() => ({ call, unit, personnel, station: t('map.layer_stations'), poi: t('map.layer_pois'), hydrant: t('map.layer_hydrants') }), [call, personnel, t, unit]);
}

const poiItem = (layer: PoiTypeLayer): MapLayerToggleItem => ({ Id: layer.id, Name: layer.name, Color: layer.color || null });

/**
 * The pin kinds and POI types among `pins` with the member's toggles (`useMapViewStore`), for every map with a Layers
 * button, so a county's hydrants can be switched off on each. `pins` are the ones the member may see.
 */
export function useMarkerLayers(pins: readonly MapMakerInfoData[], canViewPersonnel: boolean): MarkerLayers {
  const labels = useMarkerKindLabels();
  const hiddenKinds = useMapViewStore((state) => state.hiddenKinds);
  const hiddenPoiTypes = useMapViewStore((state) => state.hiddenPoiTypes);
  const kinds = useMemo(() => presentMarkerKinds(pins, canViewPersonnel), [canViewPersonnel, pins]);
  const poiLayers = useMemo(() => poiTypeLayers(pins), [pins]);
  const kindItems = useMemo<MapLayerToggleItem[]>(() => kinds.map((kind) => ({ Id: `${KIND_ID_PREFIX}${kind}`, Name: labels[kind] })), [kinds, labels]);
  const poiItems = useMemo(() => poiLayers.map(poiItem), [poiLayers]);

  const toggles = useMemo<Record<string, boolean>>(
    () => ({
      ...Object.fromEntries(kinds.map((kind) => [`${KIND_ID_PREFIX}${kind}`, hiddenKinds[kind] !== true])),
      ...Object.fromEntries(poiLayers.map((layer) => [layer.id, hiddenPoiTypes[layer.id] !== true])),
    }),
    [hiddenKinds, hiddenPoiTypes, kinds, poiLayers]
  );

  const visiblePins = useMemo(() => filterMarkers(pins, { hiddenKinds, hiddenPoiTypes, canViewPersonnel }), [canViewPersonnel, hiddenKinds, hiddenPoiTypes, pins]);

  return useMemo(() => ({ kindItems, poiItems, toggles, toggle: toggleMarkerLayer, visiblePins }), [kindItems, poiItems, toggles, visiblePins]);
}

function toggleMarkerLayer(id: string): boolean {
  const kind = TOGGLEABLE_MARKER_KINDS.find((known) => id === `${KIND_ID_PREFIX}${known}`);

  if (kind) useMapViewStore.getState().toggleKind(kind);
  else if (id.startsWith('poi:')) useMapViewStore.getState().togglePoiType(id);
  else return false;

  return true;
}
