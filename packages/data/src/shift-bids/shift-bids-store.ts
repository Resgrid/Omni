import { finishBidTurn, getBidTurn, getMyBidRounds, getShiftBidAccess, isApiError, pickShiftBid } from '@resgrid/api';
import type { BidderView, BidPickApiInput, BidPickResult, BidRoundSummaryView, BidTurnView, ShiftBidModuleAccess, ShiftBidsApiResult } from '@resgrid/models';
import { z } from 'zod';
import { create } from 'zustand';

import { unwrapItem, unwrapList } from '../core/envelope';
import { type DataError, isConnectivityError, toDataError } from '../core/errors';
import { registerDataStoreReset } from '../core/reset';
import { generateDataId, getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

// Workforce Pro SM8 bids, the member's side (Workforce.Pro + Workforce.Bids; shifts plan §4.16). Online only and kept in memory: a turn
// moves on by the minute (a turn starts, runs out, another bidder picks a day), so nothing is written to the device and every visit reads
// it again. A pick and finishing a turn are acts on the member's turn, decided by the server at that moment, so neither is queued:
// offline, the screen says so and the member tries again. A pick carries a request id (Core's idempotency key): a retry after no answer
// sends the same one, so a pick the server recorded before the answer was lost is never recorded twice. The server decides every right
// (`GetAccess`, `MyTurn`, `CanPick`); this store never infers one.

/** Whether bids can be used here: unknown until GetAccess answers; unavailable when it says not offered (or the server lacks it). */
export type ShiftBidsAvailability = 'unknown' | 'available' | 'unavailable';

/** A refusal's ProblemDetails type prefix (`shift_bids_<Code>`). */
const PROBLEM_PREFIX = 'shift_bids_';

/** The codes Core's ShiftBids controller refuses with (`ShiftBidCodes`). */
export const SHIFT_BID_SERVER_CODES = [
  'BidsUnavailable',
  'WorkforceProRequired',
  'SeatRequired',
  'PermissionRequired',
  'MembershipRequired',
  'NotFound',
  'InvalidInput',
  'Conflict',
  'NotDraft',
  'NotRunning',
  'NotYourTurn',
  'NoPicksLeft',
  'OutsidePeriod',
  'TooShort',
  'TooLong',
  'MemberLimitReached',
  'SlotsFull',
  'OptionFull',
  'OptionNotFound',
  'Overlaps',
  'InsufficientBalance',
  'TimeOffRefused',
  'NotEligible',
  'LaborRuleBlocked',
  'RosterRefused',
  'ReliefRefused',
  'NoBidders',
  'NoOptions',
  'SetupIncomplete',
  'ApplyDateInPast',
  'CannotVoid',
] as const;

export type ShiftBidServerCode = (typeof SHIFT_BID_SERVER_CODES)[number];

/** Core's code, `network` when no answer came, `unknown` for anything else (a code this app does not know yet included). */
export type ShiftBidErrorCode = ShiftBidServerCode | 'network' | 'unknown';

const SERVER_CODES: ReadonlySet<string> = new Set(SHIFT_BID_SERVER_CODES);

const isServerCode = (code: string): code is ShiftBidServerCode => SERVER_CODES.has(code);

/** The refusal's code (`NotYourTurn`, `SlotsFull` …), `network` when no answer came, `unknown` otherwise. */
export const shiftBidErrorCode = (error: DataError | null | undefined): ShiftBidErrorCode => {
  if (!error) return 'unknown';

  if (isConnectivityError(error)) return 'network';

  const code = error.problemType?.startsWith(PROBLEM_PREFIX) ? error.problemType.slice(PROBLEM_PREFIX.length) : '';

  if (isServerCode(code)) return code;

  return error.status === 402 ? 'WorkforceProRequired' : 'unknown';
};

/** 404 BidsUnavailable (Workforce.Pro or Workforce.Bids off), or a server without the ShiftBids controller. A missing round is NotFound. */
export const isShiftBidsUnavailable = (error: DataError | null | undefined): boolean => error?.status === 404 && (error.problemType === undefined || error.problemType === `${PROBLEM_PREFIX}BidsUnavailable`);

/** 402 WorkforceProRequired: the add-on lapsed, bids are read only. */
export const isShiftBidsReadOnlyError = (error: DataError | null | undefined): boolean => error?.status === 402;

/** A local day ("yyyy-MM-dd") from a date Core sent as a date-time with no zone (its date part), or null. */
export const toBidLocalDay = (value: string | null | undefined): string | null => /^(\d{4}-\d{2}-\d{2})/.exec(value?.trim() ?? '')?.[1] ?? null;

/** The SlotsFull refusal's body: the full days (local dates). Anything else in it is not read. */
const slotsFullBody = z.object({ fullDays: z.array(z.string()).optional() });

/** The full days a SlotsFull refusal named, as local days in order; empty for any other refusal. */
const fullDaysOf = (cause: unknown): string[] => {
  if (!isApiError(cause)) return [];

  const parsed = slotsFullBody.safeParse(cause.data);
  const days = new Set<string>();

  for (const value of parsed.success ? (parsed.data.fullDays ?? []) : []) {
    const day = toBidLocalDay(value);

    if (day) days.add(day);
  }

  return [...days].sort();
};

/** What the member picks: a vacation round's first and last day (local "yyyy-MM-dd"), or an option of the other kinds. */
export type BidChoice = { kind: 'days'; startDate: string; endDate: string } | { kind: 'option'; optionId: string };

/** A pick's or finish's answer: the server's result, or why it was refused (SlotsFull names the full days). */
export type ShiftBidActionOutcome<T> = { ok: true; value: T | null } | { ok: false; code: ShiftBidErrorCode; fullDays: string[] };

type ShiftBidsSlice = 'access' | 'rounds' | 'turn';

interface ShiftBidsData extends SliceMeta<ShiftBidsSlice> {
  availability: ShiftBidsAvailability;
  access: ShiftBidModuleAccess | null;
  /** My bid rounds, my turn first (null until read). */
  rounds: BidRoundSummaryView[] | null;
  /** Turn views read, by round id (memory only). */
  turnsByRound: Record<string, BidTurnView>;
  /** Rounds GetTurn answered 404 NotFound for (a draft, gone, or the member is not in it). */
  missingRoundIds: Record<string, true>;
  /** The last refused pick or finish (cleared when the next one starts). */
  actionError: DataError | null;
}

export interface ShiftBidsState extends ShiftBidsData {
  fetchAccess: (options?: FetchOptions) => Promise<ShiftBidModuleAccess | null>;
  fetchMyRounds: (options?: FetchOptions) => Promise<void>;
  fetchTurn: (roundId: string, options?: FetchOptions) => Promise<BidTurnView | null>;
  /**
   * Online: records a pick on the member's turn and reads the turn again. A retry of the same choice after no answer sends the same
   * request id (Core returns the first pick); any other choice, or the same one after the server answered, gets a new one.
   */
  pick: (roundId: string, choice: BidChoice) => Promise<ShiftBidActionOutcome<BidPickResult>>;
  /** Online: ends the member's turn with picks left and reads the turn again. */
  finishTurn: (roundId: string) => Promise<ShiftBidActionOutcome<BidderView>>;
  clearActionError: () => void;
}

const initialData = (): ShiftBidsData => ({
  ...emptySliceMeta<ShiftBidsSlice>(),
  availability: 'unknown',
  access: null,
  rounds: null,
  turnsByRound: {},
  missingRoundIds: {},
  actionError: null,
});

const withoutKey = <T>(record: Record<string, T>, key: string) => {
  if (!(key in record)) return record;
  const next = { ...record };

  delete next[key];

  return next;
};

/** The choice a request id was made for: the same choice retried after no answer keeps it. */
const choiceKey = (choice: BidChoice): string => (choice.kind === 'days' ? `days:${choice.startDate}:${choice.endDate}` : `option:${choice.optionId}`);

/** The pick body: a date range for vacation rounds, an option otherwise; never the manager's on-behalf field. */
const pickBody = (roundId: string, choice: BidChoice, requestId: string): BidPickApiInput =>
  choice.kind === 'days' ? { RoundId: roundId, StartDate: choice.startDate, EndDate: choice.endDate, RequestId: requestId } : { RoundId: roundId, OptionId: choice.optionId, RequestId: requestId };

let runner: SliceRunner<ShiftBidsSlice, ShiftBidsState>;

/** The request id of the last pick per round that got no answer, with the choice it was for. */
const unanswered = new Map<string, { key: string; requestId: string }>();

export const useShiftBidsStore = create<ShiftBidsState>()((set, get) => {
  runner = createSliceRunner<ShiftBidsSlice, ShiftBidsState>('shift-bids', set);
  const ctx = () => getDataApiContext();

  /** The department has no bids (any more): nothing it held is shown again (a refused write keeps saying why). */
  const markUnavailable = (error: DataError | null | undefined, actionError: DataError | null = null): boolean => {
    if (!isShiftBidsUnavailable(error)) return false;
    set({ ...initialData(), availability: 'unavailable', actionError });

    return true;
  };

  /** A refused write: why, and what it says about the module (402 read only). */
  const refused = (error: DataError): void => {
    if (markUnavailable(error, error)) return;
    set((state) => ({
      actionError: error,
      access: isShiftBidsReadOnlyError(error) && state.access ? { ...state.access, Writable: false, ReadOnly: true } : state.access,
    }));
  };

  /**
   * An online turn command. Answered: the turn (awaited, so the screen shows it) and my rounds are read again. Refused: a 409 (not the
   * member's turn, the round paused or closed, the days or option full) or 404 (the round gone) reads the turn again too.
   */
  const turnCommand = async <T>(roundId: string, send: () => Promise<ShiftBidsApiResult<T>>, onAnswer: () => void): Promise<ShiftBidActionOutcome<T>> => {
    set({ actionError: null });
    // A write that settles after a reset (sign-out, another department) touches nothing the next session holds.
    const generation = runner.generation();

    try {
      const value = unwrapItem(await send());

      if (generation !== runner.generation()) return { ok: false, code: 'unknown', fullDays: [] };
      onAnswer();
      void get().fetchMyRounds({ bypassCache: true });
      await get().fetchTurn(roundId, { bypassCache: true });

      return { ok: true, value };
    } catch (cause) {
      if (generation !== runner.generation()) return { ok: false, code: 'unknown', fullDays: [] };
      const error = toDataError(cause);

      // No answer: the server may have recorded it, so a retry of the same choice keeps its request id.
      if (!isConnectivityError(error)) onAnswer();
      refused(error);

      if (error.status === 409 || (error.status === 404 && !isShiftBidsUnavailable(error))) void get().fetchTurn(roundId, { bypassCache: true });

      const code = shiftBidErrorCode(error);

      return { ok: false, code, fullDays: code === 'SlotsFull' ? fullDaysOf(cause) : [] };
    }
  };

  return {
    ...initialData(),

    fetchAccess: async (options) => {
      const result = await runner.run(
        'access',
        async () => unwrapItem(await getShiftBidAccess(ctx())),
        (access) => ({ access, availability: access?.Offered === true ? ('available' as const) : ('unavailable' as const) }),
        { trailing: options?.bypassCache === true }
      );

      // GetAccess never answers 404 while Core has the module: a 404 is a server without bids. A read from before a reset says nothing
      // about this session's module.
      if (!result.ok && !result.stale && result.error?.status === 404) markUnavailable({ ...result.error, problemType: undefined });

      return result.ok ? result.value : get().access;
    },

    fetchMyRounds: async (options) => {
      const result = await runner.run(
        'rounds',
        async () => unwrapList(await getMyBidRounds(ctx())),
        (rounds) => ({ rounds }),
        { trailing: options?.bypassCache === true }
      );

      if (!result.ok && !result.stale) markUnavailable(result.error);
    },

    fetchTurn: async (roundId, options) => {
      const cached = get().turnsByRound[roundId];

      if (cached && !options?.bypassCache) return cached;

      const result = await runner.run(
        'turn',
        async () => unwrapItem(await getBidTurn(ctx(), { roundId })),
        (turn, state) =>
          turn
            ? { turnsByRound: { ...state.turnsByRound, [roundId]: turn }, missingRoundIds: withoutKey(state.missingRoundIds, roundId) }
            : { turnsByRound: withoutKey(state.turnsByRound, roundId), missingRoundIds: { ...state.missingRoundIds, [roundId]: true as const } },
        { flightKey: `turn:${roundId}`, raceKey: `turn:${roundId}`, trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      if (!result.stale) {
        if (markUnavailable(result.error)) return null;

        // Not the member's round (or gone, or back to a draft): nothing is shown, and no earlier copy lingers.
        if (result.error?.status === 404) set((state) => ({ turnsByRound: withoutKey(state.turnsByRound, roundId), missingRoundIds: { ...state.missingRoundIds, [roundId]: true } }));
      }

      return get().turnsByRound[roundId] ?? null;
    },

    pick: (roundId, choice) => {
      const key = choiceKey(choice);
      const earlier = unanswered.get(roundId);
      const requestId = earlier && earlier.key === key ? earlier.requestId : generateDataId();

      unanswered.set(roundId, { key, requestId });

      return turnCommand(
        roundId,
        () => pickShiftBid(ctx(), pickBody(roundId, choice, requestId)),
        () => {
          if (unanswered.get(roundId)?.requestId === requestId) unanswered.delete(roundId);
        }
      );
    },

    finishTurn: (roundId) =>
      turnCommand(
        roundId,
        () => finishBidTurn(ctx(), { RoundId: roundId }),
        () => undefined
      ),

    clearActionError: () => set({ actionError: null }),
  };
});

// A sign-out, department switch or "Clear all local data" drops the rounds, turns and any unanswered pick's request id.
registerDataStoreReset<ShiftBidsState>('shift-bids', useShiftBidsStore, initialData, () => {
  runner.invalidate();
  unanswered.clear();
});
