import type { AvailabilityAccessResultData, AvailabilityActionResultData, AvailabilityApiResult, AvailabilityWindowData, DeleteAvailabilityInput, TeamAvailabilityDayData } from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for Shifts SM4 availability and stand-by (Availability controller, free tier) the apps use: the caller's access, their
 * own windows (read, save, delete) and the supervisors' team view. Every route answers 404 while `Shifts.Availability` (or the Shifts
 * module) is off; writes answer HTTP 200 with `Status: "failure"` and the error in `Data` when refused. Labor classes, segment adjustments,
 * converting Staffing Schedules and a supervisor's edits of a member's windows are done on the web, so they are not listed here. The
 * contract test checks every entry against Swagger.
 */
export const availabilityEndpoints = defineEndpoints('availability', {
  getAvailabilityAccess: { method: 'GET', path: '/Availability/GetAvailabilityAccess' },
  getMyAvailability: { method: 'GET', path: '/Availability/GetMyAvailability', query: ['userId'] },
  saveAvailability: { method: 'POST', path: '/Availability/SaveAvailability', body: 'json' },
  deleteAvailability: { method: 'POST', path: '/Availability/DeleteAvailability', body: 'json' },
  getTeamAvailability: { method: 'GET', path: '/Availability/GetTeamAvailability', query: ['from', 'to', 'groupId'] },
});

const E = availabilityEndpoints;

type AvailabilityResult<T> = Promise<AvailabilityApiResult<T>>;

/** What the caller may do with availability (CanSupervise opens the team view). `GET /Availability/GetAvailabilityAccess`. */
export const getAvailabilityAccess = (ctx: ApiContext, options?: RequestOptions): AvailabilityResult<AvailabilityAccessResultData> =>
  request<AvailabilityApiResult<AvailabilityAccessResultData>>(ctx, E.getAvailabilityAccess, {}, options);

/** The caller's windows (weekly and one-off). `GET /Availability/GetMyAvailability`. */
export const getMyAvailability = (ctx: ApiContext, options?: RequestOptions): AvailabilityResult<AvailabilityWindowData[]> =>
  request<AvailabilityApiResult<AvailabilityWindowData[]>>(ctx, E.getMyAvailability, {}, options);

/** Adds (MemberAvailabilityId 0) or changes one of the caller's windows; refused with the error name in `Data`. `POST /Availability/SaveAvailability`. */
export const saveAvailability = (ctx: ApiContext, body: AvailabilityWindowData, options?: RequestOptions): AvailabilityResult<AvailabilityActionResultData> =>
  request<AvailabilityApiResult<AvailabilityActionResultData>>(ctx, E.saveAvailability, { body }, options);

/** Removes one of the caller's windows. `POST /Availability/DeleteAvailability`. */
export const deleteAvailability = (ctx: ApiContext, body: DeleteAvailabilityInput, options?: RequestOptions): AvailabilityResult<AvailabilityActionResultData> =>
  request<AvailabilityApiResult<AvailabilityActionResultData>>(ctx, E.deleteAvailability, { body }, options);

/**
 * Supervisors: each department-local day from..to (yyyy-MM-dd; default today and the next 13 days, at most 62 days) with the members
 * available, unavailable, preferring or on stand-by; 404 for a member who supervises no one. `GET /Availability/GetTeamAvailability`.
 */
export const getTeamAvailability = (ctx: ApiContext, params: { from?: string; to?: string; groupId?: number } = {}, options?: RequestOptions): AvailabilityResult<TeamAvailabilityDayData[]> =>
  request<AvailabilityApiResult<TeamAvailabilityDayData[]>>(ctx, E.getTeamAvailability, { params }, options);
