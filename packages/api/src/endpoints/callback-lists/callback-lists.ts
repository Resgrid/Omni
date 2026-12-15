import type { CallbackListAccessData, CallbackListsApiResult, MyCallbackPositionData, MyOfferHistoryData } from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for the member's side of the Workforce Pro SM6 Hiring Assistant ranking lists (CallbackLists controller). Every route
 * answers 404 while the department's Workforce.Pro or Workforce.HiringAssistant flag is off. A member reads only their own place, hours,
 * ledger rows and past offers, never another member's; the list managers' routes are web only in the apps. Nothing is cached here: the
 * data store keeps the last answer in memory. The contract test checks every entry against Swagger.
 */
export const callbackListsEndpoints = defineEndpoints('callback-lists', {
  getCallbackListAccess: { method: 'GET', path: '/CallbackLists/GetAccess' },
  getMyCallbackLists: { method: 'GET', path: '/CallbackLists/GetMyLists' },
  getMyOfferHistory: { method: 'GET', path: '/CallbackLists/GetMyOfferHistory', query: ['take'] },
});

const E = callbackListsEndpoints;

type CallbackListsResult<T> = Promise<CallbackListsApiResult<T>>;

/** What the caller may do with ranking lists (offered, licensed, read-only, may view or manage). `GET /CallbackLists/GetAccess`. */
export const getCallbackListAccess = (ctx: ApiContext, options?: RequestOptions): CallbackListsResult<CallbackListAccessData> =>
  request<CallbackListsApiResult<CallbackListAccessData>>(ctx, E.getCallbackListAccess, {}, options);

/** The caller's own place, hours and ledger rows on each list they are on (the picklist). `GET /CallbackLists/GetMyLists`. */
export const getMyCallbackLists = (ctx: ApiContext, options?: RequestOptions): CallbackListsResult<MyCallbackPositionData[]> =>
  request<CallbackListsApiResult<MyCallbackPositionData[]>>(ctx, E.getMyCallbackLists, {}, options);

/** The caller's own past offers and forced hires with the list and charge each was made at, newest first. `GET /CallbackLists/GetMyOfferHistory`. */
export const getMyOfferHistory = (ctx: ApiContext, params: { take?: number } = {}, options?: RequestOptions): CallbackListsResult<MyOfferHistoryData[]> =>
  request<CallbackListsApiResult<MyOfferHistoryData[]>>(ctx, E.getMyOfferHistory, { params }, options);
