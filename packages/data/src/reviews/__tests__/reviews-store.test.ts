import * as api from '@resgrid/api';
import { ApiError } from '@resgrid/api';
import { type ChecklistReview, ChecklistReviewState, type ChecklistReviewView, ReviewInboxLane, type ReviewInboxLaneView, type ReviewsApiResult } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, type DataTestRuntime, deferred, flush, httpError, networkError, ok, persisted } from '../../__tests__/helpers';
import { isReviewsUnavailable, REVIEW_INBOX_PER_LANE, useReviewsStore, viewAfterDecision } from '../reviews-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    getReviewInbox: jest.fn(),
    getReviewForCompletion: jest.fn(),
    acknowledgeReview: jest.fn(),
    approveReview: jest.fn(),
    returnReview: jest.fn(),
    batchAcknowledgeReviews: jest.fn(),
    startReviewCorrection: jest.fn(),
  };
});

const review = (overrides: Partial<ChecklistReview> = {}): ChecklistReview => ({
  Id: 'r1',
  CompletionId: 'c1',
  SubmitterUserId: 'user-b',
  SubmittedOn: '2026-11-28T09:00:00',
  FailedItemCount: 1,
  Policy: 1,
  ReviewerKind: 1,
  ReviewerId: '7',
  State: ChecklistReviewState.Pending,
  Revision: 2,
  ...overrides,
});

const view = (overrides: Partial<ChecklistReviewView> = {}, reviewOverrides: Partial<ChecklistReview> = {}): ChecklistReviewView => ({
  Review: review(reviewOverrides),
  Actions: [{ Id: 'a1', Kind: 1, Step: 0, ActorUserId: 'user-b', Note: 'Hose kinked', NoteRedacted: false, On: '2026-11-28T09:00:00' }],
  CanAcknowledge: true,
  CanApprove: true,
  CanReturn: true,
  PrivateRedacted: false,
  ...overrides,
});

const checklistLane = (ids: string[]): ReviewInboxLaneView => ({
  Lane: ReviewInboxLane.ChecklistRuns,
  Count: ids.length,
  Items: ids.map((Id, index) => ({ Lane: ReviewInboxLane.ChecklistRuns, Id, Label: `Engine ${index}`, Overdue: false, FailedItemCount: 0, Path: `/User/Checklists/CompletionDetail/c-${Id}` })),
});

const workOrdersLane: ReviewInboxLaneView = { Lane: ReviewInboxLane.WorkOrdersAwaitingClose, Count: 1, Items: [{ Lane: ReviewInboxLane.WorkOrdersAwaitingClose, Id: 'wo1', Overdue: false, FailedItemCount: 0 }] };

let runtime: DataTestRuntime;

const reset = async () => defaultResetRegistry.getStoreResets().get('data.reviews')?.('logout');

beforeEach(async () => {
  runtime = await createDataTestRuntime({ variant: 'responder' });
  await reset();
});

describe('reviews store: inbox and availability', () => {
  it('reads the inbox lanes and keeps them for offline reading, never a review’s notes', async () => {
    jest.mocked(api.getReviewInbox).mockResolvedValueOnce(ok({ Lanes: [checklistLane(['r1', 'r2']), workOrdersLane] }));
    await useReviewsStore.getState().fetchInbox();
    expect(api.getReviewInbox).toHaveBeenCalledWith(expect.anything(), { perLane: REVIEW_INBOX_PER_LANE });
    expect(useReviewsStore.getState()).toMatchObject({ availability: 'available', lanes: [{ Count: 2 }, { Count: 1 }] });

    jest.mocked(api.getReviewForCompletion).mockResolvedValueOnce(ok(view()));
    await useReviewsStore.getState().fetchForCompletion('c1');
    await flush();
    const stored = persisted(runtime.kv, 'omni-reviews-storage')?.state;
    expect(stored).toMatchObject({ availability: 'available', lanes: [{ Count: 2 }, { Count: 1 }] });
    expect(JSON.stringify(stored)).not.toContain('Hose kinked');
  });

  it('hides the module on 404 ReviewsUnavailable, never on a missing review', async () => {
    jest.mocked(api.getReviewInbox).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 404, problemType: 'department_task_ReviewsUnavailable' }));
    await useReviewsStore.getState().fetchInbox();
    expect(useReviewsStore.getState().availability).toBe('unavailable');

    await reset();
    jest.mocked(api.getReviewForCompletion).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 404, problemType: 'department_task_ChecklistNotFound' }));
    expect(await useReviewsStore.getState().fetchForCompletion('gone')).toBeNull();
    expect(useReviewsStore.getState().availability).toBe('unknown');
    expect(isReviewsUnavailable({ code: 'network', messageKey: '' })).toBe(false);
  });

  it('remembers that a run has no review (Data null) without asking again', async () => {
    jest.mocked(api.getReviewForCompletion).mockResolvedValueOnce(ok(null));
    expect(await useReviewsStore.getState().fetchForCompletion('c9')).toBeNull();
    expect(await useReviewsStore.getState().fetchForCompletion('c9')).toBeNull();
    expect(api.getReviewForCompletion).toHaveBeenCalledTimes(1);
  });
});

