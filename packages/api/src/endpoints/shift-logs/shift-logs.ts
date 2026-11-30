import type {
  ShiftLogAnchorApiInput,
  ShiftLogAnchorView,
  ShiftLogCommandApiInput,
  ShiftLogDetail,
  ShiftLogDigestView,
  ShiftLogEntryApiInput,
  ShiftLogModuleAccess,
  ShiftLogsApiResult,
  ShiftLogSummary,
  ShiftLogSummaryApiInput,
} from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for Workforce Pro shift logs and handover (ShiftLogs controller, shifts plan §11.6). Never cached (Core sends
 * `Cache-Control: no-store`; a log's entries can be ADP-revealed). The contract test checks every entry against Swagger.
 */
export const shiftLogsEndpoints = defineEndpoints('shift-logs', {
  getShiftLogAccess: { method: 'GET', path: '/ShiftLogs/GetAccess' },
  getShiftLogs: { method: 'GET', path: '/ShiftLogs/GetLogs', query: ['anchorId', 'perAnchor'] },
  getShiftLog: { method: 'GET', path: '/ShiftLogs/GetLog/{id}' },
  getShiftLogDigest: { method: 'GET', path: '/ShiftLogs/GetDigest/{recordId}' },
  getShiftLogAnchors: { method: 'GET', path: '/ShiftLogs/GetAnchors' },
  saveShiftLogAnchor: { method: 'POST', path: '/ShiftLogs/SaveAnchor', body: 'json' },
  openCurrentShiftLog: { method: 'POST', path: '/ShiftLogs/OpenCurrent/{anchorId}' },
  addShiftLogEntry: { method: 'POST', path: '/ShiftLogs/AddEntry', body: 'json' },
  saveShiftLogSummary: { method: 'POST', path: '/ShiftLogs/SaveSummary', body: 'json' },
  signShiftLogHandover: { method: 'POST', path: '/ShiftLogs/SignHandover', body: 'json' },
  acknowledgeShiftLogHandover: { method: 'POST', path: '/ShiftLogs/AcknowledgeHandover', body: 'json' },
  finalizeShiftLog: { method: 'POST', path: '/ShiftLogs/Finalize', body: 'json' },
  reopenShiftLog: { method: 'POST', path: '/ShiftLogs/Reopen', body: 'json' },
});

const E = shiftLogsEndpoints;

type LogResult<T> = Promise<ShiftLogsApiResult<T>>;

/** What the member may do in the module (offered, writable or read-only after a lapse, seat, manager). Never 404s. `GET /ShiftLogs/GetAccess`. */
export const getShiftLogAccess = (ctx: ApiContext, options?: RequestOptions): LogResult<ShiftLogModuleAccess> => request<ShiftLogsApiResult<ShiftLogModuleAccess>>(ctx, E.getShiftLogAccess, {}, options);

/** The current and recent logs the member can see (their crews and groups), newest first. `GET /ShiftLogs/GetLogs`. */
export const getShiftLogs = (ctx: ApiContext, params: { anchorId?: string; perAnchor?: number } = {}, options?: RequestOptions): LogResult<ShiftLogSummary[]> =>
  request<ShiftLogsApiResult<ShiftLogSummary[]>>(ctx, E.getShiftLogs, { params }, options);

/** One log: header, crew, activity digest, entries, handover and the member's action flags. `GET /ShiftLogs/GetLog/{id}`. */
export const getShiftLog = (ctx: ApiContext, params: { id: string }, options?: RequestOptions): LogResult<ShiftLogDetail> => request<ShiftLogsApiResult<ShiftLogDetail>>(ctx, E.getShiftLog, { params }, options);

/** The activity digest of a shift-log record (live while open, frozen once finalized). `GET /ShiftLogs/GetDigest/{recordId}`. */
export const getShiftLogDigest = (ctx: ApiContext, params: { recordId: string }, options?: RequestOptions): LogResult<ShiftLogDigestView> =>
  request<ShiftLogsApiResult<ShiftLogDigestView>>(ctx, E.getShiftLogDigest, { params }, options);

/** The department's log schedule (anchors) the member can see. `GET /ShiftLogs/GetAnchors`. */
export const getShiftLogAnchors = (ctx: ApiContext, options?: RequestOptions): LogResult<ShiftLogAnchorView[]> => request<ShiftLogsApiResult<ShiftLogAnchorView[]>>(ctx, E.getShiftLogAnchors, {}, options);

/** Creates or edits an anchor (a seated department administrator). `POST /ShiftLogs/SaveAnchor`. */
export const saveShiftLogAnchor = (ctx: ApiContext, body: ShiftLogAnchorApiInput, options?: RequestOptions): LogResult<ShiftLogAnchorView> =>
  request<ShiftLogsApiResult<ShiftLogAnchorView>>(ctx, E.saveShiftLogAnchor, { body }, options);

/** Opens the anchor's current window by hand (a seated manager). `POST /ShiftLogs/OpenCurrent/{anchorId}`. */
export const openCurrentShiftLog = (ctx: ApiContext, params: { anchorId: string }, options?: RequestOptions): LogResult<ShiftLogDetail> =>
  request<ShiftLogsApiResult<ShiftLogDetail>>(ctx, E.openCurrentShiftLog, { params }, options);

/** Adds a timestamped entry (a crew member or a seated manager); answers the log. `POST /ShiftLogs/AddEntry`. */
export const addShiftLogEntry = (ctx: ApiContext, body: ShiftLogEntryApiInput, options?: RequestOptions): LogResult<ShiftLogDetail> =>
  request<ShiftLogsApiResult<ShiftLogDetail>>(ctx, E.addShiftLogEntry, { body }, options);

/** Saves the handover summary (before the sign-off). `POST /ShiftLogs/SaveSummary`. */
export const saveShiftLogSummary = (ctx: ApiContext, body: ShiftLogSummaryApiInput, options?: RequestOptions): LogResult<ShiftLogDetail> =>
  request<ShiftLogsApiResult<ShiftLogDetail>>(ctx, E.saveShiftLogSummary, { body }, options);

/** Signs the outgoing handover (L1 attest of the signed-in session; the crew lead or a seated manager). `POST /ShiftLogs/SignHandover`. */
export const signShiftLogHandover = (ctx: ApiContext, body: ShiftLogCommandApiInput, options?: RequestOptions): LogResult<ShiftLogDetail> =>
  request<ShiftLogsApiResult<ShiftLogDetail>>(ctx, E.signShiftLogHandover, { body }, options);

/** Acknowledges a signed handover (the next window's crew, or a seated manager). `POST /ShiftLogs/AcknowledgeHandover`. */
export const acknowledgeShiftLogHandover = (ctx: ApiContext, body: ShiftLogCommandApiInput, options?: RequestOptions): LogResult<ShiftLogDetail> =>
  request<ShiftLogsApiResult<ShiftLogDetail>>(ctx, E.acknowledgeShiftLogHandover, { body }, options);

/** Finalizes the log (a seated crew lead or manager): its digest is frozen into the record. `POST /ShiftLogs/Finalize`. */
export const finalizeShiftLog = (ctx: ApiContext, body: ShiftLogCommandApiInput, options?: RequestOptions): LogResult<ShiftLogDetail> =>
  request<ShiftLogsApiResult<ShiftLogDetail>>(ctx, E.finalizeShiftLog, { body }, options);

/** Reopens a finalized log as a Records amendment (a seated manager). `POST /ShiftLogs/Reopen`. */
export const reopenShiftLog = (ctx: ApiContext, body: ShiftLogCommandApiInput, options?: RequestOptions): LogResult<ShiftLogDetail> =>
  request<ShiftLogsApiResult<ShiftLogDetail>>(ctx, E.reopenShiftLog, { body }, options);
