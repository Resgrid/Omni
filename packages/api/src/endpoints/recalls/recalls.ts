import type {
  CloseRecallInput,
  MyRecallResultData,
  RecallActionResultData,
  RecallApiResult,
  RecallConsoleResultData,
  RecallRespondInput,
  RecallRespondResultData,
  RecallResultData,
  StartRecallInput,
} from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for Shifts SM5 emergency recall and deployment availability poll (Recalls controller, free tier). Every route answers
 * 404 while the Shifts module or the department's Shifts.Recall flag is off, or the caller is not an active member; the list, the
 * console, start and close answer 403 without Start Recall (151). Writes answer HTTP 200 with `Status: "failure"` and an `ErrorCode`.
 * Nothing is cached: the console is a live headcount. The contract test checks every entry against Swagger.
 */
export const recallsEndpoints = defineEndpoints('recalls', {
  getRecalls: { method: 'GET', path: '/Recalls/GetRecalls', query: ['days'] },
  getRecall: { method: 'GET', path: '/Recalls/GetRecall', query: ['recallId'] },
  startRecall: { method: 'POST', path: '/Recalls/StartRecall', body: 'json' },
  startDeploymentPoll: { method: 'POST', path: '/Recalls/StartDeploymentPoll', body: 'json' },
  closeRecall: { method: 'POST', path: '/Recalls/CloseRecall', body: 'json' },
  getMyRecalls: { method: 'GET', path: '/Recalls/GetMyRecalls' },
  respondToRecall: { method: 'POST', path: '/Recalls/Respond', body: 'json' },
});

const E = recallsEndpoints;

type RecallsResult<T> = Promise<RecallApiResult<T>>;

/** Open recalls and those started in the last `days` days (1–90, default 30), newest first; 403 without Start Recall. `GET /Recalls/GetRecalls`. */
export const getRecalls = (ctx: ApiContext, params: { days?: number } = {}, options?: RequestOptions): RecallsResult<RecallResultData[]> =>
  request<RecallApiResult<RecallResultData[]>>(ctx, E.getRecalls, { params }, options);

/** A recall's console: the headcount against the number needed and every recipient's answer; 403 without Start Recall. `GET /Recalls/GetRecall`. */
export const getRecall = (ctx: ApiContext, params: { recallId: number }, options?: RequestOptions): RecallsResult<RecallConsoleResultData> =>
  request<RecallApiResult<RecallConsoleResultData>>(ctx, E.getRecall, { params }, options);

/** Starts an emergency recall (critical push, plus SMS, voice and email as asked; it ignores quiet hours and caps). `POST /Recalls/StartRecall`. */
export const startRecall = (ctx: ApiContext, body: StartRecallInput, options?: RequestOptions): RecallsResult<RecallActionResultData> =>
  request<RecallApiResult<RecallActionResultData>>(ctx, E.startRecall, { body }, options);

/** Starts a deployment availability poll (`DeploymentId` required; honours quiet hours and caps). `POST /Recalls/StartDeploymentPoll`. */
export const startDeploymentPoll = (ctx: ApiContext, body: StartRecallInput, options?: RequestOptions): RecallsResult<RecallActionResultData> =>
  request<RecallApiResult<RecallActionResultData>>(ctx, E.startDeploymentPoll, { body }, options);

/** Closes a recall: pending answers become no answer; optionally a stand-down push to those coming. `POST /Recalls/CloseRecall`. */
export const closeRecall = (ctx: ApiContext, body: CloseRecallInput, options?: RequestOptions): RecallsResult<RecallActionResultData> =>
  request<RecallApiResult<RecallActionResultData>>(ctx, E.closeRecall, { body }, options);

/** The caller's own open recalls and polls with their answer and token. `GET /Recalls/GetMyRecalls`. */
export const getMyRecalls = (ctx: ApiContext, options?: RequestOptions): RecallsResult<MyRecallResultData[]> => request<RecallApiResult<MyRecallResultData[]>>(ctx, E.getMyRecalls, {}, options);

/** Answers one of the caller's own open recalls by its "RC:{token}" token or its id: Coming with an ETA, or Can't come. `POST /Recalls/Respond`. */
export const respondToRecall = (ctx: ApiContext, body: RecallRespondInput, options?: RequestOptions): RecallsResult<RecallRespondResultData> =>
  request<RecallApiResult<RecallRespondResultData>>(ctx, E.respondToRecall, { body }, options);
