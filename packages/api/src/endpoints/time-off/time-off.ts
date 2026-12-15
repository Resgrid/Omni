import type {
  CancelTimeOffInput,
  DecideTimeOffInput,
  EndTimeOffEarlyInput,
  TimeOffActionResultData,
  TimeOffApiResult,
  TimeOffApprovalQueueResultData,
  TimeOffEmployeeOffResultData,
  TimeOffPreviewResultData,
  TimeOffRequestDetailResultData,
  TimeOffRequestInput,
  TimeOffRequestResultData,
  TimeOffTypeResultData,
} from '@resgrid/models';

import { type ApiContext, type BinaryResponse, defineEndpoints, request, requestBinary, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for Shifts SM4 time off (TimeOff controller). Every action answers 404 while the department's Shifts.TimeOff
 * flag is off; GetTimeOffRequest also 404s a request the caller may not see. Writes answer HTTP 200 with `Status: "failure"` and
 * the refusal in `Data` when refused. Nothing is cached: the rows carry private types (D14) and change with every decision. The
 * contract test checks every entry against Swagger.
 */
export const timeOffEndpoints = defineEndpoints('time-off', {
  getTimeOffTypes: { method: 'GET', path: '/TimeOff/GetTimeOffTypes' },
  getMyTimeOff: { method: 'GET', path: '/TimeOff/GetMyTimeOff', query: ['from', 'to'] },
  previewTimeOff: { method: 'POST', path: '/TimeOff/PreviewTimeOff', body: 'json' },
  submitTimeOff: { method: 'POST', path: '/TimeOff/SubmitTimeOff', body: 'json' },
  attachTimeOffFile: { method: 'POST', path: '/TimeOff/AttachTimeOffFile', body: 'multipart' },
  cancelTimeOff: { method: 'POST', path: '/TimeOff/CancelTimeOff', body: 'json' },
  endTimeOffEarly: { method: 'POST', path: '/TimeOff/EndTimeOffEarly', body: 'json' },
  getTimeOffRequest: { method: 'GET', path: '/TimeOff/GetTimeOffRequest', query: ['id'] },
  getTimeOffFile: { method: 'GET', path: '/TimeOff/GetTimeOffFile', query: ['id'], responseType: 'arraybuffer' },
  getTimeOffApprovalQueue: { method: 'GET', path: '/TimeOff/GetTimeOffApprovalQueue' },
  decideTimeOff: { method: 'POST', path: '/TimeOff/DecideTimeOff', body: 'json' },
  getEmployeesOff: { method: 'GET', path: '/TimeOff/GetEmployeesOff', query: ['from', 'to'] },
});

const E = timeOffEndpoints;

type TimeOffResult<T> = Promise<TimeOffApiResult<T>>;

/** The department's active types in display order (Vacation, Sick and Personal are seeded on the first call). `GET /TimeOff/GetTimeOffTypes`. */
export const getTimeOffTypes = (ctx: ApiContext, options?: RequestOptions): TimeOffResult<TimeOffTypeResultData[]> => request<TimeOffApiResult<TimeOffTypeResultData[]>>(ctx, E.getTimeOffTypes, {}, options);

/** The caller's own requests overlapping the local dates (yyyy-MM-dd, default 90 days back to a year ahead), newest first. `GET /TimeOff/GetMyTimeOff`. */
export const getMyTimeOff = (ctx: ApiContext, params: { from?: string; to?: string } = {}, options?: RequestOptions): TimeOffResult<TimeOffRequestResultData[]> =>
  request<TimeOffApiResult<TimeOffRequestResultData[]>>(ctx, E.getMyTimeOff, { params }, options);

/** What a request would do without saving it: the refusal, hours, rostered days, full dates, places left, auto-approve or chain. `POST /TimeOff/PreviewTimeOff`. */
export const previewTimeOff = (ctx: ApiContext, body: TimeOffRequestInput, options?: RequestOptions): TimeOffResult<TimeOffPreviewResultData> =>
  request<TimeOffApiResult<TimeOffPreviewResultData>>(ctx, E.previewTimeOff, { body }, options);

/** Sends the request: approved at once (auto-approve) or Pending for the approvers; refused with the reason (SlotsFull lists the dates). `POST /TimeOff/SubmitTimeOff`. */
export const submitTimeOff = (ctx: ApiContext, body: TimeOffRequestInput, options?: RequestOptions): TimeOffResult<TimeOffActionResultData> =>
  request<TimeOffApiResult<TimeOffActionResultData>>(ctx, E.submitTimeOff, { body }, options);

/** Attaches a document (at most 5 MB) to a pending or approved request: multipart `TimeOffRequestId` and `file`. `POST /TimeOff/AttachTimeOffFile`. */
export const attachTimeOffFile = (ctx: ApiContext, body: FormData, options?: RequestOptions): TimeOffResult<TimeOffActionResultData> =>
  request<TimeOffApiResult<TimeOffActionResultData>>(ctx, E.attachTimeOffFile, { body }, options);

/** Withdraws a pending request or cancels approved time off; `Note` is private. `POST /TimeOff/CancelTimeOff`. */
export const cancelTimeOff = (ctx: ApiContext, body: CancelTimeOffInput, options?: RequestOptions): TimeOffResult<TimeOffActionResultData> =>
  request<TimeOffApiResult<TimeOffActionResultData>>(ctx, E.cancelTimeOff, { body }, options);

/** Ends running approved time off now (the member came back). `POST /TimeOff/EndTimeOffEarly`. */
export const endTimeOffEarly = (ctx: ApiContext, body: EndTimeOffEarlyInput, options?: RequestOptions): TimeOffResult<TimeOffActionResultData> =>
  request<TimeOffApiResult<TimeOffActionResultData>>(ctx, E.endTimeOffEarly, { body }, options);

/** One request as the caller may see it, with history, documents and what the caller may do; 404 when not visible. `GET /TimeOff/GetTimeOffRequest`. */
export const getTimeOffRequest = (ctx: ApiContext, params: { id: number | string }, options?: RequestOptions): TimeOffResult<TimeOffRequestDetailResultData> =>
  request<TimeOffApiResult<TimeOffRequestDetailResultData>>(ctx, E.getTimeOffRequest, { params }, options);

/** A request's document (for a caller who sees its details); 404 otherwise. `GET /TimeOff/GetTimeOffFile`. */
export const getTimeOffFile = (ctx: ApiContext, params: { id: number | string }, options?: RequestOptions): Promise<BinaryResponse> => requestBinary(ctx, E.getTimeOffFile, { params }, options);

/** Pending requests the caller may decide (an approver of the member's policy or a backup approver), oldest first. `GET /TimeOff/GetTimeOffApprovalQueue`. */
export const getTimeOffApprovalQueue = (ctx: ApiContext, options?: RequestOptions): TimeOffResult<TimeOffApprovalQueueResultData[]> =>
  request<TimeOffApiResult<TimeOffApprovalQueueResultData[]>>(ctx, E.getTimeOffApprovalQueue, {}, options);

/** Approves or denies a pending request (outside the approver chain is audited); `Note` is private. `POST /TimeOff/DecideTimeOff`. */
export const decideTimeOff = (ctx: ApiContext, body: DecideTimeOffInput, options?: RequestOptions): TimeOffResult<TimeOffActionResultData> =>
  request<TimeOffApiResult<TimeOffActionResultData>>(ctx, E.decideTimeOff, { body }, options);

/** Who is off between the local dates (inclusive, at most 93 days; default today and the 13 days after). `GET /TimeOff/GetEmployeesOff`. */
export const getEmployeesOff = (ctx: ApiContext, params: { from?: string; to?: string } = {}, options?: RequestOptions): TimeOffResult<TimeOffEmployeeOffResultData[]> =>
  request<TimeOffApiResult<TimeOffEmployeeOffResultData[]>>(ctx, E.getEmployeesOff, { params }, options);
