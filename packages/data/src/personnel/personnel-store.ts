import { getAllGroups, getAllPersonnelInfos, getAllPersonnelStaffings, getAllPersonnelStatuses, getPersonnelFilterOptions, getPersonnelInfo, isProtectedRead, markProtectedRead } from '@resgrid/api';
import type { FilterResultData, GroupResultData, PersonnelInfoResultData, StatusesResultData } from '@resgrid/models';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { unwrapItem, unwrapList } from '../core/envelope';
import { dataPersistOptions, registerPersistedStore } from '../core/persist';
import { concealPerson } from '../core/protected-fields';
import { concealList, registerProtectedStore } from '../core/protected-rows';
import { registerDataStoreReset } from '../core/reset';
import { getDataApiContext } from '../core/runtime';
import { cacheOptions, createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

type PersonnelSlice = 'personnel' | 'person' | 'filteredPersonnel' | 'filterOptions' | 'statusOptions' | 'staffingOptions' | 'groups';

interface PersonnelData extends SliceMeta<PersonnelSlice> {
  /** Members with their current status and staffing (Responder/Dispatch). */
  personnel: PersonnelInfoResultData[];
  /** The personnel list's server-side filter answer, kept apart: `personnel` is what every picker and own-row read uses. */
  filteredPersonnel: PersonnelInfoResultData[];
  /** The filter `filteredPersonnel` answers; null before one was read. */
  personnelFilter: string | null;
  /** Renamed from Unit/IC/Dispatch's `getUnitsFilterOptions` (plan §7.4). */
  filterOptions: FilterResultData[];
  /** The department's personnel status options (custom or built-in). */
  statusOptions: StatusesResultData[];
  staffingOptions: StatusesResultData[];
  /** Groups / stations (status destinations, filters). */
  groups: GroupResultData[];
}

export interface PersonnelState extends PersonnelData {
  /** The whole roster, or with `activeFilter` the filtered list (into `filteredPersonnel`). */
  fetchPersonnel: (options?: FetchOptions & { activeFilter?: string }) => Promise<void>;
  /** Re-reads one member's row of the roster (Responder's own row after a ping) without downloading everyone. */
  fetchPerson: (userId: string) => Promise<void>;
  getPersonnelFilterOptions: (options?: FetchOptions) => Promise<void>;
  fetchStatusOptions: (options?: FetchOptions) => Promise<void>;
  fetchGroups: (options?: FetchOptions) => Promise<void>;
  init: (options?: FetchOptions) => Promise<void>;
}

const initialData = (): PersonnelData => ({ ...emptySliceMeta<PersonnelSlice>(), personnel: [], filteredPersonnel: [], personnelFilter: null, filterOptions: [], statusOptions: [], staffingOptions: [], groups: [] });

let runner: SliceRunner<PersonnelSlice, PersonnelState>;

const concealPersonnel = concealList(concealPerson);

/** The roster row with a fresh one-person read over it: a new object, so it takes the protected-read mark of what it was made from. */
const refreshedRow = (row: PersonnelInfoResultData, person: PersonnelInfoResultData): PersonnelInfoResultData => {
  // The one-person read has no roster sort weight: the row keeps the one it has.
  const merged = { ...row, ...person, Weight: row.Weight };

  return isProtectedRead(row) || isProtectedRead(person) ? markProtectedRead(merged) : merged;
};

export const usePersonnelStore = create<PersonnelState>()(
  persist(
    (set, get) => {
      runner = createSliceRunner<PersonnelSlice, PersonnelState>('personnel', set);
      return {
        ...initialData(),

        fetchPersonnel: async (options) => {
          const activeFilter = options?.activeFilter;

          if (activeFilter) {
            await runner.run(
              'filteredPersonnel',
              async () => unwrapList(await getAllPersonnelInfos(getDataApiContext(), { activeFilter })),
              (filteredPersonnel) => ({ filteredPersonnel, personnelFilter: activeFilter }),
              { flightKey: `filteredPersonnel:${activeFilter}`, raceKey: 'filteredPersonnel', trailing: options?.bypassCache === true }
            );

            return;
          }

          await runner.run(
            'personnel',
            async () => unwrapList(await getAllPersonnelInfos(getDataApiContext(), { activeFilter: '' })),
            (personnel) => ({ personnel }),
            { trailing: options?.bypassCache === true }
          );
        },

        fetchPerson: async (userId) => {
          await runner.run(
            'person',
            async () => unwrapItem(await getPersonnelInfo(getDataApiContext(), { userId })),
            (person, state) => (person ? { personnel: state.personnel.map((row) => (row.UserId === userId ? refreshedRow(row, person) : row)) } : {}),
            { flightKey: `person:${userId}`, trailing: true, silent: true }
          );
        },

        getPersonnelFilterOptions: async (options) => {
          await runner.run(
            'filterOptions',
            async () => unwrapList(await getPersonnelFilterOptions(getDataApiContext(), cacheOptions(options))),
            (filterOptions) => ({ filterOptions })
          );
        },

        fetchStatusOptions: async () => {
          await Promise.all([
            runner.run(
              'statusOptions',
              async () => unwrapList(await getAllPersonnelStatuses(getDataApiContext())),
              (statusOptions) => ({ statusOptions })
            ),
            runner.run(
              'staffingOptions',
              async () => unwrapList(await getAllPersonnelStaffings(getDataApiContext())),
              (staffingOptions) => ({ staffingOptions })
            ),
          ]);
        },

        fetchGroups: async (options) => {
          await runner.run(
            'groups',
            async () => unwrapList(await getAllGroups(getDataApiContext(), cacheOptions(options))),
            (groups) => ({ groups })
          );
        },

        init: async (options) => {
          await Promise.all([get().fetchPersonnel(options), get().fetchStatusOptions(options), get().fetchGroups(options)]);
        },
      };
    },
    dataPersistOptions<PersonnelState, Omit<PersonnelData, 'loading' | 'errors' | 'filteredPersonnel' | 'personnelFilter'>>({
      name: 'omni-personnel-storage',
      partialize: (state) => ({
        personnel: concealPersonnel(state.personnel),
        filterOptions: state.filterOptions,
        statusOptions: state.statusOptions,
        staffingOptions: state.staffingOptions,
        groups: state.groups,
        fetchedAt: state.fetchedAt,
      }),
    })
  )
);

registerProtectedStore<PersonnelState>(usePersonnelStore, (state) => ({ personnel: concealPersonnel(state.personnel), filteredPersonnel: concealPersonnel(state.filteredPersonnel) }));

registerPersistedStore('omni-personnel-storage', usePersonnelStore);
registerDataStoreReset<PersonnelState>('personnel', usePersonnelStore, initialData, () => runner.invalidate());

const NO_PERSONNEL: PersonnelInfoResultData[] = [];

/** What a personnel list shows for its server filter ('' for none): never another filter's answer. */
export const selectPersonnelFor = (state: Pick<PersonnelState, 'personnel' | 'filteredPersonnel' | 'personnelFilter'>, activeFilter: string): PersonnelInfoResultData[] => {
  if (!activeFilter) return state.personnel;

  return state.personnelFilter === activeFilter ? state.filteredPersonnel : NO_PERSONNEL;
};

export const personnelFullName = (person: Pick<PersonnelInfoResultData, 'FirstName' | 'LastName'>): string => `${person.FirstName || ''} ${person.LastName || ''}`.trim();

/** Stations are groups of type 2 (Responder). */
export const isStationGroup = (group: Pick<GroupResultData, 'TypeId'>): boolean => `${group.TypeId ?? ''}` === '2';
