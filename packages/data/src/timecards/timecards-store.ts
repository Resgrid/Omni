import {
  approveTimecard,
  excludeTimeEntry,
  generateTimecards,
  getMyTimecard,
  getPunches,
  getPunchStatus,
  getTimecard,
  getTimecardBoard,
  getTimePayAccess,
  getTimePayBalances,
  overrideFinding,
  punch,
  refreshTimecard,
  returnTimecard,
  saveTimeEntry,
  setCompElection,
  submitTimecard,
} from '@resgrid/api';
import {
  type TimecardCommandApiInput,
  type TimePayApiResult,
  TimePunchSource,
  type WorkforceAccrualLedgerView,
  type WorkforcePayModuleAccess,
  type WorkforcePunchStatus,
  type WorkforceTimecardBoardView,
  type WorkforceTimecardDetailView,
  type WorkforceTimeEntryInput,
  type WorkforceTimePunch,
} from '@resgrid/models';
import { create } from 'zustand';

import { unwrapItem, unwrapList } from '../core/envelope';
import { type DataError, toDataError } from '../core/errors';
import { registerDataStoreReset } from '../core/reset';
import { type DataLocationFix, dataStepUpRequirementOf, getDataApiContext, requestDataStepUp } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

// Workforce Pro SM7 time and pay (Workforce.Pro + Workforce.Timecards; shifts plan §14). Online only and kept in memory: a timecard is the
// member's pay record (hours, findings, history, and with the ADP grant its notes and money), so nothing is written to the device. Every
// write is a signed or server-clocked act — a line change, the member's signature, a supervisor's approval, a punch stamped with the
// server's clock — so none is queued: offline, the screen says so and the member tries again. The server decides every right (`Can*`,
// `GetAccess`) and withholds what the caller may not see; this store never infers one.

/** Whether time and pay can be used here: unknown until GetAccess answers; unavailable when it says not offered (or the server lacks it). */
export type TimecardsAvailability = 'unknown' | 'available' | 'unavailable';

/** A refusal's ProblemDetails type prefix (`time_pay_<Code>`). */
const PROBLEM_PREFIX = 'time_pay_';

/** The department's step-up refusal (Core round 10 A5): the Signatures rule can ask an approver to verify it is them first. */
const STEP_UP_REQUIRED = 'step_up_required';

/**
 * The service's code from a refusal (`Conflict`, `TimecardNotOpen` …), `StepUpRequired` when a step-up the member did not finish held
 * it back, `network` when no answer came, `unknown` otherwise.
 */
export const timePayErrorCode = (error: DataError | null | undefined): string => {
  if (!error) return 'unknown';

  if (error.code === 'network' || error.code === 'timeout') return 'network';

  if (error.problemType?.startsWith(PROBLEM_PREFIX)) return error.problemType.slice(PROBLEM_PREFIX.length);

  if (error.problemType === STEP_UP_REQUIRED) return 'StepUpRequired';

  return 'unknown';
};

/** 404 PayUnavailable (Workforce.Pro or Workforce.Timecards off), or a server without the TimePay controller. A missing card is TimecardNotFound. */
export const isTimePayUnavailable = (error: DataError | null | undefined): boolean => error?.status === 404 && (error.problemType === undefined || error.problemType === `${PROBLEM_PREFIX}PayUnavailable`);

/** 402 WorkforceProRequired: the add-on lapsed, time and pay is read only. */
export const isTimePayReadOnlyError = (error: DataError | null | undefined): boolean => error?.status === 402;

/** The supervisor's board query: a pay calendar (null: the default) and a date inside the period (null: today). */
export interface TimecardBoardQuery {
  payCalendarId: string | null;
  date: string | null;
}

/** GetBoard's query: only the values given are sent (Core takes empty as the default calendar and today). */
interface TimecardBoardParams {
  payCalendarId?: string;
  date?: string;
}

/** A supervisor's punch correction: add a punch, replace one (at a new time) or void one, always with a reason. */
export interface PunchCorrection {
  userId: string;
  /** `TimePunchKind`. */
  kind: number;
  /** Department local "yyyy-MM-ddTHH:mm:ss"; not needed to void. */
  punchedOnLocal?: string | null;
  replacesPunchId?: string | null;
  void?: boolean;
  reason: string;
}

