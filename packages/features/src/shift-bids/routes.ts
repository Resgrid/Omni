import { routePathWithId } from '@resgrid/core/navigation/route-paths';
import { isSafeRouteId } from '@resgrid/core/utils/route-ids';

/**
 * Workforce Pro bids, the member's side (Responder `/shift-bids`, `/shift-bids/[id]`; the `BT:{roundId}` push opens the second). Round ids
 * are GUID strings; a refused id builds no path (null, reported).
 */
export const SHIFT_BID_ROUTE_PATTERNS = {
  list: '/shift-bids',
  turn: '/shift-bids/[id]',
} as const;

export const shiftBidRoutes = {
  /** My bid rounds. */
  list: (): string => SHIFT_BID_ROUTE_PATTERNS.list,
  /** One round's turn: my place, who bids now, my picks, and on my turn what is left to pick. */
  turn: (roundId: string): string | null => routePathWithId('shift-bids.turn', roundId, (id) => `/shift-bids/${id}`),
} as const;

/** A route parameter as a safe round id (first value, trimmed, lowercased as Core sends it), or null. */
export const readBidRoundParam = (value: string | string[] | null | undefined): string | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  if (raw === '' || raw === 'undefined' || raw === 'null') return null;

  return isSafeRouteId(raw) ? raw.toLowerCase() : null;
};