describe('reviews store: decisions (online, optimistic)', () => {
  beforeEach(() => {
    useReviewsStore.setState({ reviewsByCompletion: { c1: view() }, lanes: [checklistLane(['r1', 'r2']), workOrdersLane] });
  });

  it('shows an approval at once at the next revision, sends the revision read, and adopts the server’s review', async () => {
    let settle: (value: ReviewsApiResult<ChecklistReview>) => void = () => undefined;
    jest.mocked(api.approveReview).mockReturnValueOnce(
      new Promise<ReviewsApiResult<ChecklistReview>>((resolve) => {
        settle = resolve;
      })
    );
    jest.mocked(api.getReviewForCompletion).mockResolvedValue(ok(view({ CanAcknowledge: false, CanApprove: false, CanReturn: false }, { State: ChecklistReviewState.Approved, Revision: 3 })));

    const pending = useReviewsStore.getState().decide('c1', 'approve', ' Looks good ');
    expect(useReviewsStore.getState().reviewsByCompletion.c1).toMatchObject({ Review: { State: ChecklistReviewState.Approved, Revision: 3, ReviewedByUserId: 'user-a' }, CanApprove: false, CanReturn: false });
    expect(useReviewsStore.getState().lanes[0].Items.map((item) => item.Id)).toEqual(['r2']);
    expect(useReviewsStore.getState().lanes[0].Count).toBe(1);

    settle(ok(review({ State: ChecklistReviewState.Approved, Revision: 3, ReviewedByUserId: 'user-a' })));
    expect(await pending).toBe(true);
    expect(api.approveReview).toHaveBeenCalledWith(expect.anything(), { ReviewId: 'r1', Revision: 2, Note: 'Looks good' });
    await flush();
    expect(api.getReviewForCompletion).toHaveBeenCalledWith(expect.anything(), { completionId: 'c1' });
    expect(useReviewsStore.getState().reviewsByCompletion.c1?.Review.State).toBe(ChecklistReviewState.Approved);
  });

  it('on 409 puts the review and the lane back, says Conflict and reads the review again', async () => {
    jest.mocked(api.returnReview).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 409, problemType: 'department_task_Conflict' }));
    const theirs = view({ CanAcknowledge: false, CanApprove: false, CanReturn: false }, { State: ChecklistReviewState.Acknowledged, Revision: 3, ReviewedByUserId: 'user-c' });
    jest.mocked(api.getReviewForCompletion).mockResolvedValue(ok(theirs));

    expect(await useReviewsStore.getState().decide('c1', 'return', 'Redo item 4')).toBe(false);
    expect(useReviewsStore.getState().actionError).toMatchObject({ code: 'conflict', status: 409 });
    expect(useReviewsStore.getState().lanes[0].Items.map((item) => item.Id)).toEqual(['r1', 'r2']);
    await flush();
    expect(useReviewsStore.getState().reviewsByCompletion.c1).toEqual(theirs);
  });

  it('turns review read only on 402 and keeps the run as it was', async () => {
    jest.mocked(api.acknowledgeReview).mockRejectedValueOnce(httpError(402));
    expect(await useReviewsStore.getState().decide('c1', 'acknowledge')).toBe(false);
    expect(useReviewsStore.getState().readOnly).toBe(true);
    expect(useReviewsStore.getState().reviewsByCompletion.c1).toEqual(view());
    expect(api.getReviewForCompletion).not.toHaveBeenCalled();
  });

  it('is never queued: offline the decision is refused with a network error and nothing changes', async () => {
    runtime.connectivity.setOnline(false);
    jest.mocked(api.acknowledgeReview).mockRejectedValueOnce(networkError());
    expect(await useReviewsStore.getState().decide('c1', 'acknowledge')).toBe(false);
    expect(useReviewsStore.getState().actionError?.code).toBe('network');
    expect(useReviewsStore.getState().reviewsByCompletion.c1).toEqual(view());
    expect(await runtime.rows()).toEqual([]);
  });

  it('predicts the decided view without actions', () => {
    expect(viewAfterDecision(view(), 'return', 'user-a', Date.UTC(2026, 10, 28, 12))).toMatchObject({
      Review: { State: ChecklistReviewState.Returned, Revision: 3, ReviewedByUserId: 'user-a', ReviewedOn: '2026-11-28T12:00:00.000Z' },
      CanAcknowledge: false,
    });
  });
});

