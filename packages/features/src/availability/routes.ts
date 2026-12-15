import { isNumericRouteId, routePathWithId, routePathWithQuery } from '@resgrid/core/navigation/route-paths';

/** The availability screen's tabs (`?tab=`): my windows and stand-by, and the supervisors' team view. */
export type AvailabilityTab = 'mine' | 'team';

/**
 * Shifts availability (Responder, under the Shifts module: `/shifts/availability`, `/shifts/availability/new`,
 * `/shifts/availability/[id]`). Window ids are positive integers; one that is not builds no path (null, reported).
 */
export const AVAILABILITY_ROUTE_PATTERNS = {
  list: '/shifts/availability',
  create: '/shifts/availability/new',
  edit: '/shifts/availability/[id]',
} as const;

export const availabilityRoutes = {
  /** My availability without `?tab=`. */
  list: (tab?: AvailabilityTab): string | null => routePathWithQuery('availability.list', '/shifts/availability', { tab: tab === 'mine' ? undefined : tab }),
  create: (): string => '/shifts/availability/new',
  edit: (windowId: number | string): string | null => routePathWithId('availability.edit', windowId, (id) => `/shifts/availability/${id}`, isNumericRouteId),
} as const;

/** A route parameter as a window id (first value, a positive integer), or null. */
export const readAvailabilityParam = (value: string | string[] | null | undefined): number | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  return /^[1-9]\d{0,9}$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
};
