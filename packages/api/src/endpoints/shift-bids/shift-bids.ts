import type { BidderView, BidPickApiInput, BidPickResult, BidRoundSummaryView, BidTurnApiInput, BidTurnView, ShiftBidModuleAccess, ShiftBidsApiResult } from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for Workforce Pro SM8 bids, the member's side (ShiftBids controller, shifts plan §4.16): the access, the rounds the
 * member bids in, one round's turn view, a pick and finishing a turn. Any member placed in a round bids; no seat or permission is needed.
 * Setting up and running rounds and the seniority list stay on the web, so their endpoints are not listed here. Never cached (Core sends
 * `Cache-Control: no-store`; a turn moves on by the minute). Errors are ProblemDetails `shift_bids_<Code>` (SlotsFull adds `fullDays`).
 * The contract test checks every entry against Swagger.
 */
export const shiftBidsEndpoints = defineEndpoints('shift-bids', {
  getShiftBidAccess: { method: 'GET', path: '/ShiftBids/GetAccess' },
  getMyBidRounds: { method: 'GET', path: '/ShiftBids/GetMyRounds' },
  getBidTurn: { method: 'GET', path: '/ShiftBids/GetTurn/{roundId}' },
  pickShiftBid: { method: 'POST', path: '/ShiftBids/Pick', body: 'json' },
  finishBidTurn: { method: 'POST', path: '/ShiftBids/FinishTurn', body: 'json' },
});

const E = shiftBidsEndpoints;

type ShiftBidsResult<T> = Promise<ShiftBidsApiResult<T>>;

/** What the member may see and do (every flag false while the module is off: GetAccess never answers 404). `GET /ShiftBids/GetAccess`. */
export const getShiftBidAccess = (ctx: ApiContext, options?: RequestOptions): ShiftBidsResult<ShiftBidModuleAccess> => request<ShiftBidsApiResult<ShiftBidModuleAccess>>(ctx, E.getShiftBidAccess, {}, options);

/** The rounds the member was placed in, their turn first, with their place and state. `GET /ShiftBids/GetMyRounds`. */
export const getMyBidRounds = (ctx: ApiContext, options?: RequestOptions): ShiftBidsResult<BidRoundSummaryView[]> => request<ShiftBidsApiResult<BidRoundSummaryView[]>>(ctx, E.getMyBidRounds, {}, options);

/** The member's view of one round: their place, who bids now, their picks and what is open (404 NotFound when they are not in it). `GET /ShiftBids/GetTurn/{roundId}`. */
export const getBidTurn = (ctx: ApiContext, params: { roundId: string }, options?: RequestOptions): ShiftBidsResult<BidTurnView> => request<ShiftBidsApiResult<BidTurnView>>(ctx, E.getBidTurn, { params }, options);

/** Records a pick on the member's turn (a date range or an option), idempotent by `RequestId`. `POST /ShiftBids/Pick`. */
export const pickShiftBid = (ctx: ApiContext, body: BidPickApiInput, options?: RequestOptions): ShiftBidsResult<BidPickResult> => request<ShiftBidsApiResult<BidPickResult>>(ctx, E.pickShiftBid, { body }, options);

/** Ends the member's turn with picks left (a pass); the next bidder's turn starts. `POST /ShiftBids/FinishTurn`. */
export const finishBidTurn = (ctx: ApiContext, body: BidTurnApiInput, options?: RequestOptions): ShiftBidsResult<BidderView> => request<ShiftBidsApiResult<BidderView>>(ctx, E.finishBidTurn, { body }, options);
