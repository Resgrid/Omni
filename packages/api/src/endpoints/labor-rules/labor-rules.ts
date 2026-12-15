import type { CheckLaborRulesResultData, LaborRulesAccessResultData, LaborRulesApiResult } from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for Shifts SM4 labor rules (LaborRules controller, free tier) the apps use: the caller's access and a member's check
 * against a shift day before signing up. Every route answers 404 while `Shifts.LaborRules` (or the Shifts module) is off. Rule sets, packs,
 * activation, opt-outs and the overrides log are managed on the web. The Shifts sign-up, assignment and trade replies carry the findings
 * themselves (`ShiftActionResult`). The contract test checks every entry against Swagger.
 */
export const laborRulesEndpoints = defineEndpoints('labor-rules', {
  getLaborRulesAccess: { method: 'GET', path: '/LaborRules/GetLaborRulesAccess' },
  checkLaborRulesForShiftDay: { method: 'GET', path: '/LaborRules/CheckShiftDay', query: ['shiftDayId', 'userId'] },
});

const E = laborRulesEndpoints;

type LaborRulesResult<T> = Promise<LaborRulesApiResult<T>>;

/** What the caller may do with labor rules (Manage 148, Override 149). `GET /LaborRules/GetLaborRulesAccess`. */
export const getLaborRulesAccess = (ctx: ApiContext, options?: RequestOptions): LaborRulesResult<LaborRulesAccessResultData> =>
  request<LaborRulesApiResult<LaborRulesAccessResultData>>(ctx, E.getLaborRulesAccess, {}, options);

/**
 * A member's labor rule check against a shift day (sign-up for the caller, assignment for another member, which needs Manage or Override
 * Labor Rules): the findings, whether a reason is needed and whether the caller could override a Block. Records nothing; 404 when the day
 * is not found. `GET /LaborRules/CheckShiftDay`.
 */
export const checkLaborRulesForShiftDay = (ctx: ApiContext, params: { shiftDayId: number; userId?: string }, options?: RequestOptions): LaborRulesResult<CheckLaborRulesResultData> =>
  request<LaborRulesApiResult<CheckLaborRulesResultData>>(ctx, E.checkLaborRulesForShiftDay, { params }, options);
