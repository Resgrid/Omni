import { getCoverageAccess, getCoverageLookAhead } from '@resgrid/api';
import { COVERAGE_MAX_DAYS, type CoverageAccessResultData, type CoverageLookAheadResultData } from '@resgrid/models';
import { create } from 'zustand';

import { unwrapItem } from '../core/envelope';
import type { DataError } from '../core/errors';
import { registerDataStoreReset } from '../core/reset';
import { getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

// Shifts SM4 coverage look-ahead (Shifts.Coverage, free tier): the shift days ahead short of a group role, a position or the minimum
// complement, and the open shortfall alerts in that range. Read only, online only and kept in memory: the server works the needs out
// each time it is asked. Only members who supervise shifts may read it (the look-ahead answers 403 for everyone else).

/** Unknown until GetCoverageAccess answers; unavailable when the flag is off (every route answers 404). */
export type ShiftCoverageStatus = 'unknown' | 'available' | 'unavailable';

/** The look-ahead's length when none is picked (Core's default). */
export const COVERAGE_DEFAULT_DAYS = 14;

type ShiftCoverageSlice = 'access' | 'lookAhead';

interface ShiftCoverageData extends SliceMeta<ShiftCoverageSlice> {
  status: ShiftCoverageStatus;
  access: CoverageAccessResultData | null;
  /** The needs and open alerts for `lookAheadDays` days from today; null until read. A 403 (`errors.lookAhead`) means the caller may not read coverage. */
  lookAhead: CoverageLookAheadResultData | null;
  lookAheadDays: number | null;
}

export interface ShiftCoverageState extends ShiftCoverageData {
  fetchAccess: (options?: FetchOptions) => Promise<CoverageAccessResultData | null>;
  /** The look-ahead for today and the next days - 1 days (1–31). */
  fetchLookAhead: (days: number, options?: FetchOptions) => Promise<CoverageLookAheadResultData | null>;
}

const initialData = (): ShiftCoverageData => ({
  ...emptySliceMeta<ShiftCoverageSlice>(),
  status: 'unknown',
  access: null,
  lookAhead: null,
  lookAheadDays: null,
});

/** A whole number of days Core accepts (1–31); anything else reads the default. */
export const coverageDays = (days: number): number => (Number.isInteger(days) && days >= 1 && days <= COVERAGE_MAX_DAYS ? days : COVERAGE_DEFAULT_DAYS);

let runner: SliceRunner<ShiftCoverageSlice, ShiftCoverageState>;

export const useShiftCoverageStore = create<ShiftCoverageState>()((set, get) => {
  runner = createSliceRunner<ShiftCoverageSlice, ShiftCoverageState>('shift-coverage', set);
  const ctx = () => getDataApiContext();

  /** Coverage is off (every route answers 404 while Shifts.Coverage is off): nothing it held is shown again. */
  const markUnavailable = (): void => set({ ...initialData(), status: 'unavailable' });

  /** A read refused with 404 that only the flag explains. A read from before a reset says nothing about this one. */
  const unavailableAfter = (result: { ok: false; error?: DataError; stale?: boolean }): void => {
    if (!result.stale && result.error?.status === 404) markUnavailable();
  };

  return {
    ...initialData(),

    fetchAccess: async (options) => {
      const result = await runner.run(
        'access',
        async () => unwrapItem(await getCoverageAccess(ctx())),
        (access) => ({ access, status: access?.Enabled === true ? ('available' as const) : ('unavailable' as const) }),
        { trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      unavailableAfter(result);

      return get().access;
    },

    fetchLookAhead: async (days, options) => {
      const span = coverageDays(days);
      const state = get();

      if (state.lookAhead && state.lookAheadDays === span && !options?.bypassCache) return state.lookAhead;

      const result = await runner.run(
        'lookAhead',
        async () => unwrapItem(await getCoverageLookAhead(ctx(), { days: span })),
        (lookAhead) => ({ lookAhead, lookAheadDays: span }),
        { flightKey: `lookAhead:${span}`, raceKey: 'lookAhead', trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      unavailableAfter(result);

      // 403: the caller no longer supervises shifts; the access read says what to show.
      if (!result.stale && result.error?.status === 403) {
        set({ lookAhead: null, lookAheadDays: null });
        void get().fetchAccess({ bypassCache: true });
      }

      return null;
    },
  };
});

registerDataStoreReset<ShiftCoverageState>('shift-coverage', useShiftCoverageStore, initialData, () => runner.invalidate());
