import { getAllUnits, getAllUnitsInfos, getAllUnitStatuses, getUnitsFilterOptions, getUnitTypeStatuses } from '@resgrid/api';
import type { FilterResultData, UnitInfoResultData, UnitResultData, UnitStatusResultData, UnitTypeStatusResultData } from '@resgrid/models';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { unwrapList } from '../core/envelope';
import { dataPersistOptions, registerPersistedStore } from '../core/persist';
import { concealUnit, concealUnitInfo, concealUnitStatus } from '../core/protected-fields';
import { concealList, registerProtectedStore } from '../core/protected-rows';
import { registerDataStoreReset } from '../core/reset';
import { getDataApiContext } from '../core/runtime';
import { cacheOptions, createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

type UnitsSlice = 'units' | 'unitTypeStatuses' | 'currentStatuses' | 'unitInfos' | 'filteredUnitInfos' | 'filterOptions';

interface UnitsData extends SliceMeta<UnitsSlice> {
  units: UnitResultData[];
  /** Custom status sets per unit type (`Statuses/GetAllUnitStatuses`). */
  unitTypeStatuses: UnitTypeStatusResultData[];
  /** Live per-unit status snapshot (state text/colour, destination, ETA) — IC data shape. */
  unitCurrentStatuses: UnitStatusResultData[];
  unitInfos: UnitInfoResultData[];
  /** The units list's server-side filter answer, kept apart: `unitInfos` is what every picker, panel and widget reads. */
  filteredUnitInfos: UnitInfoResultData[];
  /** The filter `filteredUnitInfos` answers; null before one was read. */
  unitInfosFilter: string | null;
  filterOptions: FilterResultData[];
}

export interface UnitsState extends UnitsData {
  /** Roster + type statuses + current statuses, settled so a failing status endpoint cannot take the roster down (IC). */
  fetchUnits: (options?: FetchOptions) => Promise<void>;
  fetchUnitStatuses: (options?: FetchOptions) => Promise<void>;
  /** Every unit's info, or with `activeFilter` the filtered list (into `filteredUnitInfos`). */
  fetchUnitInfos: (options?: FetchOptions & { activeFilter?: string }) => Promise<void>;
  fetchFilterOptions: (options?: FetchOptions) => Promise<void>;
}

const initialData = (): UnitsData => ({ ...emptySliceMeta<UnitsSlice>(), units: [], unitTypeStatuses: [], unitCurrentStatuses: [], unitInfos: [], filteredUnitInfos: [], unitInfosFilter: null, filterOptions: [] });

let runner: SliceRunner<UnitsSlice, UnitsState>;

const concealUnits = concealList(concealUnit);
const concealUnitInfos = concealList(concealUnitInfo);
const concealUnitStatuses = concealList(concealUnitStatus);

export const useUnitsStore = create<UnitsState>()(
  persist(
    (set, get) => {
      runner = createSliceRunner<UnitsSlice, UnitsState>('units', set);

      return {
        ...initialData(),

        fetchUnits: async (options) => {
          const trailing = options?.bypassCache === true;
          await Promise.all([
            runner.run(
              'units',
              async () => unwrapList(await getAllUnits(getDataApiContext(), cacheOptions(options))),
              (units) => ({ units }),
              { trailing }
            ),
            runner.run(
              'unitTypeStatuses',
              // The API types this action as unit statuses; Core answers with UnitTypeStatusResultData (custom status sets per type).
              async () => unwrapList(await getUnitTypeStatuses(getDataApiContext())) as unknown as UnitTypeStatusResultData[],
              (unitTypeStatuses) => ({ unitTypeStatuses }),
              { trailing }
            ),
            get().fetchUnitStatuses(options),
          ]);
        },

        fetchUnitStatuses: async (options) => {
          await runner.run(
            'currentStatuses',
            async () => unwrapList(await getAllUnitStatuses(getDataApiContext())),
            (unitCurrentStatuses) => ({ unitCurrentStatuses }),
            { trailing: options?.bypassCache === true }
          );
        },

        fetchUnitInfos: async (options) => {
          const activeFilter = options?.activeFilter;

          if (activeFilter) {
            await runner.run(
              'filteredUnitInfos',
              async () => unwrapList(await getAllUnitsInfos(getDataApiContext(), { activeFilter }, cacheOptions(options))),
              (filteredUnitInfos) => ({ filteredUnitInfos, unitInfosFilter: activeFilter }),
              { flightKey: `filteredUnitInfos:${activeFilter}`, raceKey: 'filteredUnitInfos', trailing: options?.bypassCache === true }
            );

            return;
          }

          await runner.run(
            'unitInfos',
            async () => unwrapList(await getAllUnitsInfos(getDataApiContext(), { activeFilter: '' }, cacheOptions(options))),
            (unitInfos) => ({ unitInfos }),
            { trailing: options?.bypassCache === true }
          );
        },

        fetchFilterOptions: async (options) => {
          await runner.run(
            'filterOptions',
            async () => unwrapList(await getUnitsFilterOptions(getDataApiContext(), cacheOptions(options))),
            (filterOptions) => ({ filterOptions })
          );
        },
      };
    },
    dataPersistOptions<UnitsState, Omit<UnitsData, 'loading' | 'errors' | 'filteredUnitInfos' | 'unitInfosFilter'>>({
      name: 'omni-units-storage',
      partialize: (state) => ({
        units: concealUnits(state.units),
        unitTypeStatuses: state.unitTypeStatuses,
        unitCurrentStatuses: concealUnitStatuses(state.unitCurrentStatuses),
        unitInfos: concealUnitInfos(state.unitInfos),
        filterOptions: state.filterOptions,
        fetchedAt: state.fetchedAt,
      }),
    })
  )
);

registerProtectedStore<UnitsState>(useUnitsStore, (state) => ({
  units: concealUnits(state.units),
  unitCurrentStatuses: concealUnitStatuses(state.unitCurrentStatuses),
  unitInfos: concealUnitInfos(state.unitInfos),
  filteredUnitInfos: concealUnitInfos(state.filteredUnitInfos),
}));

registerPersistedStore('omni-units-storage', useUnitsStore);

registerDataStoreReset<UnitsState>('units', useUnitsStore, initialData, () => runner.invalidate());

export const selectUnitById = (state: Pick<UnitsState, 'units'>, unitId: string): UnitResultData | undefined => state.units.find((unit) => unit.UnitId === unitId);

export const selectUnitCurrentStatus = (state: Pick<UnitsState, 'unitCurrentStatuses'>, unitId: string): UnitStatusResultData | undefined => state.unitCurrentStatuses.find((status) => status.UnitId === unitId);

const NO_UNIT_INFOS: UnitInfoResultData[] = [];

/** What a units list shows for its server filter ('' for none): never another filter's answer. */
export const selectUnitInfosFor = (state: Pick<UnitsState, 'unitInfos' | 'filteredUnitInfos' | 'unitInfosFilter'>, activeFilter: string): UnitInfoResultData[] => {
  if (!activeFilter) return state.unitInfos;

  return state.unitInfosFilter === activeFilter ? state.filteredUnitInfos : NO_UNIT_INFOS;
};