/** A member's punches over a department-local range (inclusive dates). */
export interface PunchRange {
  userId: string;
  from: string;
  to: string;
}

type TimecardsSlice = 'access' | 'mine' | 'card' | 'board' | 'clock' | 'balances' | 'ledger' | 'punches';

interface TimecardsData extends SliceMeta<TimecardsSlice> {
  availability: TimecardsAvailability;
  access: WorkforcePayModuleAccess | null;
  /** The date My timecard last asked for (null: the current period). */
  myDate: string | null;
  /** My card for `myDate` (null until read, or when the read refused: see `errors.mine`). */
  myCardId: string | null;
  /** Cards read (mine and members'), memory only. */
  cardsById: Record<string, WorkforceTimecardDetailView>;
  /** Cards GetTimecard answered 404 TimecardNotFound for (not in the caller's scope, or gone). */
  missingCardIds: Record<string, true>;
  board: WorkforceTimecardBoardView | null;
  boardQuery: TimecardBoardQuery;
  clock: WorkforcePunchStatus | null;
  /** The member's own balances (every bank). */
  balances: WorkforceAccrualLedgerView | null;
  /** One bank's ledger of the member's own, by bank id. */
  ledgersByBank: Record<string, WorkforceAccrualLedgerView>;
  /** A member's punches (supervisor corrections), keyed by `punchRangeKey`. */
  punchesByRange: Record<string, WorkforceTimePunch[]>;
  /** The last refused write (cleared when the next one starts). */
  actionError: DataError | null;
}

export interface TimecardsState extends TimecardsData {
  fetchAccess: (options?: FetchOptions) => Promise<WorkforcePayModuleAccess | null>;
  /** My card for the period containing `date` (department local yyyy-MM-dd; null: today), built on first open. */
  fetchMyTimecard: (date?: string | null, options?: FetchOptions) => Promise<WorkforceTimecardDetailView | null>;
  fetchTimecard: (id: string, options?: FetchOptions) => Promise<WorkforceTimecardDetailView | null>;
  fetchBoard: (query?: Partial<TimecardBoardQuery>, options?: FetchOptions) => Promise<void>;
  fetchClock: (options?: FetchOptions) => Promise<void>;
  fetchBalances: (options?: FetchOptions) => Promise<void>;
  fetchLedger: (bankId: string, options?: FetchOptions) => Promise<WorkforceAccrualLedgerView | null>;
  fetchPunches: (range: PunchRange, options?: FetchOptions) => Promise<WorkforceTimePunch[] | null>;
  /** Online: adds or changes a manual line (`input.Id` empty adds). False with `actionError` when refused. */
  saveEntry: (cardId: string, input: WorkforceTimeEntryInput) => Promise<boolean>;
  /** Online: takes a line off the card (a reason required) or puts it back. */
  excludeEntry: (cardId: string, entryId: string, excluded: boolean, reason?: string | null) => Promise<boolean>;
  /** Online: the overtime hours taken as comp time (0 takes none). */
  setCompElection: (cardId: string, hours: number) => Promise<boolean>;
  /** Online: a supervisor overrides a finding with a reason. */
  overrideFinding: (cardId: string, findingKey: string, reason: string) => Promise<boolean>;
  /** Online: the member signs their card at the Revision read (a stale one reads the card again). */
  submit: (cardId: string) => Promise<boolean>;
  /**
   * Online: a supervisor approves at the Revision read. A department step-up (Signatures) is verified in the shell's sheet and the same
   * request sent again; 403 ApproverHasLines (the approver's own lines are on the card) reads the card again for its new flags.
   */
  approve: (cardId: string) => Promise<boolean>;
  /** Online: a supervisor returns a card with a reason (required). */
  returnCard: (cardId: string, reason: string) => Promise<boolean>;
  /** Online: rebuilds an open card from the roster, approved time off and punches. */
  refresh: (cardId: string) => Promise<boolean>;
  /**
   * Online: clocks the member in or out at the server's clock (Source Mobile), with the device position when there is one (the screen
   * always takes one while the department checks punch locations). 400 LocationRequired and 403 OutsideGeofence come back as refusals.
   */
  punch: (kind: number, location?: DataLocationFix | null) => Promise<boolean>;
  /** Online: a supervisor's correction of a member's punch; reads the member's punches and card again. */
  correctPunch: (correction: PunchCorrection, cardId?: string | null) => Promise<boolean>;
  /** Online: builds the cards of the board's period (approvers); reads the board again. */
  generateBoard: () => Promise<boolean>;
  clearActionError: () => void;
}

