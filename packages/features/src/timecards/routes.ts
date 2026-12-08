import { routePathWithId, routePathWithQuery } from '@resgrid/core/navigation/route-paths';
import { isSafeRouteId } from '@resgrid/core/utils/route-ids';

import type { TimecardTab } from './lib/timecard-format';

/**
 * Workforce Pro time and pay (Responder `/timecards`, `/timecards/[id]`, `/timecards/bank/[id]`). Timecard and bank ids are GUID
 * strings; a refused id builds no path (null, reported).
 */
export const TIMECARD_ROUTE_PATTERNS = {
  list: '/timecards',
  detail: '/timecards/[id]',
  bank: '/timecards/bank/[id]',
} as const;

export const timecardRoutes = {
  /** My timecard without `?tab=`; the clock, balances and approvals tabs by name. */
  list: (tab?: TimecardTab): string | null => routePathWithQuery('timecards.list', '/timecards', { tab: tab === 'mine' ? undefined : tab }),
  /** A card in the caller's scope (a supervisor opening a member's card from the board). */
  detail: (timecardId: string): string | null => routePathWithId('timecards.detail', timecardId, (id) => `/timecards/${id}`),
  /** One of the member's own leave or comp-time banks with its ledger. */
  bank: (bankId: string): string | null => routePathWithId('timecards.bank', bankId, (id) => `/timecards/bank/${id}`),
} as const;

/** A route parameter as a safe timecard or bank id (first value, trimmed), or null. */
export const readTimecardParam = (value: string | string[] | null | undefined): string | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  if (raw === '' || raw === 'undefined' || raw === 'null') return null;

  return isSafeRouteId(raw) ? raw : null;
};
