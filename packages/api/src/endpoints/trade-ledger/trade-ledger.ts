import type { DepartmentTradeLedger, ForgiveTradeHoursInput, MemberTradeLedger, TradeLedgerAccess, TradeLedgerActionData, TradeLedgerApiResult, TradeRules } from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for the Shifts SM4 trade ledger (ShiftTradeLedger controller, free tier): the caller's access, their own ledger, a
 * member's ledger and the department ledger for managers, and forgiving hours owed. Every route answers 404 while `Shifts.TradeLedger` is
 * off. Adjustments, reversals and the rules editor stay on the web, so they are not listed here. A refused write answers HTTP 200 with
 * `Status` "Failure" and `Data.Success` false (`Data.Error` is the code). The contract test checks every entry against Swagger.
 */
export const tradeLedgerEndpoints = defineEndpoints('trade-ledger', {
  getTradeLedgerAccess: { method: 'GET', path: '/ShiftTradeLedger/GetTradeLedgerAccess' },
  getMyTradeLedger: { method: 'GET', path: '/ShiftTradeLedger/GetMyTradeLedger' },
  getMemberTradeLedger: { method: 'GET', path: '/ShiftTradeLedger/GetMemberTradeLedger', query: ['userId'] },
  getDepartmentTradeLedger: { method: 'GET', path: '/ShiftTradeLedger/GetDepartmentTradeLedger' },
  getTradeRules: { method: 'GET', path: '/ShiftTradeLedger/GetTradeRules' },
  forgiveTradeHours: { method: 'POST', path: '/ShiftTradeLedger/ForgiveTradeHours', body: 'json' },
});

const E = tradeLedgerEndpoints;

type LedgerResult<T> = Promise<TradeLedgerApiResult<T>>;

/** What the caller may do with the trade ledger. `GET /ShiftTradeLedger/GetTradeLedgerAccess`. */
export const getTradeLedgerAccess = (ctx: ApiContext, options?: RequestOptions): LedgerResult<TradeLedgerAccess> => request<TradeLedgerApiResult<TradeLedgerAccess>>(ctx, E.getTradeLedgerAccess, {}, options);

/** The caller's own ledger: totals, balances with each member, debts both ways, history and the rules. `GET /ShiftTradeLedger/GetMyTradeLedger`. */
export const getMyTradeLedger = (ctx: ApiContext, options?: RequestOptions): LedgerResult<MemberTradeLedger> => request<TradeLedgerApiResult<MemberTradeLedger>>(ctx, E.getMyTradeLedger, {}, options);

/** A member's ledger for a manager (404 when the member is not in the manager's scope). `GET /ShiftTradeLedger/GetMemberTradeLedger`. */
export const getMemberTradeLedger = (ctx: ApiContext, params: { userId: string }, options?: RequestOptions): LedgerResult<MemberTradeLedger> =>
  request<TradeLedgerApiResult<MemberTradeLedger>>(ctx, E.getMemberTradeLedger, { params }, options);

/** Every member's totals and the debts still owed (managers). `GET /ShiftTradeLedger/GetDepartmentTradeLedger`. */
export const getDepartmentTradeLedger = (ctx: ApiContext, options?: RequestOptions): LedgerResult<DepartmentTradeLedger> =>
  request<TradeLedgerApiResult<DepartmentTradeLedger>>(ctx, E.getDepartmentTradeLedger, {}, options);

/** The department's trade rules, readable by every member. `GET /ShiftTradeLedger/GetTradeRules`. */
export const getTradeRules = (ctx: ApiContext, options?: RequestOptions): LedgerResult<TradeRules> => request<TradeLedgerApiResult<TradeRules>>(ctx, E.getTradeRules, {}, options);

/** Forgives hours still owed on a debt (all of them when `Hours` is null): the member owed, or a manager for them. `POST /ShiftTradeLedger/ForgiveTradeHours`. */
export const forgiveTradeHours = (ctx: ApiContext, body: ForgiveTradeHoursInput, options?: RequestOptions): LedgerResult<TradeLedgerActionData> =>
  request<TradeLedgerApiResult<TradeLedgerActionData>>(ctx, E.forgiveTradeHours, { body }, options);