const initialData = (): TimecardsData => ({
  ...emptySliceMeta<TimecardsSlice>(),
  availability: 'unknown',
  access: null,
  myDate: null,
  myCardId: null,
  cardsById: {},
  missingCardIds: {},
  board: null,
  boardQuery: { payCalendarId: null, date: null },
  clock: null,
  balances: null,
  ledgersByBank: {},
  punchesByRange: {},
  actionError: null,
});

/** The key of a member's punches over a range. */
export const punchRangeKey = (range: PunchRange): string => `${range.userId}|${range.from}|${range.to}`;

const withoutKey = <T>(record: Record<string, T>, key: string) => {
  if (!(key in record)) return record;
  const next = { ...record };

  delete next[key];

  return next;
};

const trimmed = (value: string | null | undefined): string | null => {
  const text = value?.trim() ?? '';

  return text === '' ? null : text;
};

/** Rounded to the server's precision (Core rounds positions to 7 places, accuracy to 2). */
const round = (value: number, places: number): number => Math.round(value * 10 ** places) / 10 ** places;

let runner: SliceRunner<TimecardsSlice, TimecardsState>;

/**
 * Successful writes per card. A read of a card that was out when a write stored the server's newer copy holds the card as it was, so its
 * answer is dropped.
 */
const cardWrites = new Map<string, number>();

