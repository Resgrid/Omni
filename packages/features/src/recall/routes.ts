import { isNumericRouteId, routePathWithId, routePathWithQuery } from '@resgrid/core/navigation/route-paths';

/** The recall screen's tabs (`?tab=`): the member's open recalls, and the recalls a Start Recall holder runs. */
export type RecallTab = 'mine' | 'recalls';

/**
 * Shifts emergency recall (Responder, under the Shifts module: `/shifts/recall`, `/shifts/recall/new`, `/shifts/recall/[id]`). An `RC:{token}`
 * push opens the list with `?token=` (the recall it names is answered by token). Recall ids are positive integers.
 */
export const RECALL_ROUTE_PATTERNS = {
  list: '/shifts/recall',
  create: '/shifts/recall/new',
  console: '/shifts/recall/[id]',
} as const;

/** A recall answer token as Core sends it: 32 hex characters (lowercase on the wire; read case-insensitively). */
export const RECALL_TOKEN = /^[0-9a-f]{32}$/i;

export const recallRoutes = {
  /** My recalls (or the recalls tab), with the push's token when one opened it. */
  list: (tab?: RecallTab, token?: string): string | null =>
    routePathWithQuery('recall.list', RECALL_ROUTE_PATTERNS.list, { tab: tab === 'mine' ? undefined : tab, token: token && RECALL_TOKEN.test(token) ? token : undefined }),
  create: (): string => RECALL_ROUTE_PATTERNS.create,
  console: (recallId: number | string): string | null => routePathWithId('recall.console', recallId, (id) => `/shifts/recall/${id}`, isNumericRouteId),
} as const;

/** A route parameter as a recall id (first value, a positive integer), or null. */
export const readRecallParam = (value: string | string[] | null | undefined): number | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  return /^[1-9]\d{0,9}$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
};

/** A route parameter as a recall answer token (first value, 32 hex characters), or null. */
export const readRecallTokenParam = (value: string | string[] | null | undefined): string | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  return RECALL_TOKEN.test(raw) ? raw.toLowerCase() : null;
};
