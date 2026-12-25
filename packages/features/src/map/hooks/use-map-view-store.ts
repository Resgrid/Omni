import { dataPersistOptions, registerPersistedStore } from '@resgrid/data';
import { registerPreservedKeys } from '@resgrid/offline';
import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import type { ToggleableMarkerKind } from '../lib/map-markers';

/**
 * The map's layer toggles (view state, not server data — @resgrid/data holds only what the server sent): pin kinds and
 * POI types the member switched off, department layers switched away from their `IsOnByDefault`, and the facility maps
 * (custom and indoor maps) switched on with their floor or layer. Shared by every map with a Layers button (the Map
 * screen, the Dispatch console and the IC maps), so they look the same. A device preference like the traffic overlay: a
 * member who switched a county's hydrants off does not want them back at the next start, so the choices are persisted in
 * the variant's storage and kept across logout, department and server switches (another department's ids match nothing).
 * `showExternal` alone lasts for the session: other organizations' resources stay off until asked for.
 */
export interface MapViewState {
  hiddenKinds: Partial<Record<ToggleableMarkerKind, boolean>>;
  hiddenPoiTypes: Record<string, boolean>;
  /** Other organizations' units, members and stations on the maps of the console and wall board apps (off until asked for). */
  showExternal: boolean;
  /** Department layer id → on/off chosen by the member (absent: the layer's `IsOnByDefault`). */
  layerToggles: Record<string, boolean>;
  /**
   * Facility maps shown (`facilityMapKey`: `custom:<id>` / `indoor:<id>`) → the chosen floor or layer, null for the map's
   * default (an indoor map's default floor, every layer of a custom map). Absent: off.
   */
  facilityMaps: Record<string, string | null>;
  toggleKind: (kind: ToggleableMarkerKind) => void;
  togglePoiType: (layerId: string) => void;
  toggleShowExternal: () => void;
  setLayer: (layerId: string, isOn: boolean) => void;
  /** Switches a facility map on (its default level) or off. */
  toggleFacilityMap: (key: string) => void;
  /** Shows a facility map at this floor or layer (switching it on). */
  setFacilityLevel: (key: string, levelId: string | null) => void;
  reset: () => void;
}

type PersistedMapView = Pick<MapViewState, 'hiddenKinds' | 'hiddenPoiTypes' | 'layerToggles' | 'facilityMaps'>;

export const MAP_VIEW_STORE_NAME = 'omni-map-view-storage';

const switches = z.record(z.string(), z.boolean()).catch({});

/** Each part falls back to "nothing chosen" on its own, so one unreadable part does not lose the others. */
const PersistedMapViewSchema = z
  .object({
    hiddenKinds: z.object({ call: z.boolean(), unit: z.boolean(), personnel: z.boolean(), station: z.boolean(), poi: z.boolean(), hydrant: z.boolean() }).partial().catch({}),
    hiddenPoiTypes: switches,
    layerToggles: switches,
    facilityMaps: z.record(z.string(), z.string().nullable()).catch({}),
  })
  .catch({ hiddenKinds: {}, hiddenPoiTypes: {}, layerToggles: {}, facilityMaps: {} });

export const useMapViewStore = create<MapViewState>()(
  persist(
    (set) => ({
      hiddenKinds: {},
      hiddenPoiTypes: {},
      showExternal: false,
      layerToggles: {},
      facilityMaps: {},
      toggleKind: (kind) => set((state) => ({ hiddenKinds: { ...state.hiddenKinds, [kind]: state.hiddenKinds[kind] !== true } })),
      togglePoiType: (layerId) => set((state) => ({ hiddenPoiTypes: { ...state.hiddenPoiTypes, [layerId]: state.hiddenPoiTypes[layerId] !== true } })),
      toggleShowExternal: () => set((state) => ({ showExternal: !state.showExternal })),
      setLayer: (layerId, isOn) => set((state) => ({ layerToggles: { ...state.layerToggles, [layerId]: isOn } })),
      toggleFacilityMap: (key) =>
        set((state) => {
          if (key in state.facilityMaps) {
            const { [key]: _removed, ...others } = state.facilityMaps;

            return { facilityMaps: others };
          }

          return { facilityMaps: { ...state.facilityMaps, [key]: null } };
        }),
      setFacilityLevel: (key, levelId) => set((state) => ({ facilityMaps: { ...state.facilityMaps, [key]: levelId } })),
      reset: () => set({ hiddenKinds: {}, hiddenPoiTypes: {}, showExternal: false, layerToggles: {}, facilityMaps: {} }),
    }),
    dataPersistOptions<MapViewState, PersistedMapView>({
      name: MAP_VIEW_STORE_NAME,
      partialize: ({ hiddenKinds, hiddenPoiTypes, layerToggles, facilityMaps }) => ({ hiddenKinds, hiddenPoiTypes, layerToggles, facilityMaps }),
      merge: (persisted, current) => ({ ...current, ...PersistedMapViewSchema.parse(persisted) }),
    })
  )
);

registerPersistedStore(MAP_VIEW_STORE_NAME, useMapViewStore);

registerPreservedKeys([MAP_VIEW_STORE_NAME]);
