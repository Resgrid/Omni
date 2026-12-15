import { isNumericRouteId, routePathWithId, routePathWithQuery } from '@resgrid/core/navigation/route-paths';

/** The time-off screen's tabs (`?tab=`): my requests, who is off, and the approval queue. */
export type TimeOffTab = 'mine' | 'off' | 'approvals';

/**
 * Shifts time off (Responder, under the Shifts module: `/shifts/time-off`, `/shifts/time-off/new`, `/shifts/time-off/[id]`).
 * Request ids are positive integers; one that is not builds no path (null, reported).
 */
export const TIME_OFF_ROUTE_PATTERNS = {
  list: '/shifts/time-off',
  create: '/shifts/time-off/new',
  detail: '/shifts/time-off/[id]',
} as const;

export const timeOffRoutes = {
  /** My time off without `?tab=`. */
  list: (tab?: TimeOffTab): string | null => routePathWithQuery('timeOff.list', '/shifts/time-off', { tab: tab === 'mine' ? undefined : tab }),
  create: (): string => '/shifts/time-off/new',
  detail: (requestId: number | string): string | null => routePathWithId('timeOff.detail', requestId, (id) => `/shifts/time-off/${id}`, isNumericRouteId),
} as const;

/** A route parameter as a request id (first value, a positive integer), or null. */
export const readTimeOffParam = (value: string | string[] | null | undefined): number | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  return /^[1-9]\d{0,9}$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
};
