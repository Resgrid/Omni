import type {
  ChecklistReview,
  ChecklistReviewPolicy,
  ChecklistReviewView,
  ReviewBatchInput,
  ReviewBatchResult,
  ReviewCorrectionInput,
  ReviewCorrectionResult,
  ReviewDecisionInput,
  ReviewInbox,
  ReviewPolicySaveInput,
  ReviewsApiResult,
} from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for Workforce Pro supervisor review (Reviews controller, shifts plan §11.5). Never cached (Core sends
 * `Cache-Control: no-store`; a review's notes can be ADP-revealed). The contract test checks every entry against Swagger.
 */
export const reviewsEndpoints = defineEndpoints('reviews', {
  getReviewInbox: { method: 'GET', path: '/Reviews/GetInbox', query: ['perLane'] },
  getReviewForCompletion: { method: 'GET', path: '/Reviews/GetForCompletion', query: ['completionId'] },
  acknowledgeReview: { method: 'POST', path: '/Reviews/Acknowledge', body: 'json' },
  approveReview: { method: 'POST', path: '/Reviews/Approve', body: 'json' },
  returnReview: { method: 'POST', path: '/Reviews/Return', body: 'json' },
  batchAcknowledgeReviews: { method: 'POST', path: '/Reviews/BatchAcknowledge', body: 'json' },
  startReviewCorrection: { method: 'POST', path: '/Reviews/StartCorrection', body: 'json' },
  getReviewPolicy: { method: 'GET', path: '/Reviews/GetPolicy', query: ['definitionId'] },
  saveReviewPolicy: { method: 'POST', path: '/Reviews/SavePolicy', body: 'json' },
});

const E = reviewsEndpoints;

type ReviewResult<T> = Promise<ReviewsApiResult<T>>;

/** My reviews: every lane the member may see, the first `perLane` items of each (at most 200). `GET /Reviews/GetInbox`. */
export const getReviewInbox = (ctx: ApiContext, params: { perLane?: number } = {}, options?: RequestOptions): ReviewResult<ReviewInbox> =>
  request<ReviewsApiResult<ReviewInbox>>(ctx, E.getReviewInbox, { params }, options);

/** A checklist run's review with its history and the member's actions; `Data` is null when the run has no review. `GET /Reviews/GetForCompletion`. */
export const getReviewForCompletion = (ctx: ApiContext, params: { completionId: string }, options?: RequestOptions): ReviewResult<ChecklistReviewView | null> =>
  request<ReviewsApiResult<ChecklistReviewView | null>>(ctx, E.getReviewForCompletion, { params }, options);

/** `POST /Reviews/Acknowledge` (stale `Revision` → 409). */
export const acknowledgeReview = (ctx: ApiContext, body: ReviewDecisionInput, options?: RequestOptions): ReviewResult<ChecklistReview> =>
  request<ReviewsApiResult<ChecklistReview>>(ctx, E.acknowledgeReview, { body }, options);

/** `POST /Reviews/Approve` (a policy with an approval signature needs `SignatureId`, else 409 SignatureRequired). */
export const approveReview = (ctx: ApiContext, body: ReviewDecisionInput, options?: RequestOptions): ReviewResult<ChecklistReview> => request<ReviewsApiResult<ChecklistReview>>(ctx, E.approveReview, { body }, options);

/** Returns a run for correction (`Note` required); the submitter starts a correction run. `POST /Reviews/Return`. */
export const returnReview = (ctx: ApiContext, body: ReviewDecisionInput, options?: RequestOptions): ReviewResult<ChecklistReview> => request<ReviewsApiResult<ChecklistReview>>(ctx, E.returnReview, { body }, options);

/** Acknowledges several clean runs; runs with a failed item or that the member may not review are skipped. `POST /Reviews/BatchAcknowledge`. */
export const batchAcknowledgeReviews = (ctx: ApiContext, body: ReviewBatchInput, options?: RequestOptions): ReviewResult<ReviewBatchResult> =>
  request<ReviewsApiResult<ReviewBatchResult>>(ctx, E.batchAcknowledgeReviews, { body }, options);

/** The submitter of a returned run starts its correction run (the same run on a retry). `POST /Reviews/StartCorrection`. */
export const startReviewCorrection = (ctx: ApiContext, body: ReviewCorrectionInput, options?: RequestOptions): ReviewResult<ReviewCorrectionResult> =>
  request<ReviewsApiResult<ReviewCorrectionResult>>(ctx, E.startReviewCorrection, { body }, options);

/** A checklist's review policy (Revision 0 and Policy None when it has none). `GET /Reviews/GetPolicy`. */
export const getReviewPolicy = (ctx: ApiContext, params: { definitionId: string }, options?: RequestOptions): ReviewResult<ChecklistReviewPolicy> =>
  request<ReviewsApiResult<ChecklistReviewPolicy>>(ctx, E.getReviewPolicy, { params }, options);

/** Saves a checklist's review policy (Manage Checklists and a seat). `POST /Reviews/SavePolicy`. */
export const saveReviewPolicy = (ctx: ApiContext, body: ReviewPolicySaveInput, options?: RequestOptions): ReviewResult<ChecklistReviewPolicy> =>
  request<ReviewsApiResult<ChecklistReviewPolicy>>(ctx, E.saveReviewPolicy, { body }, options);