export const useTimecardsStore = create<TimecardsState>()((set, get) => {
  runner = createSliceRunner<TimecardsSlice, TimecardsState>('timecards', set);
  const ctx = () => getDataApiContext();

  /** The department has no time and pay (any more): nothing it held is shown again (a refused write keeps saying why). */
  const markUnavailable = (error: DataError | null | undefined, actionError: DataError | null = null): boolean => {
    if (!isTimePayUnavailable(error)) return false;
    set({ ...initialData(), availability: 'unavailable', actionError });

    return true;
  };

  /** A refused write: why, and what it says about the module (402 read only). */
  const refused = (error: DataError): void => {
    if (markUnavailable(error, error)) return;
    set((state) => ({
      actionError: error,
      access: isTimePayReadOnlyError(error) && state.access ? { ...state.access, Writable: false, ReadOnly: true } : state.access,
    }));
  };

  const keepCard = (detail: WorkforceTimecardDetailView | null): WorkforceTimecardDetailView | null => {
    const id = detail?.Timecard?.Id;

    if (!detail || !id) return detail;
    set((state) => ({ cardsById: { ...state.cardsById, [id]: detail }, missingCardIds: withoutKey(state.missingCardIds, id) }));

    return detail;
  };

  /** A write's answer: the server's copy of the card, newer than any read still out; the board row follows it when the board is open. */
  const keepWritten = (detail: WorkforceTimecardDetailView | null): void => {
    const id = detail?.Timecard?.Id;

    if (!detail || !id) return;
    cardWrites.set(id, (cardWrites.get(id) ?? 0) + 1);
    keepCard(detail);

    if (get().board?.Rows.some((row) => row.TimecardId === id)) void get().fetchBoard(undefined, { bypassCache: true });
  };

  /**
   * An online card command answered with the card; a stale Revision reads it again, a lapse turns the module read only. When the
   * department's step-up rule holds the command back (403 `step_up_required`, e.g. Signatures on ApproveTimecard), the shell's step-up
   * sheet asks the member to verify and the same request (the same body) is sent once more; closing the sheet leaves it refused.
   */
  const cardCommand = async (cardId: string, send: () => Promise<TimePayApiResult<WorkforceTimecardDetailView>>): Promise<boolean> => {
    set({ actionError: null });
    // A write that settles after a reset (sign-out, another department) touches nothing the next session holds.
    const generation = runner.generation();

    const sendOnceVerified = async (): Promise<WorkforceTimecardDetailView | null> => {
      try {
        return unwrapItem(await send());
      } catch (cause) {
        const requirement = dataStepUpRequirementOf(cause);

        if (!requirement || generation !== runner.generation() || !(await requestDataStepUp(requirement))) throw cause;

        // Signed out or switched department while the sheet was open: the command is never sent under the next session.
        if (generation !== runner.generation()) throw cause;

        return unwrapItem(await send());
      }
    };

    try {
      const detail = await sendOnceVerified();

      if (generation !== runner.generation()) return false;
      keepWritten(detail);

      return true;
    } catch (cause) {
      if (generation !== runner.generation()) return false;
      const error = toDataError(cause);

      refused(error);

      // Conflict / TimecardChanged: the card was changed or rebuilt since it was read; TimecardNotOpen and friends: it moved on;
      // ApproverHasLines: the approver's own lines are on it, so its flags changed. Every one reads the card again.
      if (error.status === 409 || timePayErrorCode(error) === 'ApproverHasLines') void get().fetchTimecard(cardId, { bypassCache: true });

      return false;
    }
  };

  /** The card's Revision as last read (Core requires it for sign-off; 0 when the card is not held, which Core refuses as stale). */
  const revisionOf = (cardId: string): number => get().cardsById[cardId]?.Timecard.Revision ?? 0;

  /** A sign-off command's body, built once: a retry after the step-up sends exactly what the member confirmed. */
  const signOff = (cardId: string, reason?: string): TimecardCommandApiInput => {
    const body: TimecardCommandApiInput = { TimecardId: cardId, Revision: revisionOf(cardId) };

    if (reason !== undefined) body.Reason = reason.trim();

    return body;
  };

  return {
    ...initialData(),

    fetchAccess: async (options) => {
      const result = await runner.run(
        'access',
        async () => unwrapItem(await getTimePayAccess(ctx())),
        (access) => ({ access, availability: access?.Offered === true && access.TimecardsEnabled === true ? ('available' as const) : ('unavailable' as const) }),
        { trailing: options?.bypassCache === true }
      );

      // GetAccess never answers 404 while Core has the module: a 404 is a server without time and pay. A read from before a reset says
      // nothing about this session's module.
      if (!result.ok && !result.stale && result.error?.status === 404) markUnavailable({ ...result.error, problemType: undefined });

      return result.ok ? result.value : get().access;
    },

    fetchMyTimecard: async (date, options) => {
      const wanted = date ?? null;
      const known = get().myCardId;

      if (!options?.bypassCache && known && get().myDate === wanted && get().cardsById[known]) return get().cardsById[known] ?? null;

      const result = await runner.run(
        'mine',
        async () => unwrapItem(await getMyTimecard(ctx(), wanted ? { date: wanted } : {})),
        (detail, state) => {
          const id = detail?.Timecard?.Id ?? null;

          return {
            myDate: wanted,
            myCardId: id,
            cardsById: detail && id ? { ...state.cardsById, [id]: detail } : state.cardsById,
            availability: 'available' as const,
          };
        },
        { flightKey: `mine:${wanted ?? ''}`, raceKey: 'mine', trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      if (!result.stale) {
        if (markUnavailable(result.error)) return null;
        // PayNotConfigured, SeatRequired (no card without a seat) or offline: no card shown for this period.
        set({ myDate: wanted, myCardId: null });
      }

      return null;
    },

    fetchTimecard: async (id, options) => {
      const cached = get().cardsById[id];

      if (cached && !options?.bypassCache) return cached;

      const result = await runner.run(
        'card',
        // The writes are counted before the request leaves (read after the await, a write that landed while it waited would be
        // counted too, and the stale copy would win): a write that landed while it waited is newer than the copy it reads.
        async () => {
          const writes = cardWrites.get(id) ?? 0;

          return { detail: unwrapItem(await getTimecard(ctx(), { id })), writes };
        },
        () => ({}),
        { flightKey: `card:${id}`, raceKey: `card:${id}`, trailing: options?.bypassCache === true }
      );

      if (result.ok) return (cardWrites.get(id) ?? 0) === result.value.writes ? keepCard(result.value.detail) : (get().cardsById[id] ?? null);

      if (!result.stale) {
        if (markUnavailable(result.error)) return null;

        // Not the caller's to see (or gone): nothing is shown, and no earlier copy lingers.
        if (result.error?.status === 404) set((state) => ({ cardsById: withoutKey(state.cardsById, id), missingCardIds: { ...state.missingCardIds, [id]: true } }));
      }

      return cached ?? null;
    },

    fetchBoard: async (query, options) => {
      const current = get().boardQuery;
      const wanted: TimecardBoardQuery = { payCalendarId: query?.payCalendarId === undefined ? current.payCalendarId : query.payCalendarId, date: query?.date === undefined ? current.date : query.date };
      const params: TimecardBoardParams = {};

      if (wanted.payCalendarId) params.payCalendarId = wanted.payCalendarId;

      if (wanted.date) params.date = wanted.date;

      const result = await runner.run(
        'board',
        async () => unwrapItem(await getTimecardBoard(ctx(), params)),
        (board) => ({ board, boardQuery: wanted }),
        { flightKey: `board:${wanted.payCalendarId ?? ''}|${wanted.date ?? ''}`, raceKey: 'board', trailing: options?.bypassCache === true }
      );

      if (!result.ok && !result.stale) markUnavailable(result.error);
    },

    fetchClock: async (options) => {
      const result = await runner.run(
        'clock',
        async () => unwrapItem(await getPunchStatus(ctx())),
        (clock) => ({ clock }),
        { trailing: options?.bypassCache === true }
      );

      if (!result.ok && !result.stale) markUnavailable(result.error);
    },

    fetchBalances: async (options) => {
      const result = await runner.run(
        'balances',
        async () => unwrapItem(await getTimePayBalances(ctx())),
        (balances) => ({ balances }),
        { trailing: options?.bypassCache === true }
      );

      if (!result.ok && !result.stale) markUnavailable(result.error);
    },

    fetchLedger: async (bankId, options) => {
      const cached = get().ledgersByBank[bankId];

      if (cached && !options?.bypassCache) return cached;

      const result = await runner.run(
        'ledger',
        async () => unwrapItem(await getTimePayBalances(ctx(), { bankId })),
        (ledger, state) => (ledger ? { ledgersByBank: { ...state.ledgersByBank, [bankId]: ledger } } : { ledgersByBank: withoutKey(state.ledgersByBank, bankId) }),
        { flightKey: `ledger:${bankId}`, raceKey: `ledger:${bankId}`, trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      if (!result.stale) markUnavailable(result.error);

      return cached ?? null;
    },

    fetchPunches: async (range, options) => {
      const key = punchRangeKey(range);
      const cached = get().punchesByRange[key];

      if (cached && !options?.bypassCache) return cached;

      const result = await runner.run(
        'punches',
        async () => unwrapList(await getPunches(ctx(), { from: range.from, to: range.to, userId: range.userId })),
        (punches, state) => ({ punchesByRange: { ...state.punchesByRange, [key]: punches } }),
        { flightKey: `punches:${key}`, raceKey: `punches:${key}`, trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      if (!result.stale) markUnavailable(result.error);

      return cached ?? null;
    },

    saveEntry: (cardId, input) => cardCommand(cardId, () => saveTimeEntry(ctx(), { TimecardId: cardId, Entry: { ...input, Note: trimmed(input.Note) } })),
    excludeEntry: (cardId, entryId, excluded, reason) => cardCommand(cardId, () => excludeTimeEntry(ctx(), { TimecardId: cardId, EntryId: entryId, Excluded: excluded, Reason: trimmed(reason) })),
    setCompElection: (cardId, hours) => cardCommand(cardId, () => setCompElection(ctx(), { TimecardId: cardId, Hours: hours })),
    overrideFinding: (cardId, findingKey, reason) => cardCommand(cardId, () => overrideFinding(ctx(), { TimecardId: cardId, FindingKey: findingKey, Reason: reason.trim() })),
    submit: (cardId) => {
      const body = signOff(cardId);

      return cardCommand(cardId, () => submitTimecard(ctx(), body));
    },
    approve: (cardId) => {
      const body = signOff(cardId);

      return cardCommand(cardId, () => approveTimecard(ctx(), body));
    },
    returnCard: (cardId, reason) => {
      const body = signOff(cardId, reason);

      return cardCommand(cardId, () => returnTimecard(ctx(), body));
    },
    refresh: (cardId) => cardCommand(cardId, () => refreshTimecard(ctx(), { id: cardId })),

    punch: async (kind, location) => {
      set({ actionError: null });
      const generation = runner.generation();

      try {
        const clock = unwrapItem(
          await punch(ctx(), {
            Kind: kind,
            Source: TimePunchSource.Mobile,
            Latitude: location ? round(location.latitude, 7) : null,
            Longitude: location ? round(location.longitude, 7) : null,
            AccuracyMeters: location?.accuracy !== null && location?.accuracy !== undefined && location.accuracy >= 0 ? round(location.accuracy, 2) : null,
          })
        );

        if (generation !== runner.generation()) return false;

        if (clock) set({ clock });
        // Clock-mode cards gain or close a time line with the punch: my card is read again when it is held.
        const mine = get().myCardId;

        if (mine) void get().fetchMyTimecard(get().myDate, { bypassCache: true });

        return true;
      } catch (cause) {
        if (generation !== runner.generation()) return false;
        const error = toDataError(cause);

        refused(error);

        // AlreadyClockedIn / NotClockedIn: the clock moved on elsewhere (the web, another device).
        if (error.status === 409) void get().fetchClock({ bypassCache: true });

        return false;
      }
    },

    correctPunch: async (correction, cardId) => {
      set({ actionError: null });
      const generation = runner.generation();

      try {
        await punch(ctx(), {
          UserId: correction.userId,
          Kind: correction.kind,
          PunchedOnLocal: correction.void ? null : (correction.punchedOnLocal ?? null),
          ReplacesPunchId: correction.replacesPunchId ?? null,
          Void: correction.void === true,
          Reason: correction.reason.trim(),
        });

        if (generation !== runner.generation()) return false;
      } catch (cause) {
        if (generation !== runner.generation()) return false;
        refused(toDataError(cause));

        return false;
      }

      // The member's punches (every range held) and card change with the correction.
      const reads: Promise<unknown>[] = [];

      for (const key of Object.keys(get().punchesByRange)) {
        const [userId, from, to] = key.split('|');

        if (userId === correction.userId && from && to) reads.push(get().fetchPunches({ userId, from, to }, { bypassCache: true }));
      }

      if (cardId) reads.push(get().fetchTimecard(cardId, { bypassCache: true }));
      await Promise.all(reads);

      return true;
    },

    generateBoard: async () => {
      const board = get().board;

      if (!board) return false;
      set({ actionError: null });
      const generation = runner.generation();

      try {
        await generateTimecards(ctx(), { PayCalendarId: board.Calendar?.Id ?? get().boardQuery.payCalendarId, PeriodDate: board.PeriodStart.slice(0, 10) });

        if (generation !== runner.generation()) return false;
        await get().fetchBoard(undefined, { bypassCache: true });

        return true;
      } catch (cause) {
        if (generation !== runner.generation()) return false;
        refused(toDataError(cause));

        return false;
      }
    },

    clearActionError: () => set({ actionError: null }),
  };
});

// A card's notes, reasons and money are protected: a sign-out, department switch or "Clear all local data" drops them with the rest.
registerDataStoreReset<TimecardsState>('timecards', useTimecardsStore, initialData, () => {
  runner.invalidate();
  cardWrites.clear();
});