describe('reviews store: batch acknowledge and correction', () => {
  it('takes the batch off the checklist lane at once, sends each id once and reads the inbox again', async () => {
    useReviewsStore.setState({ lanes: [checklistLane(['r1', 'r2', 'r3']), workOrdersLane] });
    jest.mocked(api.batchAcknowledgeReviews).mockResolvedValueOnce(ok({ Acknowledged: 2 }));
    jest.mocked(api.getReviewInbox).mockResolvedValueOnce(ok({ Lanes: [checklistLane(['r3']), workOrdersLane] }));

    expect(await useReviewsStore.getState().batchAcknowledge(['r1', 'r2', 'r1'])).toBe(2);
    expect(api.batchAcknowledgeReviews).toHaveBeenCalledWith(expect.anything(), { ReviewIds: ['r1', 'r2'] });
    await flush();
    expect(useReviewsStore.getState().lanes[0].Items.map((item) => item.Id)).toEqual(['r3']);
  });

  it('puts the lane back when the batch is refused', async () => {
    useReviewsStore.setState({ lanes: [checklistLane(['r1', 'r2'])] });
    jest.mocked(api.batchAcknowledgeReviews).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 403, problemType: 'department_task_SeatRequired' }));
    expect(await useReviewsStore.getState().batchAcknowledge(['r1'])).toBeNull();
    expect(useReviewsStore.getState().lanes[0].Items).toHaveLength(2);
    expect(useReviewsStore.getState().actionError?.problemType).toBe('department_task_SeatRequired');
  });

  it('reads an acknowledged run’s review again after the batch, so its sheet stops offering the decision', async () => {
    useReviewsStore.setState({ lanes: [checklistLane(['r1', 'r2'])], reviewsByCompletion: { c1: view(), c9: view({}, { Id: 'r9', CompletionId: 'c9' }) } });
    jest.mocked(api.batchAcknowledgeReviews).mockResolvedValueOnce(ok({ Acknowledged: 1 }));
    jest.mocked(api.getReviewInbox).mockResolvedValueOnce(ok({ Lanes: [checklistLane(['r2'])] }));
    jest.mocked(api.getReviewForCompletion).mockResolvedValueOnce(ok(view({ CanAcknowledge: false, CanApprove: false, CanReturn: false }, { State: ChecklistReviewState.Acknowledged, Revision: 3 })));

    expect(await useReviewsStore.getState().batchAcknowledge(['r1'])).toBe(1);
    await flush();
    expect(api.getReviewForCompletion).toHaveBeenCalledTimes(1);
    expect(api.getReviewForCompletion).toHaveBeenCalledWith(expect.anything(), { completionId: 'c1' });
    expect(useReviewsStore.getState().reviewsByCompletion.c1).toMatchObject({ Review: { State: ChecklistReviewState.Acknowledged }, CanAcknowledge: false });
  });

  it('starts the correction run of a returned review and answers its completion id; ReviewNotReturned reads the review again', async () => {
    useReviewsStore.setState({ reviewsByCompletion: { c1: view({ CanAcknowledge: false, CanApprove: false, CanReturn: false }, { State: ChecklistReviewState.Returned }) } });
    jest.mocked(api.startReviewCorrection).mockResolvedValueOnce(ok({ CompletionId: 'c2' }));
    jest.mocked(api.getReviewForCompletion).mockResolvedValue(ok(view({}, { State: ChecklistReviewState.Returned, CorrectedByCompletionId: 'c2' })));
    expect(await useReviewsStore.getState().startCorrection('c1')).toBe('c2');
    expect(api.startReviewCorrection).toHaveBeenCalledWith(expect.anything(), { ReviewId: 'r1' });
    await flush();

    jest.mocked(api.startReviewCorrection).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 409, problemType: 'department_task_ReviewNotReturned' }));
    expect(await useReviewsStore.getState().startCorrection('c1')).toBeNull();
    expect(useReviewsStore.getState().actionError?.problemType).toBe('department_task_ReviewNotReturned');
    await flush();
    expect(api.getReviewForCompletion).toHaveBeenCalledTimes(2);
  });
});

