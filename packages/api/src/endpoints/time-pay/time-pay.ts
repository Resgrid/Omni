import type {
  CompElectionApiInput,
  FindingOverrideApiInput,
  PunchApiInput,
  TimecardCommandApiInput,
  TimecardPeriodApiInput,
  TimeEntryApiInput,
  TimeEntryExcludeApiInput,
  TimePayApiResult,
  WorkforceAccrualLedgerView,
  WorkforcePayModuleAccess,
  WorkforcePunchStatus,
  WorkforceTimecardBoardView,
  WorkforceTimecardDetailView,
  WorkforceTimePunch,
} from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for Workforce Pro SM7 time and pay (TimePay controller, shifts plan §14): the access, the member's timecard and a card
 * in the caller's scope, the period board, line changes, sign-off and approval, finding overrides, the time clock and its corrections, and
 * leave balances. Lock, payroll export, the labor cost report and pay setup stay on the web, so they are not listed here. Never cached
 * (Core sends `Cache-Control: no-store`; notes and money are ADP-revealed). Errors are ProblemDetails `time_pay_<Code>`. The contract test
 * checks every entry against Swagger.
 */
export const timePayEndpoints = defineEndpoints('time-pay', {
  getTimePayAccess: { method: 'GET', path: '/TimePay/GetAccess' },
  getMyTimecard: { method: 'GET', path: '/TimePay/GetMyTimecard', query: ['date'] },
  getTimecard: { method: 'GET', path: '/TimePay/GetTimecard/{id}' },
  getTimecardBoard: { method: 'GET', path: '/TimePay/GetBoard', query: ['payCalendarId', 'date'] },
  generateTimecards: { method: 'POST', path: '/TimePay/GenerateTimecards', body: 'json' },
  refreshTimecard: { method: 'POST', path: '/TimePay/RefreshTimecard/{id}' },
  saveTimeEntry: { method: 'POST', path: '/TimePay/SaveEntry', body: 'json' },
  excludeTimeEntry: { method: 'POST', path: '/TimePay/ExcludeEntry', body: 'json' },
  setCompElection: { method: 'POST', path: '/TimePay/SetCompElection', body: 'json' },
  overrideFinding: { method: 'POST', path: '/TimePay/OverrideFinding', body: 'json' },
  submitTimecard: { method: 'POST', path: '/TimePay/SubmitTimecard', body: 'json' },
  approveTimecard: { method: 'POST', path: '/TimePay/ApproveTimecard', body: 'json' },
  returnTimecard: { method: 'POST', path: '/TimePay/ReturnTimecard', body: 'json' },
  getPunchStatus: { method: 'GET', path: '/TimePay/GetPunchStatus' },
  punch: { method: 'POST', path: '/TimePay/Punch', body: 'json' },
  getPunches: { method: 'GET', path: '/TimePay/GetPunches', query: ['from', 'to', 'userId'] },
  getTimePayBalances: { method: 'GET', path: '/TimePay/GetBalances', query: ['userId', 'bankId'] },
});

const E = timePayEndpoints;

type TimePayResult<T> = Promise<TimePayApiResult<T>>;

type TimecardResult = TimePayResult<WorkforceTimecardDetailView>;

/** What the member may see and do (every flag false while the module is off: GetAccess never answers 404). `GET /TimePay/GetAccess`. */
export const getTimePayAccess = (ctx: ApiContext, options?: RequestOptions): TimePayResult<WorkforcePayModuleAccess> => request<TimePayApiResult<WorkforcePayModuleAccess>>(ctx, E.getTimePayAccess, {}, options);

/** The member's own card for the period containing `date` (department local yyyy-MM-dd; today when empty), built on first open. `GET /TimePay/GetMyTimecard`. */
export const getMyTimecard = (ctx: ApiContext, params: { date?: string } = {}, options?: RequestOptions): TimecardResult =>
  request<TimePayApiResult<WorkforceTimecardDetailView>>(ctx, E.getMyTimecard, { params }, options);

/** A card in the caller's scope with its lines, findings, history and the caller's action flags. `GET /TimePay/GetTimecard/{id}`. */
export const getTimecard = (ctx: ApiContext, params: { id: string }, options?: RequestOptions): TimecardResult => request<TimePayApiResult<WorkforceTimecardDetailView>>(ctx, E.getTimecard, { params }, options);

/** The period board: every seated member in the caller's scope with hours, findings and state. `GET /TimePay/GetBoard`. */
export const getTimecardBoard = (ctx: ApiContext, params: { payCalendarId?: string; date?: string } = {}, options?: RequestOptions): TimePayResult<WorkforceTimecardBoardView> =>
  request<TimePayApiResult<WorkforceTimecardBoardView>>(ctx, E.getTimecardBoard, { params }, options);

