import { acknowledgeReview, approveReview, batchAcknowledgeReviews, getReviewForCompletion, getReviewInbox, returnReview, startReviewCorrection } from '@resgrid/api';
import { ChecklistReviewState, type ChecklistReviewView, ReviewInboxLane, type ReviewInboxLaneView } from '@resgrid/models';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { assertV4Success, unwrapItem } from '../core/envelope';
import { type DataError, toDataError } from '../core/errors';
import { dataPersistOptions, registerPersistedStore } from '../core/persist';
import { registerDataStoreReset } from '../core/reset';
import { dataNow, getDataApiContext, getDataSessionScope } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

/** Items read per inbox lane (Core caps a lane at 200). */
export const REVIEW_INBOX_PER_LANE = 25;

/** Most reviews acknowledged in one batch (Core's cap). */
export const REVIEW_BATCH_MAX = 200;

/** A reviewer's decision on one checklist run. */
export type ReviewDecision = 'acknowledge' | 'approve' | 'return';

const DECISION_STATE: Record<ReviewDecision, number> = { acknowledge: ChecklistReviewState.Acknowledged, approve: ChecklistReviewState.Approved, return: ChecklistReviewState.Returned };

const DECISION_SENDERS: Record<ReviewDecision, typeof acknowledgeReview> = { acknowledge: acknowledgeReview, approve: approveReview, return: returnReview };

/** Whether review can be used here: unknown until the inbox (or a run's review) answers once. */
export type ReviewsAvailability = 'unknown' | 'available' | 'unavailable';

/** 404 ReviewsUnavailable (Workforce.Pro or Workforce.Reviews off), or a server without the Reviews controller. A missing review is ReviewNotFound. */
export const isReviewsUnavailable = (error: DataError | null | undefined): boolean => error?.status === 404 && (error.problemType === undefined || error.problemType === 'department_task_ReviewsUnavailable');

/** 402 WorkforceProRequired: the add-on lapsed, review is read only. */
export const isReviewsReadOnlyError = (error: DataError | null | undefined): boolean => error?.status === 402;

type ReviewsSlice = 'inbox' | 'review';

interface ReviewsData extends SliceMeta<ReviewsSlice> {
  availability: ReviewsAvailability;
  /** A write was refused with 402 (lapsed): decisions are hidden until the next session. */
  readOnly: boolean;
  /** My reviews, lane by lane (operational labels, names and dates only). */
  lanes: ReviewInboxLaneView[];
  /** A completion's review (null: the run has no review), memory only: the log carries reviewers' notes. */
  reviewsByCompletion: Record<string, ChecklistReviewView | null>;
  actionError: DataError | null;
}

/** A read of a run's review: whether it answered (`view` null then means the run has no review) and the review held now. */
export interface ReviewRead {
  ok: boolean;
  view: ChecklistReviewView | null;
}

export interface ReviewsState extends ReviewsData {
  fetchInbox: (options?: FetchOptions) => Promise<void>;
  fetchForCompletion: (completionId: string, options?: FetchOptions) => Promise<ChecklistReviewView | null>;
  /** `fetchForCompletion` that also says whether the read answered: a failed read keeps what was held (possibly "no review"). */
  loadForCompletion: (completionId: string, options?: FetchOptions) => Promise<ReviewRead>;
  /**
   * Online: acknowledges, approves or returns a run's review at the revision read. Shown at once; a refusal puts it back and says
   * why (409 reads the review again, 402 turns review read only). Reviews are signed decisions, like a checklist witness: never queued.
   */
  decide: (completionId: string, decision: ReviewDecision, note?: string | null) => Promise<boolean>;
  /** Online: acknowledges the clean runs among these reviews (taken off the lane at once); the number acknowledged, or null when refused. */
  batchAcknowledge: (reviewIds: readonly string[]) => Promise<number | null>;
  /** Online: the submitter of a returned run starts (or reopens) its correction run; its completion id, or null when refused. */
  startCorrection: (completionId: string) => Promise<string | null>;
  clearActionError: () => void;
}

const initialData = (): ReviewsData => ({ ...emptySliceMeta<ReviewsSlice>(), availability: 'unknown', readOnly: false, lanes: [], reviewsByCompletion: {}, actionError: null });

/** The lanes without these checklist reviews (the inbox's checklist items are keyed by review id). */
const withoutChecklistItems = (lanes: readonly ReviewInboxLaneView[], reviewIds: ReadonlySet<string>): ReviewInboxLaneView[] =>
  lanes.map((lane) => {
    if (lane.Lane !== ReviewInboxLane.ChecklistRuns) return lane;
    const items = lane.Items.filter((item) => !reviewIds.has(item.Id));
    const removed = lane.Items.length - items.length;

    return removed === 0 ? lane : { ...lane, Items: items, Count: Math.max(0, lane.Count - removed) };
  });

