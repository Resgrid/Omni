import type { OverrideSeatInput, ReliefDayData, RotationAccessResultData, RotationActionResultData, RotationApiResult, RotationCrewData, ShiftDayPositionsData, ShiftRotationDetailData } from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for Shifts SM3 rotations and positions (Rotations controller, free tier) that the apps use: the caller's access, crews
 * on duty, a shift's rotation (its relief rules name their time-off type), a shift day's seats with move-up and backfill suggestions,
 * relief days, and a supervisor's seat override ("Seat anyway" in Block mode). Every route answers 404 while `Shifts.Rotations` is off.
 * Patterns, shift bindings, exceptions, relief rules, positions and role coverage are managed on the web, so their writes are not listed
 * here. The contract test checks every entry against Swagger.
 */
export const rotationsEndpoints = defineEndpoints('rotations', {
  getRotationAccess: { method: 'GET', path: '/Rotations/GetRotationAccess' },
  getRotationCrews: { method: 'GET', path: '/Rotations/GetCrews' },
  getShiftRotation: { method: 'GET', path: '/Rotations/GetShiftRotation', query: ['shiftId'] },
  getShiftDayPositions: { method: 'GET', path: '/Rotations/GetShiftDayPositions', query: ['shiftDayId', 'suggestions'] },
  getReliefDays: { method: 'GET', path: '/Rotations/GetReliefDays', query: ['from', 'to'] },
  overrideSeat: { method: 'POST', path: '/Rotations/OverrideSeat', body: 'json' },
  removeSeatOverride: { method: 'POST', path: '/Rotations/RemoveSeatOverride', query: ['shiftSeatOverrideId'] },
});

const E = rotationsEndpoints;

type RotationsResult<T> = Promise<RotationApiResult<T>>;

/** What the caller may do with rotations. `GET /Rotations/GetRotationAccess`. */
export const getRotationAccess = (ctx: ApiContext, options?: RequestOptions): RotationsResult<RotationAccessResultData> => request<RotationApiResult<RotationAccessResultData>>(ctx, E.getRotationAccess, {}, options);

/** Crews bound to shifts: whether each works today, is on duty now and its next work day. `GET /Rotations/GetCrews`. */
export const getRotationCrews = (ctx: ApiContext, options?: RequestOptions): RotationsResult<RotationCrewData[]> => request<RotationApiResult<RotationCrewData[]>>(ctx, E.getRotationCrews, {}, options);

/** A shift's rotation binding, exceptions and relief rules (each with its time-off type); 404 when the shift is not found. `GET /Rotations/GetShiftRotation`. */
export const getShiftRotation = (ctx: ApiContext, params: { shiftId: number }, options?: RequestOptions): RotationsResult<ShiftRotationDetailData> =>
  request<RotationApiResult<ShiftRotationDetailData>>(ctx, E.getShiftRotation, { params }, options);

/**
 * A shift day's seats and who fills them (acting, qualification warnings, overrides, members kept out, shortfall); with `suggestions`
 * true, move-up and backfill suggestions for each short seat too (read only). 404 when the day is not found.
 * `GET /Rotations/GetShiftDayPositions`.
 */
export const getShiftDayPositions = (ctx: ApiContext, params: { shiftDayId: number; suggestions?: boolean }, options?: RequestOptions): RotationsResult<ShiftDayPositionsData> =>
  request<RotationApiResult<ShiftDayPositionsData>>(ctx, E.getShiftDayPositions, { params }, options);

/** Relief days on department-local dates in [from, to] ("yyyy-MM-dd", at most 400 days apart; 400 otherwise). `GET /Rotations/GetReliefDays`. */
export const getReliefDays = (ctx: ApiContext, params: { from: string; to: string }, options?: RequestOptions): RotationsResult<ReliefDayData[]> =>
  request<RotationApiResult<ReliefDayData[]>>(ctx, E.getReliefDays, { params }, options);

/**
 * "Seat anyway": seats a member a Block-mode seat keeps out, on one shift day (Manage Rotations, or can manage the shift; audited). A
 * refusal is HTTP 200 with `Data.Success` false (`not_allowed`, `not_found`, `not_blocked`); `Data.Id` is the override id.
 * `POST /Rotations/OverrideSeat`.
 */
export const overrideSeat = (ctx: ApiContext, body: OverrideSeatInput, options?: RequestOptions): RotationsResult<RotationActionResultData> =>
  request<RotationApiResult<RotationActionResultData>>(ctx, E.overrideSeat, { body }, options);

/** Removes a seat override: the member is kept out again (audited). `POST /Rotations/RemoveSeatOverride?shiftSeatOverrideId=`. */
export const removeSeatOverride = (ctx: ApiContext, params: { shiftSeatOverrideId: number }, options?: RequestOptions): RotationsResult<RotationActionResultData> =>
  request<RotationApiResult<RotationActionResultData>>(ctx, E.removeSeatOverride, { params }, options);
