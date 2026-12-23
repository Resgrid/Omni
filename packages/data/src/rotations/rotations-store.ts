import { getReliefDays, getRotationAccess, getRotationCrews, getShiftDayPositions, getShiftRotation, overrideSeat, removeSeatOverride } from '@resgrid/api';
import {
  type OverrideSeatInput,
  type ReliefDayData,
  ROTATION_ERRORS,
  type RotationAccessResultData,
  type RotationActionResultData,
  type RotationApiResult,
  type RotationCrewData,
  type RotationErrorCode,
  type ShiftDayPositionsData,
  type ShiftRotationDetailData,
} from '@resgrid/models';
import { create } from 'zustand';

import { unwrapItem, unwrapList } from '../core/envelope';
import { type DataError, toDataError } from '../core/errors';
import { registerDataStoreReset } from '../core/reset';
import { getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

// Shifts SM3 rotations and positions (Shifts.Rotations, free tier): crews on duty, a shift day's seats (and, on request, move-up and
// backfill suggestions), relief days and the relief rules' time-off types. Online only and kept in memory: the server evaluates the seats
// and the rotation each time it is asked. The one write is a supervisor's seat override in Block mode ("Seat anyway") and its removal: a
// deliberate, audited act made while looking at the seat, so it is sent at once and never queued. Patterns, positions and coverage are
// managed on the web.

/** Unknown until GetRotationAccess answers; unavailable when the flag is off (every route answers 404) or the server lacks rotations. */
export type RotationsAvailability = 'unknown' | 'available' | 'unavailable';

/** Department-local dates ("yyyy-MM-dd", both counted; Core allows at most 400 days apart). */
export interface RotationDayRange {
  from: string;
  to: string;
}

/** Why a seat override (or its removal) did not go through: one of Core's codes, or why no answer came. */
export type RotationFailureCode = RotationErrorCode | 'network' | 'unavailable' | 'unknown';

export interface RotationActionOutcome {
  success: boolean;
  /** Null on success. */
  error: RotationFailureCode | null;
  /** On success, the row the action is about (an override id). */
  id: number | null;
}

/** A Core error code as a known failure (an unknown code reads as `unknown`). */
export const rotationFailureCode = (code: string | null | undefined): RotationFailureCode => ROTATION_ERRORS.find((known) => known === code) ?? 'unknown';

type RotationsSlice = 'access' | 'crews' | 'dayPositions' | 'daySuggestions' | 'reliefDays' | 'shiftRotation';

interface RotationsData extends SliceMeta<RotationsSlice> {
  availability: RotationsAvailability;
  access: RotationAccessResultData | null;
  /** Crews bound to shifts; null until read. */
  crews: RotationCrewData[] | null;
  /** A shift day's seats, by shift day id. */
  positionsByDayId: Record<string, ShiftDayPositionsData>;
  /** Shift days GetShiftDayPositions answered 404 for (no such day, or not the department's). */
  missingDayIds: Record<string, true>;
  /** A shift day's seats read with `suggestions=true` (each short seat's move-up and backfill suggestions), by shift day id. */
  suggestionsByDayId: Record<string, ShiftDayPositionsData>;
  /** The department's relief days in `reliefRange`; null until read. */
  reliefDays: ReliefDayData[] | null;
  reliefRange: RotationDayRange | null;
  /** A shift's rotation (binding, exceptions, relief rules with their time-off type), by shift id. */
  shiftRotationsById: Record<string, ShiftRotationDetailData>;
}

export interface RotationsState extends RotationsData {
  fetchAccess: (options?: FetchOptions) => Promise<RotationAccessResultData | null>;
  fetchCrews: (options?: FetchOptions) => Promise<RotationCrewData[] | null>;
  /** A shift day's seats; null with `missingDayIds[id]` when the day is not found. An id that is not a whole number asks nothing. */
  fetchDayPositions: (shiftDayId: string, options?: FetchOptions) => Promise<ShiftDayPositionsData | null>;
  /** A shift day's seats with each short seat's move-up and backfill suggestions (read only); always asks the server. */
  fetchDaySuggestions: (shiftDayId: string) => Promise<ShiftDayPositionsData | null>;
  fetchReliefDays: (range: RotationDayRange, options?: FetchOptions) => Promise<ReliefDayData[] | null>;
  /** A shift's rotation (its relief rules name their time-off type); null when the shift is not found or could not be read. */
  fetchShiftRotation: (shiftId: number, options?: FetchOptions) => Promise<ShiftRotationDetailData | null>;
  /** Online: "Seat anyway" for a member a Block-mode seat keeps out, then reads the day's seats (and suggestions, when read) again. */
  overrideSeat: (input: OverrideSeatInput) => Promise<RotationActionOutcome>;
  /** Online: removes a seat override (the member is kept out again), then reads the day's seats again. */
  removeSeatOverride: (shiftDayId: number, shiftSeatOverrideId: number) => Promise<RotationActionOutcome>;
}

const initialData = (): RotationsData => ({
  ...emptySliceMeta<RotationsSlice>(),
  availability: 'unknown',
  access: null,
  crews: null,
  positionsByDayId: {},
  missingDayIds: {},
  suggestionsByDayId: {},
  reliefDays: null,
  reliefRange: null,
  shiftRotationsById: {},
});

const withoutKey = <T>(record: Record<string, T>, key: string) => {
  if (!(key in record)) return record;
  const next = { ...record };

  delete next[key];

  return next;
};

const SHIFT_DAY_ID = /^\d{1,10}$/;

const isWholeId = (value: number): boolean => Number.isSafeInteger(value) && value > 0;

/** The failure a thrown write stands for: no answer is `network`, a 404 that rotations are off, 403 not allowed. */
const thrownFailure = (error: DataError): 'network' | 'unavailable' | 'not_allowed' | 'unknown' => {
  if (error.code === 'network' || error.code === 'timeout') return 'network';

  if (error.status === 404) return 'unavailable';

  return error.status === 403 ? 'not_allowed' : 'unknown';
};

const toActionOutcome = (result: RotationApiResult<RotationActionResultData | null> | null | undefined): RotationActionOutcome => {
  const data = result?.Data ?? null;

  if (!data) return { success: false, error: 'unknown', id: null };
  const success = data.Success === true;

  return { success, error: success ? null : rotationFailureCode(data.Error), id: success ? (data.Id ?? null) : null };
};

let runner: SliceRunner<RotationsSlice, RotationsState>;

export const useRotationsStore = create<RotationsState>()((set, get) => {
  runner = createSliceRunner<RotationsSlice, RotationsState>('rotations', set);
  const ctx = () => getDataApiContext();

  /** Rotations are off (any route answers 404 while Shifts.Rotations is off): nothing they held is shown again. */
  const markUnavailable = (): void => set({ ...initialData(), availability: 'unavailable' });

  /** A read refused with 404 that only the flag explains. A read from before a reset says nothing about this one. */
  const unavailableAfter = (result: { ok: false; error?: DataError; stale?: boolean }): void => {
    if (!result.stale && result.error?.status === 404) markUnavailable();
  };

  /** Reads again what a seat write changed: the day's seats, and its suggestions when they were read. */
  const refreshDay = async (shiftDayId: number): Promise<void> => {
    const id = String(shiftDayId);
    const tasks: Promise<unknown>[] = [get().fetchDayPositions(id, { bypassCache: true })];

    if (get().suggestionsByDayId[id]) tasks.push(get().fetchDaySuggestions(id));
    await Promise.all(tasks);
  };

  /** Runs a seat write; a success, or a refusal (the seat may have changed under the supervisor), reads the day again. */
  const write = async (shiftDayId: number, send: () => Promise<RotationApiResult<RotationActionResultData | null>>): Promise<RotationActionOutcome> => {
    const generation = runner.generation();
    let outcome: RotationActionOutcome;

    try {
      outcome = toActionOutcome(await send());
    } catch (error) {
      if (generation !== runner.generation()) return { success: false, error: 'unknown', id: null };
      const failure = thrownFailure(toDataError(error));

      if (failure === 'unavailable') markUnavailable();

      return { success: false, error: failure, id: null };
    }

    // The session changed while the write was out: its answer belongs to the earlier one, whose seats are gone.
    if (generation !== runner.generation()) return outcome;
    await refreshDay(shiftDayId);

    return outcome;
  };

  return {
    ...initialData(),

    fetchAccess: async (options) => {
      const result = await runner.run(
        'access',
        async () => unwrapItem(await getRotationAccess(ctx())),
        (access) => ({ access, availability: access?.Enabled === true ? ('available' as const) : ('unavailable' as const) }),
        { trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      unavailableAfter(result);

      return get().access;
    },

    fetchCrews: async (options) => {
      const known = get().crews;

      if (known && !options?.bypassCache) return known;

      const result = await runner.run(
        'crews',
        async () => unwrapList(await getRotationCrews(ctx())),
        (crews) => ({ crews }),
        { trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      unavailableAfter(result);

      return null;
    },

    fetchDayPositions: async (shiftDayId, options) => {
      const id = shiftDayId.trim();

      if (!SHIFT_DAY_ID.test(id)) return null;

      const cached = get().positionsByDayId[id];

      if (cached && !options?.bypassCache) return cached;

      const result = await runner.run(
        'dayPositions',
        async () => unwrapItem(await getShiftDayPositions(ctx(), { shiftDayId: Number(id) })),
        (day, state) =>
          day
            ? { positionsByDayId: { ...state.positionsByDayId, [id]: day }, missingDayIds: withoutKey(state.missingDayIds, id) }
            : { positionsByDayId: withoutKey(state.positionsByDayId, id), missingDayIds: { ...state.missingDayIds, [id]: true as const } },
        { flightKey: `day:${id}`, raceKey: `day:${id}`, trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      // 404: no such shift day (or rotations were turned off; the access read says which).
      if (!result.stale && result.error?.status === 404) {
        set((state) => ({ positionsByDayId: withoutKey(state.positionsByDayId, id), missingDayIds: { ...state.missingDayIds, [id]: true } }));
        void get().fetchAccess({ bypassCache: true });
      }

      return null;
    },

    fetchDaySuggestions: async (shiftDayId) => {
      const id = shiftDayId.trim();

      if (!SHIFT_DAY_ID.test(id)) return null;

      // Its own slice and lane: the suggestions read is heavier than the seats and must not drop (or be dropped by) a seats read.
      const result = await runner.run(
        'daySuggestions',
        async () => unwrapItem(await getShiftDayPositions(ctx(), { shiftDayId: Number(id), suggestions: true })),
        (day, state) => ({ suggestionsByDayId: day ? { ...state.suggestionsByDayId, [id]: day } : withoutKey(state.suggestionsByDayId, id) }),
        { flightKey: `suggest:${id}`, raceKey: `suggest:${id}`, trailing: true }
      );

      return result.ok ? result.value : null;
    },

    fetchReliefDays: async (range, options) => {
      const state = get();

      if (state.reliefDays && state.reliefRange?.from === range.from && state.reliefRange.to === range.to && !options?.bypassCache) return state.reliefDays;

      const result = await runner.run(
        'reliefDays',
        async () => unwrapList(await getReliefDays(ctx(), { from: range.from, to: range.to })),
        (reliefDays) => ({ reliefDays, reliefRange: { from: range.from, to: range.to } }),
        { flightKey: `reliefDays:${range.from}|${range.to}`, raceKey: 'reliefDays', trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      unavailableAfter(result);

      return null;
    },

    fetchShiftRotation: async (shiftId, options) => {
      if (!isWholeId(shiftId)) return null;
      const id = String(shiftId);
      const cached = get().shiftRotationsById[id];

      if (cached && !options?.bypassCache) return cached;

      // A 404 here is as often a shift that is gone as rotations turned off: the crews and relief reads decide availability.
      const result = await runner.run(
        'shiftRotation',
        async () => unwrapItem(await getShiftRotation(ctx(), { shiftId })),
        (rotation, state) => ({ shiftRotationsById: rotation ? { ...state.shiftRotationsById, [id]: rotation } : withoutKey(state.shiftRotationsById, id) }),
        { flightKey: `rotation:${id}`, raceKey: `rotation:${id}`, trailing: options?.bypassCache === true }
      );

      return result.ok ? result.value : (get().shiftRotationsById[id] ?? null);
    },

    overrideSeat: async (input) => {
      if (!isWholeId(input.ShiftDayId) || !isWholeId(input.ShiftPositionId) || !input.UserId?.trim()) return { success: false, error: 'not_found', id: null };

      return write(input.ShiftDayId, () => overrideSeat(ctx(), { ShiftDayId: input.ShiftDayId, ShiftPositionId: input.ShiftPositionId, UserId: input.UserId }));
    },

    removeSeatOverride: async (shiftDayId, shiftSeatOverrideId) => {
      if (!isWholeId(shiftDayId) || !isWholeId(shiftSeatOverrideId)) return { success: false, error: 'not_found', id: null };

      return write(shiftDayId, () => removeSeatOverride(ctx(), { shiftSeatOverrideId }));
    },
  };
});

registerDataStoreReset<RotationsState>('rotations', useRotationsStore, initialData, () => runner.invalidate());
