import { closeRecall, getMyRecalls, getRecall, getRecalls, respondToRecall, startDeploymentPoll, startRecall } from '@resgrid/api';
import {
  type MyRecallResultData,
  RECALL_ERRORS,
  type RecallActionResultData,
  type RecallApiResult,
  type RecallConsoleResultData,
  type RecallErrorCode,
  type RecallRespondResultData,
  type RecallResultData,
  type StartRecallInput,
} from '@resgrid/models';
import { create } from 'zustand';

import { unwrapItem, unwrapList } from '../core/envelope';
import { type DataError, toDataError } from '../core/errors';
import { registerDataStoreReset } from '../core/reset';
import { getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

// Shifts SM5 emergency recall with headcount (Shifts.Recall, free tier). Online only and kept in memory: a recall is life safety, so an
// answer is sent while the member looks at it (never queued to arrive late), and the console is a live headcount read again every few
// seconds while it is open. The server decides every right: every member answers their own recalls; Start Recall (151) or a department
// admin starts, closes and reads consoles (403 otherwise).

/** Unknown until GetMyRecalls answers; unavailable once it answers 404 (the flag or the Shifts module is off, or not an active member). */
export type RecallsAvailability = 'unknown' | 'available' | 'unavailable';

/** Why a recall call did not go through: one of Core's codes, or why no answer came. */
export type RecallFailureCode = RecallErrorCode | 'network' | 'unavailable' | 'unknown';

export interface RecallActionOutcome {
  success: boolean;
  /** Null on success. */
  error: RecallFailureCode | null;
  recallId: number | null;
  recipients: number;
  /** Sent while the request ran; the rest go out within a minute. */
  sent: number;
}

export interface RecallAnswerOutcome {
  recorded: boolean;
  /** Null when recorded. */
  error: RecallFailureCode | null;
  recallId: number | null;
  /** `RecallKind` (0 when unknown). */
  kind: number;
  reportTo: string | null;
}

/** An answer target: the token a "RC:{token}" push carried, or the recall id (My recalls). */
export type RecallAnswerTarget = { token: string; recallId?: undefined } | { recallId: number; token?: undefined };

/** How far back the recall list reads (Core allows 1–90 days; 30 is its default). */
export const RECALL_LIST_DAYS = 30;

/** A Core error code as a known failure (an unknown code reads as `unknown`). */
export const recallFailureCode = (code: string | null | undefined): RecallFailureCode => RECALL_ERRORS.find((known) => known === code) ?? 'unknown';

/** The failure a thrown call stands for: no answer is `network`, 404 that recall is off for this member, 403 not allowed, 400 a bad request. */
const thrownFailure = (error: DataError): RecallFailureCode => {
  if (error.code === 'network' || error.code === 'timeout') return 'network';

  if (error.status === 404) return 'unavailable';

  if (error.status === 403) return 'not_allowed';

  return error.status === 400 ? 'invalid_request' : 'unknown';
};

/** The bare answer token: the "RC:" push prefix removed, trimmed (Core matches it lower-cased). */
export const recallToken = (value: string | null | undefined): string => {
  const text = value?.trim() ?? '';

  return (/^rc:/i.test(text) ? text.slice(3) : text).trim();
};

const toActionOutcome = (result: RecallApiResult<RecallActionResultData | null> | null | undefined, knownId: number | null): RecallActionOutcome => {
  const data = result?.Data ?? null;

  if (!data) return { success: false, error: 'unknown', recallId: knownId, recipients: 0, sent: 0 };
  const success = data.Success === true;

  return { success, error: success ? null : recallFailureCode(data.ErrorCode), recallId: data.RecallId ?? knownId, recipients: data.Recipients ?? 0, sent: data.Sent ?? 0 };
};

const toAnswerOutcome = (data: RecallRespondResultData | null | undefined): RecallAnswerOutcome => {
  const recorded = data?.Recorded === true;

  return { recorded, error: recorded ? null : recallFailureCode(data?.ErrorCode), recallId: data?.RecallId ?? null, kind: data?.Kind ?? 0, reportTo: data?.ReportTo?.trim() || null };
};

type RecallsSlice = 'mine' | 'recalls' | 'console';

interface RecallsData extends SliceMeta<RecallsSlice> {
  availability: RecallsAvailability;
  /** The member's own open recalls with their answer; null until read. */
  myRecalls: MyRecallResultData[] | null;
  /** Open recalls and those of the last 30 days (Start Recall holders); null until read. */
  recalls: RecallResultData[] | null;
  /** Recall consoles by recall id. */
  consolesById: Record<string, RecallConsoleResultData>;
  /** Recalls GetRecall answered 404 for. */
  missingIds: Record<string, true>;
}

export interface RecallsState extends RecallsData {
  fetchMyRecalls: (options?: FetchOptions) => Promise<MyRecallResultData[] | null>;
  /** The recall list (Start Recall holders; a 403 leaves it unread with a `forbidden` error). */
  fetchRecalls: (options?: FetchOptions) => Promise<RecallResultData[] | null>;
  /** A console; `silent` reads without the loading flag (the console's own refresh while it is open). */
  fetchConsole: (recallId: number, options?: FetchOptions & { silent?: boolean }) => Promise<RecallConsoleResultData | null>;
  /** Online: starts an emergency recall, then reads the list and My recalls again. */
  startRecall: (input: StartRecallInput) => Promise<RecallActionOutcome>;
  /** Online: starts a deployment availability poll (`DeploymentId` required). */
  startDeploymentPoll: (input: StartRecallInput) => Promise<RecallActionOutcome>;
  /** Online: closes a recall (pending answers become no answer), optionally standing down those coming. */
  closeRecall: (recallId: number, standDown: boolean) => Promise<RecallActionOutcome>;
  /** Online: Coming (with an ETA in minutes, 0–720) or Can't come; changeable while the recall is open. Reads My recalls again. */
  respond: (target: RecallAnswerTarget, coming: boolean, etaMinutes?: number | null) => Promise<RecallAnswerOutcome>;
}

const initialData = (): RecallsData => ({
  ...emptySliceMeta<RecallsSlice>(),
  availability: 'unknown',
  myRecalls: null,
  recalls: null,
  consolesById: {},
  missingIds: {},
});

const withoutKey = <T>(record: Record<string, T>, key: string) => {
  if (!(key in record)) return record;
  const next = { ...record };

  delete next[key];

  return next;
};

let runner: SliceRunner<RecallsSlice, RecallsState>;

export const useRecallsStore = create<RecallsState>()((set, get) => {
  runner = createSliceRunner<RecallsSlice, RecallsState>('recalls', set);
  const ctx = () => getDataApiContext();

  /** Recall is off for this member (GetMyRecalls or a write answered 404): nothing it held is shown again. */
  const markUnavailable = (): void => set({ ...initialData(), availability: 'unavailable' });

  /** Reads again what a start or close changed (each only when it was read before, the console when given). */
  const refreshAfter = async (recallId: number | null): Promise<void> => {
    const state = get();
    const tasks: Promise<unknown>[] = [state.fetchMyRecalls({ bypassCache: true })];

    if (state.recalls !== null) tasks.push(state.fetchRecalls({ bypassCache: true }));

    if (recallId !== null && state.consolesById[String(recallId)]) tasks.push(state.fetchConsole(recallId, { bypassCache: true }));
    await Promise.all(tasks);
  };

  const write = async (send: () => Promise<RecallApiResult<RecallActionResultData | null>>, knownId: number | null): Promise<RecallActionOutcome> => {
    const generation = runner.generation();
    let outcome: RecallActionOutcome;

    try {
      outcome = toActionOutcome(await send(), knownId);
    } catch (error) {
      if (generation !== runner.generation()) return { success: false, error: 'unknown', recallId: knownId, recipients: 0, sent: 0 };
      const failure = thrownFailure(toDataError(error));

      // CloseRecall answers 404 for a recall it does not find too: My recalls says whether recall itself went off.
      if (failure === 'unavailable') void get().fetchMyRecalls({ bypassCache: true });

      return { success: false, error: failure === 'unavailable' && knownId !== null ? 'not_found' : failure, recallId: knownId, recipients: 0, sent: 0 };
    }

    if (generation === runner.generation()) await refreshAfter(outcome.recallId);

    return outcome;
  };

  return {
    ...initialData(),

    fetchMyRecalls: async (options) => {
      const result = await runner.run(
        'mine',
        async () => unwrapList(await getMyRecalls(ctx())),
        (myRecalls) => ({ myRecalls, availability: 'available' as const }),
        { trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      if (!result.stale && result.error?.status === 404) markUnavailable();

      return get().myRecalls;
    },

    fetchRecalls: async (options) => {
      const result = await runner.run(
        'recalls',
        async () => unwrapList(await getRecalls(ctx(), { days: RECALL_LIST_DAYS })),
        (recalls) => ({ recalls }),
        { trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      if (!result.stale && result.error?.status === 404) markUnavailable();

      return null;
    },

    fetchConsole: async (recallId, options) => {
      const key = String(recallId);
      const cached = get().consolesById[key];

      if (cached && !options?.bypassCache && !options?.silent) return cached;

      const result = await runner.run(
        'console',
        async () => unwrapItem(await getRecall(ctx(), { recallId })),
        (headcount, state) =>
          headcount
            ? { consolesById: { ...state.consolesById, [key]: headcount }, missingIds: withoutKey(state.missingIds, key) }
            : { consolesById: withoutKey(state.consolesById, key), missingIds: { ...state.missingIds, [key]: true as const } },
        { flightKey: `console:${key}`, raceKey: `console:${key}`, trailing: options?.bypassCache === true, silent: options?.silent === true }
      );

      if (result.ok) return result.value;

      // 404: no such recall (or recall went off; My recalls says which).
      if (!result.stale && result.error?.status === 404) {
        set((state) => ({ consolesById: withoutKey(state.consolesById, key), missingIds: { ...state.missingIds, [key]: true } }));
        void get().fetchMyRecalls({ bypassCache: true });
      }

      return null;
    },

    startRecall: (input) => write(() => startRecall(ctx(), input), null),
    startDeploymentPoll: (input) => write(() => startDeploymentPoll(ctx(), input), null),
    closeRecall: (recallId, standDown) => write(() => closeRecall(ctx(), { RecallId: recallId, StandDown: standDown }), recallId),

    respond: async (target, coming, etaMinutes) => {
      const generation = runner.generation();
      const eta = coming && etaMinutes !== null && etaMinutes !== undefined ? etaMinutes : null;
      const body = target.token !== undefined ? { Token: recallToken(target.token), Coming: coming, EtaMinutes: eta } : { RecallId: target.recallId, Coming: coming, EtaMinutes: eta };
      let outcome: RecallAnswerOutcome;

      try {
        outcome = toAnswerOutcome((await respondToRecall(ctx(), body)).Data);
      } catch (error) {
        if (generation !== runner.generation()) return { recorded: false, error: 'unknown', recallId: null, kind: 0, reportTo: null };
        const failure = thrownFailure(toDataError(error));

        if (failure === 'unavailable') markUnavailable();

        return { recorded: false, error: failure, recallId: target.recallId ?? null, kind: 0, reportTo: null };
      }

      // Recorded or refused (closed meanwhile), My recalls changed: read it again.
      if (generation === runner.generation()) await get().fetchMyRecalls({ bypassCache: true });

      return outcome;
    },
  };
});

// A recall's message, report-to and the members' answers: a sign-out, department switch or "Clear all local data" drops them.
registerDataStoreReset<RecallsState>('recalls', useRecallsStore, initialData, () => runner.invalidate());
