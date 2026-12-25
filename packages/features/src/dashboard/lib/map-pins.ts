import { ownUnlessShown } from '@resgrid/core/utils/external-resources';
import { markerKindOf, poiTypeLayerId } from '@resgrid/features/map/lib/map-markers';
import type { MapMakerInfoData } from '@resgrid/models';

import type { MapWidgetSettings } from './widget-settings';

/**
 * The pins the map widget draws: the pin kinds and POI types the board turned off are dropped (BigBoard ignored these
 * settings; without the hydrant and POI ones a county's hydrants bury everything else), and other organizations' units, people and stations unless the board shows them.
 */
export function filterMapPins(
  pins: readonly MapMakerInfoData[],
  settings: Pick<MapWidgetSettings, 'showCalls' | 'showLinkedCalls' | 'showUnits' | 'showStations' | 'showPersonnel' | 'showHydrants' | 'showPois' | 'hiddenPoiTypes'>,
  showExternal: boolean = true
): MapMakerInfoData[] {
  return ownUnlessShown(pins, showExternal).filter((pin) => {
    if (!Number.isFinite(pin.Latitude) || !Number.isFinite(pin.Longitude) || (pin.Latitude === 0 && pin.Longitude === 0)) return false;
    switch (markerKindOf(pin)) {
      case 'call':
        return pin.IsLinkedCall === true ? settings.showLinkedCalls : settings.showCalls;
      case 'unit':
        return settings.showUnits;
      case 'station':
        return settings.showStations;
      case 'personnel':
        return settings.showPersonnel;
      case 'hydrant':
        return settings.showHydrants;
      case 'poi':
        return settings.showPois && (pin.PoiTypeId == null || !settings.hiddenPoiTypes.includes(poiTypeLayerId(pin.PoiTypeId)));
      default:
        return true;
    }
  });
}

/** Where the map opens when it is not fitting every pin: the widget's own centre, else the department's, else null. */
export function resolveWidgetCenter(
  settings: Pick<MapWidgetSettings, 'latitude' | 'longitude'>,
  departmentCenter: { latitude?: number | string | null; longitude?: number | string | null } | null
): [number, number] | null {
  if (settings.latitude !== 0 || settings.longitude !== 0) return [settings.longitude, settings.latitude];
  const latitude = Number(departmentCenter?.latitude ?? 0);
  const longitude = Number(departmentCenter?.longitude ?? 0);
  return Number.isFinite(latitude) && Number.isFinite(longitude) && (latitude !== 0 || longitude !== 0) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? [longitude, latitude] : null;
}
