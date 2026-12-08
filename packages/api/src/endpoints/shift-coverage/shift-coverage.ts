import type { CoverageAccessResultData, CoverageAlertResultData, CoverageApiResult, CoverageLookAheadResultData } from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for the Shifts SM4 coverage look-ahead (Coverage controller, free tier, read only): what the caller may read, the needs
 * short on the shift days ahead and the open shortfall alerts. Every route answers 404 while `Shifts.Coverage` (or the Shifts module) is
 * off; the look-ahead and the alerts answer 403 for a member who supervises no shifts. The contract test checks every entry against Swagger.
 */
export const shiftCoverageEndpoints = defineEndpoints('shift-coverage', {
  getCoverageAccess: { method: 'GET', path: '/Coverage/GetCoverageAccess' },
  getCoverageLookAhead: { method: 'GET', path: '/Coverage/GetLookAhead', query: ['days', 'groupId'] },
  getCoverageOpenAlerts: { method: 'GET', path: '/Coverage/GetOpenAlerts', query: ['daysAhead'] },
});

const E = shiftCoverageEndpoints;

type CoverageResult<T> = Promise<CoverageApiResult<T>>;

/** What the caller may read of coverage (CanView: the member supervises shifts). `GET /Coverage/GetCoverageAccess`. */
export const getCoverageAccess = (ctx: ApiContext, options?: RequestOptions): CoverageResult<CoverageAccessResultData> => request<CoverageApiResult<CoverageAccessResultData>>(ctx, E.getCoverageAccess, {}, options);

/**
 * The needs short on shift days from today (department local) through today + days - 1 (1–31, default 14; 400 otherwise), optionally for
 * one group, with the open alerts in that range. `GET /Coverage/GetLookAhead`.
 */
export const getCoverageLookAhead = (ctx: ApiContext, params: { days?: number; groupId?: number } = {}, options?: RequestOptions): CoverageResult<CoverageLookAheadResultData> =>
  request<CoverageApiResult<CoverageLookAheadResultData>>(ctx, E.getCoverageLookAhead, { params }, options);

/** The open shortfall alerts from today through today + daysAhead (0–31, default 7) the caller may see. `GET /Coverage/GetOpenAlerts`. */
export const getCoverageOpenAlerts = (ctx: ApiContext, params: { daysAhead?: number } = {}, options?: RequestOptions): CoverageResult<CoverageAlertResultData[]> =>
  request<CoverageApiResult<CoverageAlertResultData[]>>(ctx, E.getCoverageOpenAlerts, { params }, options);
