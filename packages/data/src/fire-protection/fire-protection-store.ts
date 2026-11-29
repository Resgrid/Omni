import {
  acceptFireWatch,
  closeFireWatch,
  getFireImpairment,
  getFireImpairments,
  getFireProtectionBoard,
  getFireWatch,
  getMyFireWatches,
  handOverFireWatch,
  problemTitleOf,
  recordFireWatchRound,
  toApiError,
} from '@resgrid/api';
import type { FireImpairmentSummary, FireImpairmentView, FireProtectionBoard, FireProtectionResult, FireWatchRound, FireWatchRoundInput, FireWatchSummary, FireWatchView } from '@resgrid/models';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { assertV4Success, unwrapItem, unwrapList } from '../core/envelope';
import { type DataError, toDataError } from '../core/errors';
import { defineDataHandler, submitWrite, type WriteResult } from '../core/outbox';
import { dataPersistOptions, registerPersistedStore } from '../core/persist';
import { registerQueuedMarkerSource, withoutMarkers } from '../core/queued-markers';
import { registerDataStoreReset } from '../core/reset';
import { dataNow, getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';
import { emptyRoundDraft, type FireWatchRoundDraft, roundInputForSend, watchAfterRound } from './round-payload';

export const FIRE_WATCH_ROUND_EVENT = 'fireWatch.round.record';

/** Rounds of one watch replay in the order they were recorded (never coalesced: each round is its own proof of presence). */
export const fireWatchRoundOrderKey = (watchId: string): string => `fire-watch:${watchId}`;

/** Watch details kept on the device besides the member's own watches and the board's (most recently read first). */
export const FIRE_WATCH_VIEWS_MAX = 20;

/** Impairment details kept on the device (most recently read first). */
export const FIRE_IMPAIRMENT_VIEWS_MAX = 20;

/** Whether fire protection can be used in this department: unknown until the board answers once. */
export type FireProtectionAvailability = 'unknown' | 'available' | 'unavailable';

/**
 * The module is off for the department: Core answers 404 without the Readiness.FireWatch flag and 402 without the Readiness
 * Pro add-on. Only the board decides it (a watch id that is not found is a 404 too).
 */
export const isFireProtectionUnavailable = (error: DataError | null | undefined): boolean => error?.status === 404 || error?.status === 402;

type FireProtectionSlice = 'board' | 'mine' | 'watch' | 'impairments' | 'impairment';

/** A round on the device that the server has not acknowledged yet (shown on the watch as "recorded offline"). */
export interface QueuedFireWatchRound {
  /** = RequestId = outbox event id. */
  id: string;
  watchId: string;
  /** ISO UTC device time. */
  recordedOn: string;
  observation: number;
  state: 'queued' | 'rejected';
}

export interface FireProtectionActionFailure {
  error: DataError;
  /** Core's localized ProblemDetails title, shown as is (memory only, never persisted or logged). */
  message: string | null;
}

interface FireProtectionData extends SliceMeta<FireProtectionSlice> {
  availability: FireProtectionAvailability;
  board: FireProtectionBoard | null;
  myWatches: FireWatchSummary[];
  watchesById: Record<string, FireWatchView>;
  impairments: FireImpairmentSummary[];
  impairmentsById: Record<string, FireImpairmentView>;
  queuedRounds: Record<string, QueuedFireWatchRound>;
  /** The round being put together per watch (memory only). */
  roundDrafts: Record<string, FireWatchRoundDraft>;
  /** The watch whose Record round screen is open: the scanner adds checkpoint codes to its draft. */
  activeRoundWatchId: string | null;
  actionFailure: FireProtectionActionFailure | null;
}

export interface FireProtectionState extends FireProtectionData {
  fetchBoard: (options?: FetchOptions) => Promise<void>;
  fetchMyWatches: (options?: FetchOptions) => Promise<void>;
  fetchWatch: (id: string, options?: FetchOptions) => Promise<FireWatchView | null>;
  fetchImpairments: (options?: FetchOptions) => Promise<void>;
  fetchImpairment: (id: string, options?: FetchOptions) => Promise<FireImpairmentView | null>;
  /** Online: acknowledges an assignment or a handover offer. */
  acceptWatch: (watchId: string) => Promise<FireWatchView | null>;
  /** Online: offers the watch to another member (it moves when they accept). */
  handOver: (watchId: string, userId: string) => Promise<FireWatchView | null>;
  /** Online: closes the watch at the revision the member saw. */
  closeWatch: (watchId: string, revision: number) => Promise<FireWatchView | null>;
  /** Offline-capable: one outbox entry per round, keyed by its RequestId. */
  recordRound: (input: FireWatchRoundInput) => Promise<WriteResult>;
  setRoundDraft: (watchId: string, draft: FireWatchRoundDraft | null) => void;
  setActiveRoundWatch: (watchId: string | null) => void;
  clearActionFailure: () => void;
  /** Outbox handler: queued / refused / settled marker of a round. */
  setQueuedRound: (id: string, round: QueuedFireWatchRound | null) => void;
  /** Outbox handler: the watch's next round moved by a round recorded on this device (until the server's copy is read). */
  applyLocalRound: (watchId: string, performedOn: string) => void;
}

const initialData = (): FireProtectionData => ({
  ...emptySliceMeta<FireProtectionSlice>(),
  availability: 'unknown',
  board: null,
  myWatches: [],
  watchesById: {},
  impairments: [],
  impairmentsById: {},
  queuedRounds: {},
  roundDrafts: {},
  activeRoundWatchId: null,
  actionFailure: null,
});

/** A record keyed by id, cut to `max` entries: the ids in `keep` stay, then the most recently written others. */
export function retainById<T>(record: Record<string, T>, keep: ReadonlySet<string>, newestFirst: readonly string[], max: number): Record<string, T> {
  const ids = Object.keys(record);

  if (ids.length <= max) return record;
  const ordered = [...new Set([...newestFirst, ...ids])].filter((id) => id in record);
  const kept = ordered.filter((id) => keep.has(id));
  const others = ordered.filter((id) => !keep.has(id)).slice(0, Math.max(0, max - kept.length));

  return Object.fromEntries([...kept, ...others].map((id) => [id, record[id]]));
}

const watchIdsToKeep = (state: Pick<FireProtectionData, 'myWatches' | 'board'>): Set<string> =>
  new Set([...state.myWatches.map((summary) => summary.Watch.Id), ...(state.board?.Watches ?? []).map((summary) => summary.Watch.Id)]);

/** The board's and the member's summaries of a watch brought up to date with a newer view of it. */
const withWatch = (summaries: FireWatchSummary[], view: FireWatchView): FireWatchSummary[] =>
  summaries.map((summary) => (summary.Watch.Id === view.Watch.Id ? { ...summary, Watch: view.Watch, Overdue: view.Overdue, PendingForMe: view.HasPendingAssignment } : summary));

let runner: SliceRunner<FireProtectionSlice, FireProtectionState>;

export const useFireProtectionStore = create<FireProtectionState>()(
  persist(
    (set, get) => {
      runner = createSliceRunner<FireProtectionSlice, FireProtectionState>('fire-protection', set);
      const ctx = () => getDataApiContext();

      const keepWatch = (view: FireWatchView | null): FireWatchView | null => {
        if (!view?.Watch?.Id) return view;
        set((state) => ({
          watchesById: retainById({ ...state.watchesById, [view.Watch.Id]: view }, watchIdsToKeep(state), [view.Watch.Id], FIRE_WATCH_VIEWS_MAX),
          myWatches: withWatch(state.myWatches, view),
          board: state.board ? { ...state.board, Watches: withWatch(state.board.Watches, view) } : state.board,
        }));

        return view;
      };

      const markUnavailable = (error: DataError | null | undefined): void => {
        // The department has no fire protection (any more): nothing it held is shown again.
        if (isFireProtectionUnavailable(error)) set({ ...initialData(), availability: 'unavailable', queuedRounds: get().queuedRounds });
      };

      const command = async (watchId: string, send: () => Promise<FireProtectionResult<FireWatchView>>): Promise<FireWatchView | null> => {
        set({ actionFailure: null });

        try {
          const view = keepWatch(unwrapItem(assertV4Success(await send())));

          void get().fetchMyWatches({ bypassCache: true });

          return view;
        } catch (cause) {
          set({ actionFailure: { error: toDataError(cause), message: problemTitleOf(toApiError(cause)) ?? null } });
          // A refusal can mean the watch moved on (closed elsewhere, handed over): read it again.
          void get().fetchWatch(watchId, { bypassCache: true });

          return null;
        }
      };

      return {
        ...initialData(),
        fetchBoard: async (options) => {
          const result = await runner.run(
            'board',
            async () => unwrapItem(await getFireProtectionBoard(ctx())),
            (board) => (board ? { board, availability: 'available' as const } : { availability: 'available' as const }),
            { trailing: options?.bypassCache === true }
          );

          if (!result.ok) markUnavailable(result.error);
        },
        fetchMyWatches: async (options) => {
          const result = await runner.run(
            'mine',
            async () => unwrapList(await getMyFireWatches(ctx())),
            (myWatches) => ({ myWatches, availability: 'available' as const }),
            {
              trailing: options?.bypassCache === true,
            }
          );

          if (!result.ok) markUnavailable(result.error);
        },
        fetchWatch: async (id, options) => {
          const cached = get().watchesById[id];

          if (cached && !options?.bypassCache) return cached;

          const result = await runner.run(
            'watch',
            async () => unwrapItem(await getFireWatch(ctx(), { id })),
            () => ({}),
            { flightKey: `watch:${id}`, raceKey: `watch:${id}` }
          );

          if (result.ok) return keepWatch(result.value);

          return cached ?? null;
        },
        fetchImpairments: async () => {
          const result = await runner.run(
            'impairments',
            async () => unwrapList(await getFireImpairments(ctx(), { includeClosed: false, page: 0 })),
            (impairments) => ({ impairments })
          );

          if (!result.ok) markUnavailable(result.error);
        },
        fetchImpairment: async (id, options) => {
          const cached = get().impairmentsById[id];

          if (cached && !options?.bypassCache) return cached;

          const result = await runner.run(
            'impairment',
            async () => unwrapItem(await getFireImpairment(ctx(), { id })),
            (view, state) =>
              view?.Impairment?.Id
                ? { impairmentsById: retainById({ ...state.impairmentsById, [view.Impairment.Id]: view }, new Set(state.impairments.map((row) => row.Impairment.Id)), [view.Impairment.Id], FIRE_IMPAIRMENT_VIEWS_MAX) }
                : {},
            { flightKey: `impairment:${id}`, raceKey: `impairment:${id}` }
          );

          return result.ok ? result.value : (cached ?? null);
        },
        acceptWatch: (watchId) => command(watchId, () => acceptFireWatch(ctx(), { WatchId: watchId })),
        handOver: (watchId, userId) => command(watchId, () => handOverFireWatch(ctx(), { WatchId: watchId, UserId: userId })),
        closeWatch: (watchId, revision) => command(watchId, () => closeFireWatch(ctx(), { WatchId: watchId, Revision: revision })),
        recordRound: (input) =>
          submitWrite<FireWatchRoundInput>({
            type: FIRE_WATCH_ROUND_EVENT,
            id: input.RequestId,
            payload: input,
            orderKey: fireWatchRoundOrderKey(input.WatchId),
            createdAt: Date.parse(input.DeviceRecordedOn) || dataNow(),
          }),
        setRoundDraft: (watchId, draft) =>
          set((state) => {
            if (draft) return { roundDrafts: { ...state.roundDrafts, [watchId]: draft } };
            const roundDrafts = { ...state.roundDrafts };

            delete roundDrafts[watchId];

            return { roundDrafts };
          }),
        setActiveRoundWatch: (watchId) => set({ activeRoundWatchId: watchId }),
        clearActionFailure: () => set({ actionFailure: null }),
        applyLocalRound: (watchId, performedOn) =>
          set((state) => {
            const moved = (summary: FireWatchSummary): FireWatchSummary => (summary.Watch.Id === watchId ? { ...summary, Watch: watchAfterRound(summary.Watch, performedOn), Overdue: false } : summary);
            const view = state.watchesById[watchId];

            return {
              watchesById: view ? { ...state.watchesById, [watchId]: { ...view, Watch: watchAfterRound(view.Watch, performedOn), Overdue: false } } : state.watchesById,
              myWatches: state.myWatches.map(moved),
              board: state.board ? { ...state.board, Watches: state.board.Watches.map(moved) } : state.board,
            };
          }),
        setQueuedRound: (id, round) =>
          set((state) => {
            if (round) return { queuedRounds: { ...state.queuedRounds, [id]: round } };

            return { queuedRounds: withoutMarkers(state.queuedRounds, [id]) };
          }),
      };
    },
    dataPersistOptions<FireProtectionState, Pick<FireProtectionData, 'availability' | 'board' | 'myWatches' | 'watchesById' | 'impairments' | 'impairmentsById' | 'queuedRounds' | 'fetchedAt'>>({
      name: 'omni-fire-protection-storage',
      partialize: (state) => ({
        availability: state.availability,
        board: state.board,
        myWatches: state.myWatches,
        watchesById: state.watchesById,
        impairments: state.impairments,
        impairmentsById: state.impairmentsById,
        queuedRounds: state.queuedRounds,
        fetchedAt: state.fetchedAt,
      }),
    })
  )
);

registerPersistedStore('omni-fire-protection-storage', useFireProtectionStore);

registerDataStoreReset<FireProtectionState>('fire-protection', useFireProtectionStore, initialData, () => runner.invalidate());

registerQueuedMarkerSource('fire-protection', {
  ids: () => Object.keys(useFireProtectionStore.getState().queuedRounds),
  remove: (ids) => useFireProtectionStore.setState((state) => ({ queuedRounds: withoutMarkers(state.queuedRounds, ids) })),
});

/** The draft of a watch's round, or a fresh one. */
export const selectRoundDraft = (state: Pick<FireProtectionData, 'roundDrafts'>, watchId: string, observation: number): FireWatchRoundDraft => state.roundDrafts[watchId] ?? emptyRoundDraft(observation);

/**
 * `fireWatch.round.record`: one event per round, its id the round's RequestId, so a replay after an app kill or a lost answer
 * is the same round (Core answers the stored one). A refusal (403 not a watcher, 409 watch closed, 400 scan required) is
 * dead-lettered into Pending sync and the watch shows the round as not sent.
 */
export const fireWatchRoundHandler = defineDataHandler<FireWatchRoundInput, FireProtectionResult<FireWatchRound>>({
  type: FIRE_WATCH_ROUND_EVENT,
  optimisticApply: (event) => {
    const store = useFireProtectionStore.getState();

    store.setQueuedRound(event.id, { id: event.id, watchId: event.payload.WatchId, recordedOn: event.payload.DeviceRecordedOn, observation: event.payload.Observation, state: 'queued' });
    // The countdown and the round reminders move on at once, offline too.
    store.applyLocalRound(event.payload.WatchId, event.payload.DeviceRecordedOn);
  },
  send: async (event) => assertV4Success(await recordFireWatchRound(getDataApiContext(), roundInputForSend({ ...event.payload, RequestId: event.id }, dataNow()))),
  afterAck: (event) => useFireProtectionStore.getState().setQueuedRound(event.id, null),
  refresh: async (event) => {
    const store = useFireProtectionStore.getState();

    await Promise.allSettled([store.fetchWatch(event.payload.WatchId, { bypassCache: true }), store.fetchMyWatches({ bypassCache: true })]);
  },
  rollback: (event, reason) => {
    const store = useFireProtectionStore.getState();
    const queued = store.queuedRounds[event.id];

    store.setQueuedRound(event.id, reason === 'discarded' || !queued ? null : { ...queued, state: 'rejected' });
    // The round never counted: read the watch's real next round again.
    void store.fetchWatch(event.payload.WatchId, { bypassCache: true });
    void store.fetchMyWatches({ bypassCache: true });
  },
});
