import type { ShiftBoardActionResult, ShiftBoardAssignInput, ShiftBoardMoveInput, ShiftBoardRemoveInput, ShiftBoardResult } from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for the Shifts SM2 roster board (ShiftBoard controller; Shift_View, writes inside the caller's shift management scope,
 * behind `Shifts.Workspace`). The apps read one shift day and assign, move or remove a member on it, for this day only or from this day on.
 * Refusals answer HTTP 200 with `Status: "Failure"` and an `ErrorCode`. The contract test checks every entry against Swagger.
 */
export const shiftBoardEndpoints = defineEndpoints('shift-board', {
  getShiftBoard: { method: 'GET', path: '/ShiftBoard/GetBoard', query: ['start', 'end', 'shiftId', 'groupId'] },
  getShiftBoardDay: { method: 'GET', path: '/ShiftBoard/GetBoardDay', query: ['shiftDayId'] },
  assignBoardMember: { method: 'POST', path: '/ShiftBoard/AssignMember', body: 'json' },
  moveBoardMember: { method: 'POST', path: '/ShiftBoard/MoveMember', body: 'json' },
  removeBoardMember: { method: 'POST', path: '/ShiftBoard/RemoveMember', body: 'json' },
});

const E = shiftBoardEndpoints;

/** The board for department-local dates (end inclusive, at most 31 days; default today and the next 6). `GET /ShiftBoard/GetBoard`. */
export const getShiftBoard = (ctx: ApiContext, params: { start?: string; end?: string; shiftId?: number; groupId?: number } = {}, options?: RequestOptions): Promise<ShiftBoardResult> =>
  request<ShiftBoardResult>(ctx, E.getShiftBoard, { params }, options);

/** One shift day on the board with its shift, the pool and the checks (certifications, conflicts). `GET /ShiftBoard/GetBoardDay`. */
export const getShiftBoardDay = (ctx: ApiContext, params: { shiftDayId: number }, options?: RequestOptions): Promise<ShiftBoardResult> => request<ShiftBoardResult>(ctx, E.getShiftBoardDay, { params }, options);

/** Puts a member on a shift day (in a group), for that day only or from that day on. `POST /ShiftBoard/AssignMember`. */
export const assignBoardMember = (ctx: ApiContext, body: ShiftBoardAssignInput, options?: RequestOptions): Promise<ShiftBoardActionResult> => request<ShiftBoardActionResult>(ctx, E.assignBoardMember, { body }, options);

/** Moves a member from one group to another on the same shift day. `POST /ShiftBoard/MoveMember`. */
export const moveBoardMember = (ctx: ApiContext, body: ShiftBoardMoveInput, options?: RequestOptions): Promise<ShiftBoardActionResult> => request<ShiftBoardActionResult>(ctx, E.moveBoardMember, { body }, options);

/** Takes a member off a shift day, for that day only or from that day on. `POST /ShiftBoard/RemoveMember`. */
export const removeBoardMember = (ctx: ApiContext, body: ShiftBoardRemoveInput, options?: RequestOptions): Promise<ShiftBoardActionResult> => request<ShiftBoardActionResult>(ctx, E.removeBoardMember, { body }, options);
