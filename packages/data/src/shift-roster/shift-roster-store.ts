import { getRoster, getRosterRange } from '@resgrid/api';
import { parseApiUtcDate } from '@resgrid/core/utils/dates';
import type { RosterRangeResultData, RosterResultData, RosterSegmentResultData } from '@resgrid/models';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { unwrapItem } from '../core/envelope';
import type { DataError } from '../core/errors';
import { dataPersistOptions, registerPersistedStore } from '../core/persist';
import { registerDataStoreReset } from '../core/reset';
import { dataNow, getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

// Shifts SM1 resolved roster for every app (shifts plan §4.3, §5.4): `Shifts/GetRoster` (segments running in a window: who is on now, a
// unit's crew today) and `Shifts/GetRosterRange` (each department-local date with its shift days, roster and needs: the calendar's week and
// agenda views, BigBoard's shift roster panel, the desk's day rosters). Dates are department-local "yyyy-MM-dd" strings worked out by the
// screens in the department's zone (SF-17); this store never reads the device date. A failed read is an error, never an empty roster
// (SF-13). The last few windows are persisted so a wall board or a crew screen still shows the roster offline (stale, with the time read).

/** Unknown until a roster read answers; unavailable when the server has no roster reads (404 from a server before Shifts SM1). */
export type ShiftRosterAvailability = 'unknown' | 'available' | 'unavailable';

/** Department-local dates, both counted. Core allows at most 62 days. */
export interface ShiftRosterWindow {
  start: string;
  end: string;
}

/** A GetRosterRange request: the window, optionally one shift and the SM3 seats (≤ 14 days, Shifts.Rotations on). */
export interface ShiftRosterRangeRequest extends ShiftRosterWindow {
  shiftId?: string | null;
  includeSeats?: boolean;
}

/** How many windows of each kind are kept (memory and the persisted copy): the visible one and the few around it. */
export const SHIFT_ROSTER_KEPT_WINDOWS = 6;

type ShiftRosterSlice = 'roster' | 'range';

interface ShiftRosterData extends SliceMeta<ShiftRosterSlice> {
  availability: ShiftRosterAvailability;
  /** GetRoster windows by `rosterKey`. */
  rosters: Record<string, RosterResultData>;
  /** GetRosterRange windows by `rangeKey`. */
  ranges: Record<string, RosterRangeResultData>;
  /** When each window was read (epoch ms), by key: a persisted window shows its age offline. */
  readAt: Record<string, number>;
  /** Keys whose last read failed (the screen shows an error, or the stale copy with a warning). */
  failed: Record<string, DataError>;
}

export interface ShiftRosterState extends ShiftRosterData {
  /** Segments running in the window (`GetRoster`); null when the read failed or the server has no roster read. */
  fetchRoster: (window: ShiftRosterWindow, options?: FetchOptions) => Promise<RosterResultData | null>;
  /** Each date of the window with its shift days, roster and needs (`GetRosterRange`); null when the read failed. */
  fetchRange: (request: ShiftRosterRangeRequest, options?: FetchOptions) => Promise<RosterRangeResultData | null>;
}

/** The store key of a GetRoster window. */
export const rosterKey = (window: ShiftRosterWindow): string => `roster:${window.start}|${window.end}`;

/** The store key of a GetRosterRange request. */
export const rangeKey = (request: ShiftRosterRangeRequest): string => `range:${request.start}|${request.end}|${request.shiftId ?? ''}|${request.includeSeats === true ? 1 : 0}`;

const initialData = (): ShiftRosterData => ({
  ...emptySliceMeta<ShiftRosterSlice>(),
  availability: 'unknown',
  rosters: {},
  ranges: {},
  readAt: {},
  failed: {},
});

/** Keeps the newest `SHIFT_ROSTER_KEPT_WINDOWS` entries of a map (by read time), dropping the rest (the persisted copy stays small). */
const keepNewest = <T>(entries: Record<string, T>, readAt: Record<string, number>): Record<string, T> => {
  const keys = Object.keys(entries);

  if (keys.length <= SHIFT_ROSTER_KEPT_WINDOWS) return entries;
  const kept = keys.sort((a, b) => (readAt[b] ?? 0) - (readAt[a] ?? 0)).slice(0, SHIFT_ROSTER_KEPT_WINDOWS);

  return Object.fromEntries(kept.map((key) => [key, entries[key]]));
};

/** The read times of the windows still kept (rosters and ranges share them): an evicted window's time leaves the persisted copy too. */
const keptReadAt = <R, G>(readAt: Record<string, number>, rosters: Record<string, R>, ranges: Record<string, G>): Record<string, number> =>
  Object.fromEntries(Object.entries(readAt).filter(([key]) => key in rosters || key in ranges));

const withoutKey = <T>(record: Record<string, T>, key: string) => {
  if (!(key in record)) return record;
  const next = { ...record };

  delete next[key];

  return next;
};

const EMPTY_ROSTER = (window: ShiftRosterWindow): RosterResultData => ({ TimeZone: null, FromUtc: window.start, ToUtc: window.end, StaticCrewsOnDuty: false, Segments: [] });

let runner: SliceRunner<ShiftRosterSlice, ShiftRosterState>;

export const useShiftRosterStore = create<ShiftRosterState>()(
  persist(
    (set, get) => {
      runner = createSliceRunner<ShiftRosterSlice, ShiftRosterState>('shift-roster', set);
      const ctx = () => getDataApiContext();

      /** A failed read: 404 means this server has no roster reads; anything else is an error on that window (never an empty roster). */
      const noteFailure = (key: string, result: { ok: false; error?: DataError; stale?: boolean }): void => {
        if (result.stale || !result.error) return;
        const error = result.error;

        set((state) => {
          const failed = { ...state.failed, [key]: error };

          return error.status === 404 ? { failed, availability: 'unavailable' as const } : { failed };
        });
      };

      return {
        ...initialData(),

        fetchRoster: async (window, options) => {
          const key = rosterKey(window);

          const result = await runner.run(
            'roster',
            // GetRoster answers `NotFound` (HTTP 200) when the window has no segments: an empty roster, not an error.
            async () => unwrapItem(await getRoster(ctx(), { start: window.start, end: window.end })) ?? EMPTY_ROSTER(window),
            (roster, state) => {
              const readAt = { ...state.readAt, [key]: dataNow() };
              const rosters = keepNewest({ ...state.rosters, [key]: roster }, readAt);

              return { availability: 'available' as const, rosters, readAt: keptReadAt(readAt, rosters, state.ranges), failed: withoutKey(state.failed, key) };
            },
            { flightKey: key, raceKey: key, trailing: options?.bypassCache === true }
          );

          if (result.ok) return result.value;
          noteFailure(key, result);

          return null;
        },

        fetchRange: async (request, options) => {
          const key = rangeKey(request);

          const result = await runner.run(
            'range',
            async () => {
              const params: NonNullable<Parameters<typeof getRosterRange>[1]> = { start: request.start, end: request.end };

              if (request.shiftId) params.shiftId = request.shiftId;

              if (request.includeSeats) params.includeSeats = true;

              const range = unwrapItem(await getRosterRange(ctx(), params));

              return range ?? { TimeZone: null, FromUtc: request.start, ToUtc: request.end, StaticCrewsOnDuty: false, SeatsIncluded: false, Days: [] };
            },
            (range, state) => {
              const readAt = { ...state.readAt, [key]: dataNow() };
              const ranges = keepNewest({ ...state.ranges, [key]: range }, readAt);

              return { availability: 'available' as const, ranges, readAt: keptReadAt(readAt, state.rosters, ranges), failed: withoutKey(state.failed, key) };
            },
            { flightKey: key, raceKey: key, trailing: options?.bypassCache === true }
          );

          if (result.ok) return result.value;
          noteFailure(key, result);

          return null;
        },
      };
    },
    dataPersistOptions<ShiftRosterState, Pick<ShiftRosterData, 'rosters' | 'ranges' | 'readAt'>>({
      name: 'omni-shift-roster-storage',
      // The last few windows, for a wall board or a crew screen that loses its connection (shown stale, with the time read).
      partialize: (state) => ({ rosters: state.rosters, ranges: state.ranges, readAt: state.readAt }),
    })
  )
);

registerPersistedStore('omni-shift-roster-storage', useShiftRosterStore);

registerDataStoreReset<ShiftRosterState>('shift-roster', useShiftRosterStore, initialData, () => runner.invalidate());

/** Segments running at `nowMs` (start inclusive, end exclusive), confirmed or waiting, on leave or not: the caller filters further. */
export const segmentsRunningAt = (segments: readonly RosterSegmentResultData[], nowMs: number): RosterSegmentResultData[] =>
  segments.filter((segment) => {
    const start = parseApiUtcDate(segment.StartsOnUtc)?.getTime();
    const end = parseApiUtcDate(segment.EndsOnUtc)?.getTime();

    return start !== undefined && end !== undefined && start <= nowMs && nowMs < end;
  });
