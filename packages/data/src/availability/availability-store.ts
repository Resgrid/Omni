import { deleteAvailability, getAvailabilityAccess, getMyAvailability, getTeamAvailability, saveAvailability } from '@resgrid/api';
import {
  AVAILABILITY_WINDOW_ERROR_CODES,
  type AvailabilityAccessResultData,
  type AvailabilityActionResultData,
  type AvailabilityApiResult,
  type AvailabilityWindowData,
  type AvailabilityWindowErrorCode,
  type TeamAvailabilityDayData,
} from '@resgrid/models';
import { create } from 'zustand';

import { unwrapItem, unwrapList } from '../core/envelope';
import { type DataError, toDataError } from '../core/errors';
import { registerDataStoreReset } from '../core/reset';
import { getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

// Shifts SM4 availability and stand-by (Shifts.Availability, free tier): the member's own windows (read, add, change, remove) and the
// supervisors' read-only team view. Online only and kept in memory: the server expands the weekly windows and decides who may read whom,
// so nothing is written to the device. Labor classes, segment adjustments and a supervisor's edits of a member's windows stay on the web.

/** Unknown until GetAvailabilityAccess answers; unavailable when the flag is off (every route answers 404). */
export type AvailabilityFeatureStatus = 'unknown' | 'available' | 'unavailable';

/** A team view range: department-local dates ("yyyy-MM-dd", both counted; Core allows at most 62 days). */
export interface AvailabilityDayRange {
  from: string;
  to: string;
}

/** Why a write did not go ahead: Core's error name, or `network` (no answer), `unavailable` (404: the flag is off) or `unknown`. */
export type AvailabilityWriteError = AvailabilityWindowErrorCode | 'network' | 'unavailable' | 'unknown';

/** What a save or delete did. */
export interface AvailabilityWriteOutcome {
  success: boolean;
  /** Null on success. */
  error: AvailabilityWriteError | null;
  /** The saved window's id (a new window's too). */
  id: number | null;
}

const WINDOW_ERROR_CODES = new Set<string>(AVAILABILITY_WINDOW_ERROR_CODES);

const isWindowErrorCode = (value: string): value is AvailabilityWindowErrorCode => WINDOW_ERROR_CODES.has(value);

const failure = (error: AvailabilityWriteError): AvailabilityWriteOutcome => ({ success: false, error, id: null });

/** A write's answer as an outcome (Core refuses with HTTP 200, `Status: "failure"` and the error name in `Data.Error`). */
export const toAvailabilityOutcome = (result: AvailabilityApiResult<AvailabilityActionResultData | null> | null | undefined): AvailabilityWriteOutcome => {
  const data = result?.Data ?? null;

  if (!data) return failure('unknown');

  if (data.Success === true) return { success: true, error: null, id: data.Id ?? null };
  const code = (data.Error ?? '').trim().toLowerCase();

  return failure(isWindowErrorCode(code) ? code : 'unknown');
};

/** A write that got no usable answer: no answer is `network`, 404 the feature is off. */
export const availabilityFailureCode = (dataError: DataError): AvailabilityWriteError => {
  if (dataError.code === 'network' || dataError.code === 'timeout') return 'network';

  if (dataError.status === 404) return 'unavailable';

  return 'unknown';
};

type AvailabilitySlice = 'access' | 'mine' | 'team';

interface AvailabilityData extends SliceMeta<AvailabilitySlice> {
  status: AvailabilityFeatureStatus;
  access: AvailabilityAccessResultData | null;
  /** The caller's windows (weekly and one-off); null until read. */
  windows: AvailabilityWindowData[] | null;
  /** The team view's days for `teamRange`; null until read. A 404 here (`errors.team`) means the caller supervises no one. */
  teamDays: TeamAvailabilityDayData[] | null;
  teamRange: AvailabilityDayRange | null;
}

export interface AvailabilityState extends AvailabilityData {
  fetchAccess: (options?: FetchOptions) => Promise<AvailabilityAccessResultData | null>;
  fetchMine: (options?: FetchOptions) => Promise<AvailabilityWindowData[] | null>;
  fetchTeam: (range: AvailabilityDayRange, options?: FetchOptions) => Promise<TeamAvailabilityDayData[] | null>;
  /** Adds (MemberAvailabilityId 0) or changes one of the caller's windows; the windows (and a team view read before) are read again after. */
  saveWindow: (window: AvailabilityWindowData) => Promise<AvailabilityWriteOutcome>;
  deleteWindow: (memberAvailabilityId: number) => Promise<AvailabilityWriteOutcome>;
}

const initialData = (): AvailabilityData => ({
  ...emptySliceMeta<AvailabilitySlice>(),
  status: 'unknown',
  access: null,
  windows: null,
  teamDays: null,
  teamRange: null,
});

let runner: SliceRunner<AvailabilitySlice, AvailabilityState>;

export const useAvailabilityStore = create<AvailabilityState>()((set, get) => {
  runner = createSliceRunner<AvailabilitySlice, AvailabilityState>('availability', set);
  const ctx = () => getDataApiContext();

  /** Availability is off (every route answers 404 while Shifts.Availability is off): nothing it held is shown again. */
  const markUnavailable = (): void => set({ ...initialData(), status: 'unavailable' });

  /** A read refused with 404 that only the flag explains. A read from before a reset says nothing about this one. */
  const unavailableAfter = (result: { ok: false; error?: DataError; stale?: boolean }): void => {
    if (!result.stale && result.error?.status === 404) markUnavailable();
  };

  /** Reads again what a write changed: the windows, and the team view when one was read. */
  const refreshAfter = async (): Promise<void> => {
    const state = get();
    const tasks: Promise<unknown>[] = [state.fetchMine({ bypassCache: true })];

    if (state.teamRange) tasks.push(state.fetchTeam(state.teamRange, { bypassCache: true }));
    await Promise.all(tasks);
  };

  /** Runs a write; a success reads the windows again, a 404 hides the feature. */
  const write = async (send: () => Promise<AvailabilityApiResult<AvailabilityActionResultData | null>>): Promise<AvailabilityWriteOutcome> => {
    const generation = runner.generation();
    let outcome: AvailabilityWriteOutcome;

    try {
      outcome = toAvailabilityOutcome(await send());
    } catch (error) {
      if (generation !== runner.generation()) return failure('unknown');
      const code = availabilityFailureCode(toDataError(error));

      if (code === 'unavailable') markUnavailable();

      return failure(code);
    }

    // The session changed while the write was out: its answer belongs to the earlier one, whose windows are gone.
    if (generation !== runner.generation()) return outcome;

    if (outcome.success) await refreshAfter();

    return outcome;
  };

  return {
    ...initialData(),

    fetchAccess: async (options) => {
      const result = await runner.run(
        'access',
        async () => unwrapItem(await getAvailabilityAccess(ctx())),
        (access) => ({ access, status: access?.Enabled === true ? ('available' as const) : ('unavailable' as const) }),
        { trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      unavailableAfter(result);

      return get().access;
    },

    fetchMine: async (options) => {
      const known = get().windows;

      if (known && !options?.bypassCache) return known;

      const result = await runner.run(
        'mine',
        async () => unwrapList(await getMyAvailability(ctx())),
        (windows) => ({ windows }),
        { trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      unavailableAfter(result);

      return null;
    },

    fetchTeam: async (range, options) => {
      const state = get();

      if (state.teamDays && state.teamRange?.from === range.from && state.teamRange.to === range.to && !options?.bypassCache) return state.teamDays;

      const result = await runner.run(
        'team',
        async () => unwrapList(await getTeamAvailability(ctx(), { from: range.from, to: range.to })),
        (teamDays) => ({ teamDays, teamRange: { from: range.from, to: range.to } }),
        { flightKey: `team:${range.from}|${range.to}`, raceKey: 'team', trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      // 404: the caller supervises no one (or availability was turned off; the access read says which).
      if (!result.stale && result.error?.status === 404) {
        set({ teamDays: null, teamRange: null });
        void get().fetchAccess({ bypassCache: true });
      }

      return null;
    },

    saveWindow: (window) => write(() => saveAvailability(ctx(), { ...window, UserId: null })),

    deleteWindow: (memberAvailabilityId) => write(() => deleteAvailability(ctx(), { MemberAvailabilityId: memberAvailabilityId })),
  };
});

registerDataStoreReset<AvailabilityState>('availability', useAvailabilityStore, initialData, () => runner.invalidate());