/**
 * The lanes with these checklist reviews put back as `before` held them, when they are not there now: a refused decision
 * restores its own items only, so a decision on another review that landed meanwhile stays off the lane.
 */
const withChecklistItemsRestored = (lanes: readonly ReviewInboxLaneView[], before: readonly ReviewInboxLaneView[], reviewIds: ReadonlySet<string>): ReviewInboxLaneView[] => {
  const saved = before.find((lane) => lane.Lane === ReviewInboxLane.ChecklistRuns);

  return lanes.map((lane) => {
    if (lane.Lane !== ReviewInboxLane.ChecklistRuns || !saved) return lane;
    const present = new Map(lane.Items.map((item) => [item.Id, item]));
    const missing = saved.Items.filter((item) => reviewIds.has(item.Id) && !present.has(item.Id));

    if (missing.length === 0) return lane;
    const restoring = new Set(missing.map((item) => item.Id));
    const savedIds = new Set(saved.Items.map((item) => item.Id));

    const ordered = saved.Items.flatMap((item) => {
      const current = present.get(item.Id);

      return current ? [current] : restoring.has(item.Id) ? [item] : [];
    });

    return { ...lane, Items: [...ordered, ...lane.Items.filter((item) => !savedIds.has(item.Id))], Count: lane.Count + missing.length };
  });
};

/** The view as it will read once the decision lands: the state, this reviewer, the next revision, no further actions. */
export const viewAfterDecision = (view: ChecklistReviewView, decision: ReviewDecision, userId: string | null, now: number): ChecklistReviewView => ({
  ...view,
  Review: { ...view.Review, State: DECISION_STATE[decision], Revision: view.Review.Revision + 1, ReviewedByUserId: userId ?? view.Review.ReviewedByUserId ?? null, ReviewedOn: new Date(now).toISOString() },
  CanAcknowledge: false,
  CanApprove: false,
  CanReturn: false,
});

let runner: SliceRunner<ReviewsSlice, ReviewsState>;

/** Inbox reads that landed: a refused decision restores its lane items only while none has landed since they were taken off. */
let inboxReads = 0;

