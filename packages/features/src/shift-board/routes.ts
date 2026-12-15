import { routePathWithId } from '@resgrid/core/navigation/route-paths';

/** Shifts SM2 day board (Responder supervisors): a shift day's board, opened from the shift day screen. */
export const SHIFT_BOARD_ROUTE_PATTERNS = {
  day: '/shifts/day/[id]/board',
} as const;

export const shiftBoardRoutes = {
  /** A shift day's board; a refused id builds none (null, reported). */
  day: (shiftDayId: string | number): string | null => routePathWithId('shiftBoard.day', shiftDayId, (id) => `/shifts/day/${id}/board`),
} as const;
