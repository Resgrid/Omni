import { routePathWithId, routePathWithQuery } from '@resgrid/core/navigation/route-paths';
import { isSafeRouteId } from '@resgrid/core/utils/route-ids';

import type { TradeLedgerTab } from './lib/trade-ledger-format';

/**
 * Shifts trade ledger (Responder, under the Shifts module: `/shifts/trade-ledger`, `/shifts/trade-ledger/member/[id]`). A member id is a
 * user id (GUID string); one that is not safe in a path builds none (null, reported).
 */
export const TRADE_LEDGER_ROUTE_PATTERNS = {
  list: '/shifts/trade-ledger',
  member: '/shifts/trade-ledger/member/[id]',
} as const;

export const tradeLedgerRoutes = {
  /** My ledger without `?tab=`; the department ledger by name. */
  list: (tab?: TradeLedgerTab): string | null => routePathWithQuery('tradeLedger.list', '/shifts/trade-ledger', { tab: tab === 'mine' ? undefined : tab }),
  /** A member's ledger, as a ledger manager opens it from the department ledger. */
  member: (userId: string): string | null => routePathWithId('tradeLedger.member', userId, (id) => `/shifts/trade-ledger/member/${id}`),
} as const;

/** A route parameter as a safe user id (first value, trimmed), or null. */
export const readTradeLedgerParam = (value: string | string[] | null | undefined): string | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  if (raw === '' || raw === 'undefined' || raw === 'null') return null;

  return isSafeRouteId(raw) ? raw : null;
};