export const useReviewsStore = create<ReviewsState>()(
  persist(
    (set, get) => {
      runner = createSliceRunner<ReviewsSlice, ReviewsState>('reviews', set);
      const ctx = () => getDataApiContext();

      /** The department has no supervisor review (any more): nothing it held is shown again (a refused write keeps saying why). */
      const markUnavailable = (error: DataError | null | undefined, actionError: DataError | null = null): boolean => {
        if (!isReviewsUnavailable(error)) return false;
        set({ ...initialData(), availability: 'unavailable', actionError });

        return true;
      };

      /** A refused write: why, and what it says about the module. */
      const refused = (error: DataError): DataError => {
        if (!markUnavailable(error, error)) set((state) => ({ actionError: error, readOnly: state.readOnly || isReviewsReadOnlyError(error) }));

        return error;
      };

      const putView = (completionId: string, view: ChecklistReviewView | null): void => {
        set((state) => ({ reviewsByCompletion: { ...state.reviewsByCompletion, [completionId]: view } }));
      };

      /**
       * A refused decision's lane items: put back as they were while no inbox read has landed since they were taken off; after one,
       * that read (or a fresh one) is the inbox, so nothing it left out is put back.
       */
      const restoreLanes = (before: readonly ReviewInboxLaneView[], reviewIds: ReadonlySet<string>, readsBefore: number): void => {
        if (inboxReads === readsBefore) {
          set((state) => ({ lanes: withChecklistItemsRestored(state.lanes, before, reviewIds) }));

          return;
        }

        void get().fetchInbox({ bypassCache: true });
      };

      const loadForCompletion = async (completionId: string, options?: FetchOptions): Promise<ReviewRead> => {
        const known = completionId in get().reviewsByCompletion;
        const cached = get().reviewsByCompletion[completionId] ?? null;

        if (known && !options?.bypassCache) return { ok: true, view: cached };

        const result = await runner.run(
          'review',
          async () => unwrapItem(await getReviewForCompletion(ctx(), { completionId })),
          (view, state) => ({ reviewsByCompletion: { ...state.reviewsByCompletion, [completionId]: view ?? null }, availability: 'available' as const }),
          // A forced read (after a decision, a ping) starts after one already out, which may hold the review as it was.
          { flightKey: `review:${completionId}`, raceKey: `review:${completionId}`, trailing: options?.bypassCache === true }
        );

        if (result.ok) return { ok: true, view: result.value ?? null };

        if (!result.stale) markUnavailable(result.error);

        return { ok: false, view: cached };
      };

      return {
        ...initialData(),
        fetchInbox: async (options) => {
          const result = await runner.run(
            'inbox',
            async () => unwrapItem(await getReviewInbox(ctx(), { perLane: REVIEW_INBOX_PER_LANE })),
            (inbox) => {
              inboxReads += 1;

              return { lanes: inbox?.Lanes ?? [], availability: 'available' as const };
            },
            { trailing: options?.bypassCache === true }
          );

          // A read from before a reset (sign-out, another department) says nothing about this session's module.
          if (!result.ok && !result.stale) markUnavailable(result.error);
        },
        fetchForCompletion: async (completionId, options) => (await loadForCompletion(completionId, options)).view,
        loadForCompletion,
        decide: async (completionId, decision, note) => {
          const view = get().reviewsByCompletion[completionId];

          if (!view) return false;
          // A decision that settles after a reset (sign-out, another department) touches nothing the next session holds.
          const generation = runner.generation();
          const lanes = get().lanes;
          const readsBefore = inboxReads;
          const revision = view.Review.Revision;
          const decided = new Set([view.Review.Id]);

          set({ actionError: null, lanes: withoutChecklistItems(lanes, decided) });
          putView(completionId, viewAfterDecision(view, decision, getDataSessionScope()?.userId ?? null, dataNow()));

          try {
            const review = unwrapItem(assertV4Success(await DECISION_SENDERS[decision](ctx(), { ReviewId: view.Review.Id, Revision: revision, Note: note?.trim() ? note.trim() : null })));

            if (generation !== runner.generation()) return false;

            if (review) putView(completionId, { ...viewAfterDecision(view, decision, null, dataNow()), Review: review });
            // The log and the flags come from the server's copy; the inbox is read again too, since a read that left before the
            // decision may have put the run back on its lane.
            void get().fetchForCompletion(completionId, { bypassCache: true });
            void get().fetchInbox({ bypassCache: true });

            return true;
          } catch (cause) {
            if (generation !== runner.generation()) return false;
            // Nothing changed on the server: the run is back as it was (its own lane item only), and a stale revision is read again.
            putView(completionId, view);
            restoreLanes(lanes, decided, readsBefore);
            const error = refused(toDataError(cause));

            if (error.status === 409) void get().fetchForCompletion(completionId, { bypassCache: true });

            return false;
          }
        },
        batchAcknowledge: async (reviewIds) => {
          const ids = [...new Set(reviewIds)].slice(0, REVIEW_BATCH_MAX);

          if (ids.length === 0) return 0;
          const generation = runner.generation();
          const lanes = get().lanes;
          const readsBefore = inboxReads;
          const batch = new Set(ids);

          set({ actionError: null, lanes: withoutChecklistItems(lanes, batch) });

          try {
            const result = unwrapItem(assertV4Success(await batchAcknowledgeReviews(ctx(), { ReviewIds: ids })));

            if (generation !== runner.generation()) return null;
            // Skipped runs (a failed item, someone else's) come back with the inbox; a run opened before the batch is read
            // again, so its sheet does not keep offering a decision already taken.
            void get().fetchInbox({ bypassCache: true });

            for (const [completionId, view] of Object.entries(get().reviewsByCompletion)) if (view && batch.has(view.Review.Id)) void get().fetchForCompletion(completionId, { bypassCache: true });

            return result?.Acknowledged ?? 0;
          } catch (cause) {
            if (generation !== runner.generation()) return null;
            restoreLanes(lanes, batch, readsBefore);
            refused(toDataError(cause));

            return null;
          }
        },
        startCorrection: async (completionId) => {
          const view = get().reviewsByCompletion[completionId];

          if (!view) return null;
          const generation = runner.generation();

          set({ actionError: null });

          try {
            const result = unwrapItem(assertV4Success(await startReviewCorrection(ctx(), { ReviewId: view.Review.Id })));

            // A correction started for an earlier session is not opened in this one.
            if (generation !== runner.generation()) return null;
            void get().fetchForCompletion(completionId, { bypassCache: true });

            return result?.CompletionId ?? null;
          } catch (cause) {
            if (generation !== runner.generation()) return null;
            const error = refused(toDataError(cause));

            // ReviewNotReturned: the review moved on (approved meanwhile, or the correction is already submitted).
            if (error.status === 409) void get().fetchForCompletion(completionId, { bypassCache: true });

            return null;
          }
        },
        clearActionError: () => set({ actionError: null }),
      };
    },
    dataPersistOptions<ReviewsState, Pick<ReviewsData, 'availability' | 'lanes' | 'fetchedAt'>>({
      name: 'omni-reviews-storage',
      // The inbox is operational (labels, names, dates) and reads offline; reviews with their notes stay in memory.
      partialize: (state) => ({ availability: state.availability, lanes: state.lanes, fetchedAt: state.fetchedAt }),
    })
  )
);

registerPersistedStore('omni-reviews-storage', useReviewsStore);

registerDataStoreReset<ReviewsState>('reviews', useReviewsStore, initialData, () => runner.invalidate());