/** Builds (or rebuilds while open) every seated member's card for the period; the number built. `POST /TimePay/GenerateTimecards`. */
export const generateTimecards = (ctx: ApiContext, body: TimecardPeriodApiInput, options?: RequestOptions): TimePayResult<number> => request<TimePayApiResult<number>>(ctx, E.generateTimecards, { body }, options);

/** Rebuilds an open card from the roster, approved time off and punches. `POST /TimePay/RefreshTimecard/{id}`. */
export const refreshTimecard = (ctx: ApiContext, params: { id: string }, options?: RequestOptions): TimecardResult => request<TimePayApiResult<WorkforceTimecardDetailView>>(ctx, E.refreshTimecard, { params }, options);

/** Adds or changes a manual line (callback, holdover, stipend, training, call response, adjustment). `POST /TimePay/SaveEntry`. */
export const saveTimeEntry = (ctx: ApiContext, body: TimeEntryApiInput, options?: RequestOptions): TimecardResult => request<TimePayApiResult<WorkforceTimecardDetailView>>(ctx, E.saveTimeEntry, { body }, options);

/** Takes a line off an open card (a reason required) or puts it back. `POST /TimePay/ExcludeEntry`. */
export const excludeTimeEntry = (ctx: ApiContext, body: TimeEntryExcludeApiInput, options?: RequestOptions): TimecardResult =>
  request<TimePayApiResult<WorkforceTimecardDetailView>>(ctx, E.excludeTimeEntry, { body }, options);

/** The overtime hours taken as comp time (409 CompTimeUnavailable when the rule set has none). `POST /TimePay/SetCompElection`. */
export const setCompElection = (ctx: ApiContext, body: CompElectionApiInput, options?: RequestOptions): TimecardResult => request<TimePayApiResult<WorkforceTimecardDetailView>>(ctx, E.setCompElection, { body }, options);

/** A supervisor overrides a finding with a reason. `POST /TimePay/OverrideFinding`. */
export const overrideFinding = (ctx: ApiContext, body: FindingOverrideApiInput, options?: RequestOptions): TimecardResult =>
  request<TimePayApiResult<WorkforceTimecardDetailView>>(ctx, E.overrideFinding, { body }, options);

/** The member signs their own card at the Revision read (stale → 409 Conflict). `POST /TimePay/SubmitTimecard`. */
export const submitTimecard = (ctx: ApiContext, body: TimecardCommandApiInput, options?: RequestOptions): TimecardResult =>
  request<TimePayApiResult<WorkforceTimecardDetailView>>(ctx, E.submitTimecard, { body }, options);

/** A supervisor approves a card at the Revision read. `POST /TimePay/ApproveTimecard`. */
export const approveTimecard = (ctx: ApiContext, body: TimecardCommandApiInput, options?: RequestOptions): TimecardResult =>
  request<TimePayApiResult<WorkforceTimecardDetailView>>(ctx, E.approveTimecard, { body }, options);

/** A supervisor returns a card to the member with a reason. `POST /TimePay/ReturnTimecard`. */
export const returnTimecard = (ctx: ApiContext, body: TimecardCommandApiInput, options?: RequestOptions): TimecardResult =>
  request<TimePayApiResult<WorkforceTimecardDetailView>>(ctx, E.returnTimecard, { body }, options);

/** The member's clock state and today's punches. `GET /TimePay/GetPunchStatus`. */
export const getPunchStatus = (ctx: ApiContext, options?: RequestOptions): TimePayResult<WorkforcePunchStatus> => request<TimePayApiResult<WorkforcePunchStatus>>(ctx, E.getPunchStatus, {}, options);

/** Clocks the member in or out (server time), or records a supervisor's correction; answers the punched member's clock. `POST /TimePay/Punch`. */
export const punch = (ctx: ApiContext, body: PunchApiInput, options?: RequestOptions): TimePayResult<WorkforcePunchStatus> => request<TimePayApiResult<WorkforcePunchStatus>>(ctx, E.punch, { body }, options);

/** A member's punches between two department-local dates (at most 62 days), every row including replaced and voided ones. `GET /TimePay/GetPunches`. */
export const getPunches = (ctx: ApiContext, params: { from: string; to: string; userId?: string }, options?: RequestOptions): TimePayResult<WorkforceTimePunch[]> =>
  request<TimePayApiResult<WorkforceTimePunch[]>>(ctx, E.getPunches, { params }, options);

/** A member's leave and comp-time balances, and one bank's ledger when `bankId` is given. `GET /TimePay/GetBalances`. */
export const getTimePayBalances = (ctx: ApiContext, params: { userId?: string; bankId?: string } = {}, options?: RequestOptions): TimePayResult<WorkforceAccrualLedgerView> =>
  request<TimePayApiResult<WorkforceAccrualLedgerView>>(ctx, E.getTimePayBalances, { params }, options);
