import { isNumericRouteId, routePathWithId } from '@resgrid/core/navigation/route-paths';

/**
 * Workforce Pro Hiring Assistant ranking lists, the member's own side (Responder, under the Shifts module: `/shifts/callback-lists`,
 * `/shifts/callback-lists/[id]`). List ids are positive integers; one that is not builds no path.
 */
export const CALLBACK_LIST_ROUTE_PATTERNS = {
  list: '/shifts/callback-lists',
  detail: '/shifts/callback-lists/[id]',
} as const;

export const callbackListRoutes = {
  /** My place on each list, with my offer history. */
  list: (): string => CALLBACK_LIST_ROUTE_PATTERNS.list,
  /** One list's own charge history (the member's rows only). */
  detail: (callbackListId: number | string): string | null => routePathWithId('callbackLists.detail', callbackListId, (id) => `/shifts/callback-lists/${id}`, isNumericRouteId),
} as const;

/** A route parameter as a list id (first value, a positive integer), or null. */
export const readCallbackListParam = (value: string | string[] | null | undefined): number | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  return /^[1-9]\d{0,9}$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
};