describe('reviews store: answers that land after a reset or another decision', () => {
  it('drops a decision that settles after sign-out: the next session’s review and inbox stay as they are', async () => {
    useReviewsStore.setState({ reviewsByCompletion: { c1: view() }, lanes: [checklistLane(['r1', 'r2'])] });
    const pending = deferred<ReviewsApiResult<ChecklistReview>>();
    jest.mocked(api.approveReview).mockReturnValueOnce(pending.promise);

    const decision = useReviewsStore.getState().decide('c1', 'approve');
    await reset();
    useReviewsStore.setState({ lanes: [checklistLane(['r7'])] });
    pending.fail(new ApiError({ kind: 'http', status: 409, problemType: 'department_task_Conflict' }));

    expect(await decision).toBe(false);
    expect(useReviewsStore.getState()).toMatchObject({ reviewsByCompletion: {}, actionError: null, lanes: [{ Items: [{ Id: 'r7' }] }] });
    expect(api.getReviewForCompletion).not.toHaveBeenCalled();
  });

  it('hands no correction run of an earlier session to the next one', async () => {
    useReviewsStore.setState({ reviewsByCompletion: { c1: view({}, { State: ChecklistReviewState.Returned }) } });
    const pending = deferred<ReviewsApiResult<{ CompletionId: string }>>();
    jest.mocked(api.startReviewCorrection).mockReturnValueOnce(pending.promise);

    const correction = useReviewsStore.getState().startCorrection('c1');
    await reset();
    pending.settle(ok({ CompletionId: 'c2' }));

    expect(await correction).toBeNull();
    expect(api.getReviewForCompletion).not.toHaveBeenCalled();
  });

  it('puts back only the refused decision’s item: another decision that landed meanwhile stays off the lane', async () => {
    useReviewsStore.setState({ reviewsByCompletion: { c1: view(), c2: view({}, { Id: 'r2', CompletionId: 'c2' }) }, lanes: [checklistLane(['r1', 'r2', 'r3'])] });
    const first = deferred<ReviewsApiResult<ChecklistReview>>();
    jest
      .mocked(api.acknowledgeReview)
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(ok(review({ Id: 'r2', State: ChecklistReviewState.Acknowledged, Revision: 3 })));
    jest.mocked(api.getReviewForCompletion).mockResolvedValue(ok(null));
    // The inbox read after the second decision is still out when the first one is refused.
    jest.mocked(api.getReviewInbox).mockReturnValue(deferred<never>().promise);

    const refusedDecision = useReviewsStore.getState().decide('c1', 'acknowledge');
    expect(await useReviewsStore.getState().decide('c2', 'acknowledge')).toBe(true);
    first.fail(httpError(403));
    expect(await refusedDecision).toBe(false);

    expect(useReviewsStore.getState().lanes[0].Items.map((item) => item.Id)).toEqual(['r1', 'r3']);
    expect(useReviewsStore.getState().lanes[0].Count).toBe(2);
  });

  it('reads the inbox again after a decision lands, so a read that left before it cannot keep the run on its lane', async () => {
    useReviewsStore.setState({ reviewsByCompletion: { c1: view() }, lanes: [checklistLane(['r1', 'r2'])] });
    const before = deferred<ReturnType<typeof ok<{ Lanes: ReviewInboxLaneView[] }>>>();
    jest
      .mocked(api.getReviewInbox)
      .mockReturnValueOnce(before.promise)
      .mockResolvedValueOnce(ok({ Lanes: [checklistLane(['r2'])] }));
    jest.mocked(api.approveReview).mockResolvedValueOnce(ok(review({ State: ChecklistReviewState.Approved, Revision: 3 })));
    jest.mocked(api.getReviewForCompletion).mockResolvedValue(ok(null));

    const read = useReviewsStore.getState().fetchInbox();
    expect(await useReviewsStore.getState().decide('c1', 'approve')).toBe(true);
    // The read that left before the decision still lists r1 as pending.
    before.settle(ok({ Lanes: [checklistLane(['r1', 'r2'])] }));
    await read;
    await flush();

    expect(api.getReviewInbox).toHaveBeenCalledTimes(2);
    expect(useReviewsStore.getState().lanes[0].Items.map((item) => item.Id)).toEqual(['r2']);
  });

  it('never puts back a refused decision’s item that an inbox read since left out, and reads the inbox again', async () => {
    useReviewsStore.setState({ reviewsByCompletion: { c1: view() }, lanes: [checklistLane(['r1', 'r2'])] });
    const decision = deferred<ReviewsApiResult<ChecklistReview>>();
    jest.mocked(api.returnReview).mockReturnValueOnce(decision.promise);
    // Another reviewer resolved r1 meanwhile: the inbox no longer lists it.
    jest.mocked(api.getReviewInbox).mockResolvedValue(ok({ Lanes: [checklistLane(['r2'])] }));
    jest.mocked(api.getReviewForCompletion).mockResolvedValue(ok(null));

    const pending = useReviewsStore.getState().decide('c1', 'return', 'Redo item 4');
    await useReviewsStore.getState().fetchInbox({ bypassCache: true });
    decision.fail(new ApiError({ kind: 'http', status: 409, problemType: 'department_task_Conflict' }));
    expect(await pending).toBe(false);
    await flush();

    expect(api.getReviewInbox).toHaveBeenCalledTimes(2);
    expect(useReviewsStore.getState().lanes[0].Items.map((item) => item.Id)).toEqual(['r2']);
  });

  it('tells a failed read of a run’s review from an answer of "no review"', async () => {
    jest.mocked(api.getReviewForCompletion).mockResolvedValueOnce(ok(null)).mockRejectedValueOnce(networkError());

    expect(await useReviewsStore.getState().loadForCompletion('c4', { bypassCache: true })).toEqual({ ok: true, view: null });
    expect(await useReviewsStore.getState().loadForCompletion('c4', { bypassCache: true })).toEqual({ ok: false, view: null });
  });

  it('ignores a read from before a reset that answers 404 ReviewsUnavailable', async () => {
    const pending = deferred<never>();
    jest.mocked(api.getReviewInbox).mockReturnValueOnce(pending.promise);

    const read = useReviewsStore.getState().fetchInbox();
    await reset();
    useReviewsStore.setState({ availability: 'available', lanes: [checklistLane(['r5'])] });
    pending.fail(new ApiError({ kind: 'http', status: 404, problemType: 'department_task_ReviewsUnavailable' }));
    await read;

    expect(useReviewsStore.getState()).toMatchObject({ availability: 'available', lanes: [{ Items: [{ Id: 'r5' }] }] });
  });

  it('keeps saying why when a decision is refused because review was turned off (404)', async () => {
    useReviewsStore.setState({ reviewsByCompletion: { c1: view() }, lanes: [checklistLane(['r1'])] });
    jest.mocked(api.approveReview).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 404, problemType: 'department_task_ReviewsUnavailable' }));

    expect(await useReviewsStore.getState().decide('c1', 'approve')).toBe(false);
    expect(useReviewsStore.getState()).toMatchObject({ availability: 'unavailable', lanes: [], reviewsByCompletion: {}, actionError: { status: 404, problemType: 'department_task_ReviewsUnavailable' } });
  });

  it('a forced read of a review waits for the one already out and reads again, so a decided view is not undone', async () => {
    const before = deferred<ReviewsApiResult<ChecklistReviewView>>();
    jest
      .mocked(api.getReviewForCompletion)
      .mockReturnValueOnce(before.promise)
      .mockResolvedValueOnce(ok(view({ CanAcknowledge: false }, { State: ChecklistReviewState.Acknowledged, Revision: 3 })));

    const first = useReviewsStore.getState().fetchForCompletion('c1', { bypassCache: true });
    // The first read is already out: a refresh asked for in the same turn would share it.
    await Promise.resolve();
    const forced = useReviewsStore.getState().fetchForCompletion('c1', { bypassCache: true });
    before.settle(ok(view({ CanAcknowledge: true })));
    await first;
    await forced;

    expect(api.getReviewForCompletion).toHaveBeenCalledTimes(2);
    expect(useReviewsStore.getState().reviewsByCompletion.c1?.Review.State).toBe(ChecklistReviewState.Acknowledged);
  });
});
