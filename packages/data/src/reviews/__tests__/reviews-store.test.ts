import * as api from '@resgrid/api';
import { ApiError } from '@resgrid/api';
import { type ChecklistReview, ChecklistReviewState, type ChecklistReviewView, ReviewInboxLane, type ReviewInboxLaneView, type ReviewsApiResult } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, type DataTestRuntime, flush, httpError, networkError, ok, persisted } from '../../__tests__/helpers';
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
