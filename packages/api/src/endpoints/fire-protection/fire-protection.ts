import type { FireImpairmentSummary, FireImpairmentView, FireProtectionBoard, FireProtectionResult, FireWatchCommandInput, FireWatchRound, FireWatchRoundInput, FireWatchSummary, FireWatchView } from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 fire protection (Industrial ERT G3 FW3; Readiness Pro + flag `Readiness.FireWatch`). With the module off for the
 * department every action answers 404 ProblemDetails (402 without the add-on); refusals carry `type: fire_protection_<Code>`
 * and a localized `title`. Impairments are read only here (they are edited on the web). The contract test checks every entry
 * against Swagger.
 */
export const fireProtectionEndpoints = defineEndpoints('fireProtection', {
  getFireProtectionBoard: { method: 'GET', path: '/FireProtection/Board' },
  getFireImpairments: { method: 'GET', path: '/FireProtection/Impairments', query: ['includeClosed', 'page'] },
  getFireImpairment: { method: 'GET', path: '/FireProtection/Impairment/{id}' },
  getMyFireWatches: { method: 'GET', path: '/FireProtection/MyWatches' },
  getFireWatches: { method: 'GET', path: '/FireProtection/Watches', query: ['includeClosed', 'page'] },
  getFireWatch: { method: 'GET', path: '/FireProtection/Watch/{id}' },
  acceptFireWatch: { method: 'POST', path: '/FireProtection/AcceptWatch', body: 'json' },
  handOverFireWatch: { method: 'POST', path: '/FireProtection/HandOver', body: 'json' },
  recordFireWatchRound: { method: 'POST', path: '/FireProtection/RecordRound', body: 'json' },
  closeFireWatch: { method: 'POST', path: '/FireProtection/CloseWatch', body: 'json' },
});

const E = fireProtectionEndpoints;

/** Open impairments and active watches with the department's counts; 404 / 402 = the module is not available here. */
export const getFireProtectionBoard = (ctx: ApiContext, options?: RequestOptions): Promise<FireProtectionResult<FireProtectionBoard>> =>
  request<FireProtectionResult<FireProtectionBoard>>(ctx, E.getFireProtectionBoard, {}, options);

export const getFireImpairments = (ctx: ApiContext, params: { includeClosed?: boolean; page?: number } = {}, options?: RequestOptions): Promise<FireProtectionResult<FireImpairmentSummary[]>> =>
  request<FireProtectionResult<FireImpairmentSummary[]>>(ctx, E.getFireImpairments, { params }, options);

export const getFireImpairment = (ctx: ApiContext, params: { id: string }, options?: RequestOptions): Promise<FireProtectionResult<FireImpairmentView>> =>
  request<FireProtectionResult<FireImpairmentView>>(ctx, E.getFireImpairment, { params }, options);

/** The watches the member is assigned to (accepted or waiting for acceptance). */
export const getMyFireWatches = (ctx: ApiContext, options?: RequestOptions): Promise<FireProtectionResult<FireWatchSummary[]>> => request<FireProtectionResult<FireWatchSummary[]>>(ctx, E.getMyFireWatches, {}, options);

export const getFireWatches = (ctx: ApiContext, params: { includeClosed?: boolean; page?: number } = {}, options?: RequestOptions): Promise<FireProtectionResult<FireWatchSummary[]>> =>
  request<FireProtectionResult<FireWatchSummary[]>>(ctx, E.getFireWatches, { params }, options);

export const getFireWatch = (ctx: ApiContext, params: { id: string }, options?: RequestOptions): Promise<FireProtectionResult<FireWatchView>> =>
  request<FireProtectionResult<FireWatchView>>(ctx, E.getFireWatch, { params }, options);

/** The watcher's acknowledgement of an assignment or a handover offer; answers the watch view. */
export const acceptFireWatch = (ctx: ApiContext, body: Pick<FireWatchCommandInput, 'WatchId'>, options?: RequestOptions): Promise<FireProtectionResult<FireWatchView>> =>
  request<FireProtectionResult<FireWatchView>>(ctx, E.acceptFireWatch, { body }, options);

/** Offers the watch to another member (it moves once they accept); answers the watch view. */
export const handOverFireWatch = (ctx: ApiContext, body: Required<Pick<FireWatchCommandInput, 'WatchId' | 'UserId'>>, options?: RequestOptions): Promise<FireProtectionResult<FireWatchView>> =>
  request<FireProtectionResult<FireWatchView>>(ctx, E.handOverFireWatch, { body }, options);

/** Records a round; a resent RequestId answers the stored round (safe for offline replay). */
export const recordFireWatchRound = (ctx: ApiContext, body: FireWatchRoundInput, options?: RequestOptions): Promise<FireProtectionResult<FireWatchRound>> =>
  request<FireProtectionResult<FireWatchRound>>(ctx, E.recordFireWatchRound, { body }, options);

/** Closes the watch at the revision the member saw (409 `ChangedSinceLoaded` when it moved on); answers the watch view. */
export const closeFireWatch = (ctx: ApiContext, body: Required<Pick<FireWatchCommandInput, 'WatchId' | 'Revision'>>, options?: RequestOptions): Promise<FireProtectionResult<FireWatchView>> =>
  request<FireProtectionResult<FireWatchView>>(ctx, E.closeFireWatch, { body }, options);
