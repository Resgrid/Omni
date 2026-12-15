import { assignBoardMember, getShiftBoardDay, moveBoardMember, removeBoardMember } from '@resgrid/api';
import {
  type LaborRuleFindingData,
  SHIFT_BOARD_ERROR_ALIASES,
  SHIFT_BOARD_ERRORS,
  type ShiftBoardActionResult,
  type ShiftBoardAssignInput,
  type ShiftBoardData,
  type ShiftBoardErrorCode,
  type ShiftBoardMoveInput,
  type ShiftBoardRemoveInput,
} from '@resgrid/models';
import { create } from 'zustand';

import { refreshBadgeCountsSoon } from '../badge-counts/badge-counts-store';
import { unwrapItem } from '../core/envelope';
import { type DataError, toDataError } from '../core/errors';
import { registerDataStoreReset } from '../core/reset';
import { getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

// Shifts SM2 day board (shifts plan §5.4 Responder "Supervisors get … a day board (tap-to-assign, no drag needed)"): one shift day from
// `ShiftBoard/GetBoardDay` with the department pool, and the supervisor's assign / move / remove writes for this day only or from this day
// on. Online only and kept in memory: a board change is a deliberate act made while looking at the day, so it is sent at once and never
// queued. Behind `Shifts.Workspace` (the route answers 404 while the flag or the board is off).

/** Why a board write did not go through: one of Core's codes, or why no answer came. */
export type ShiftBoardFailureCode = ShiftBoardErrorCode | 'network' | 'unavailable' | 'unknown';

export interface ShiftBoardOutcome {
  success: boolean;
  /** Null on success. */
  error: ShiftBoardFailureCode | null;
  /** Labor rules asked for a reason: send the write again with one. */
  requiresReason: boolean;
  /** Why labor rules refused it, or the notes of one that went ahead. */
  laborRuleFindings: LaborRuleFindingData[];
}

/**
 * A Core board error code as a known failure: the board's own codes, the roster-change reasons "From this day on" answers with (their
 * board meaning, `SHIFT_BOARD_ERROR_ALIASES`), and anything else as `unknown`.
 */
export const shiftBoardFailureCode = (code: string | null | undefined): ShiftBoardFailureCode =>
  SHIFT_BOARD_ERRORS.find((known) => known === code) ?? Object.entries(SHIFT_BOARD_ERROR_ALIASES).find(([alias]) => alias === code)?.[1] ?? 'unknown';

type ShiftBoardSlice = 'day';

interface ShiftBoardStoreData extends SliceMeta<ShiftBoardSlice> {
  /** A shift day's board (its day, shift, roles, groups and the pool), by shift day id. */
  daysById: Record<string, ShiftBoardData>;
  /** Shift days the board answered 404 or not found for (no such day, or the board is off). */
  missingDayIds: Record<string, true>;
  /** The write in flight, by shift day id (one at a time per day). */
  busyDayIds: Record<string, true>;
}

export interface ShiftBoardState extends ShiftBoardStoreData {
  /** A shift day's board; null with `missingDayIds[id]` when the day is not on the board. An id that is not a whole number asks nothing. */
  fetchDay: (shiftDayId: string, options?: FetchOptions) => Promise<ShiftBoardData | null>;
  assignMember: (input: ShiftBoardAssignInput) => Promise<ShiftBoardOutcome>;
  moveMember: (input: ShiftBoardMoveInput) => Promise<ShiftBoardOutcome>;
  removeMember: (input: ShiftBoardRemoveInput) => Promise<ShiftBoardOutcome>;
}

const initialData = (): ShiftBoardStoreData => ({ ...emptySliceMeta<ShiftBoardSlice>(), daysById: {}, missingDayIds: {}, busyDayIds: {} });

const SHIFT_DAY_ID = /^[1-9]\d{0,9}$/;

const withoutKey = <T>(record: Record<string, T>, key: string) => {
  if (!(key in record)) return record;
  const next = { ...record };

  delete next[key];

  return next;
};

/** A board write's answer as an outcome: a `Failure` status or an error code is a refusal. */
export const toShiftBoardOutcome = (result: ShiftBoardActionResult | null | undefined): ShiftBoardOutcome => {
  const code = result?.ErrorCode ? result.ErrorCode : null;
  const failed = !result || code !== null || result.Status?.toLowerCase() === 'failure';

  return {
    success: !failed,
    error: failed ? shiftBoardFailureCode(code) : null,
    requiresReason: failed && result?.RequiresReason === true,
    laborRuleFindings: result?.LaborRuleFindings ?? [],
  };
};

const thrownOutcome = (error: DataError): ShiftBoardOutcome => {
  const code: ShiftBoardFailureCode = error.code === 'network' || error.code === 'timeout' ? 'network' : error.status === 404 ? 'unavailable' : error.status === 403 ? 'not_allowed' : 'unknown';

  return { success: false, error: code, requiresReason: false, laborRuleFindings: [] };
};

let runner: SliceRunner<ShiftBoardSlice, ShiftBoardState>;

export const useShiftBoardStore = create<ShiftBoardState>()((set, get) => {
  runner = createSliceRunner<ShiftBoardSlice, ShiftBoardState>('shift-board', set);
  const ctx = () => getDataApiContext();

  /** Runs one write for a day, then reads the day again (the answer's day alone lacks the pool and the checks). */
  const write = async (shiftDayId: number, send: () => Promise<ShiftBoardActionResult>): Promise<ShiftBoardOutcome> => {
    const id = String(shiftDayId);

    if (get().busyDayIds[id]) return { success: false, error: 'unknown', requiresReason: false, laborRuleFindings: [] };
    // A write that settles after a reset (sign-out, another department) touches nothing the next session holds.
    const generation = runner.generation();

    set((state) => ({ busyDayIds: { ...state.busyDayIds, [id]: true } }));

    try {
      const outcome = toShiftBoardOutcome(await send());

      if (outcome.success && generation === runner.generation()) {
        await get().fetchDay(id, { bypassCache: true });
        // An assignment moves today's shifts on the Shifts badge.
        refreshBadgeCountsSoon();
      }

      return outcome;
    } catch (error) {
      return thrownOutcome(toDataError(error));
    } finally {
      if (generation === runner.generation()) set((state) => ({ busyDayIds: withoutKey(state.busyDayIds, id) }));
    }
  };

  return {
    ...initialData(),

    fetchDay: async (shiftDayId, options) => {
      if (!SHIFT_DAY_ID.test(shiftDayId)) return null;

      const result = await runner.run(
        'day',
        async () => unwrapItem(await getShiftBoardDay(ctx(), { shiftDayId: Number(shiftDayId) })),
        (board, state) =>
          board && board.Days.length > 0
            ? { daysById: { ...state.daysById, [shiftDayId]: board }, missingDayIds: withoutKey(state.missingDayIds, shiftDayId) }
            : { daysById: withoutKey(state.daysById, shiftDayId), missingDayIds: { ...state.missingDayIds, [shiftDayId]: true as const } },
        { flightKey: `day:${shiftDayId}`, raceKey: `day:${shiftDayId}`, trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value && result.value.Days.length > 0 ? result.value : null;

      if (!result.stale && result.error?.status === 404) set((state) => ({ missingDayIds: { ...state.missingDayIds, [shiftDayId]: true as const } }));

      return get().daysById[shiftDayId] ?? null;
    },

    assignMember: (input) => write(input.ShiftDayId, () => assignBoardMember(ctx(), { ...input, LaborRuleReason: input.LaborRuleReason?.trim() || undefined })),
    moveMember: (input) => write(input.ShiftDayId, () => moveBoardMember(ctx(), { ...input, LaborRuleReason: input.LaborRuleReason?.trim() || undefined })),
    removeMember: (input) => write(input.ShiftDayId, () => removeBoardMember(ctx(), input)),
  };
});

registerDataStoreReset<ShiftBoardState>('shift-board', useShiftBoardStore, initialData, () => runner.invalidate());
