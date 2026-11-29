import { routePathWithId } from '@resgrid/core/navigation/route-paths';
import { isSafeRouteId } from '@resgrid/core/utils/route-ids';

/** Workforce Pro shift logs (Responder `/shift-logs`, `/shift-logs/[id]`). Log ids are GUID strings; a refused id builds no path (null, reported). */
export const SHIFT_LOG_ROUTE_PATTERNS = {
  list: '/shift-logs',
  detail: '/shift-logs/[id]',
} as const;

export const shiftLogRoutes = {
  /** My crew's log: the current and recent logs of the member's crews. */
  list: (): string => '/shift-logs',
  detail: (logId: string): string | null => routePathWithId('shiftLogs.detail', logId, (id) => `/shift-logs/${id}`),
} as const;

/** A route parameter as a safe log id (first value, trimmed), or null. */
export const readShiftLogParam = (value: string | string[] | null | undefined): string | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  if (raw === '' || raw === 'undefined' || raw === 'null') return null;

  return isSafeRouteId(raw) ? raw : null;
};
