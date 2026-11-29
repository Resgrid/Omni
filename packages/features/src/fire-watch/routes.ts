import { routePathWithId } from '@resgrid/core/navigation/route-paths';
import { isSafeRouteId } from '@resgrid/core/utils/route-ids';

/** Fire watches (Responder `/fire-watches`, `/fire-watches/[id]`, `/fire-watches/impairments/[id]`). Ids are GUIDs. */
export const FIRE_WATCH_ROUTE_PATTERNS = {
  list: '/fire-watches',
  watch: '/fire-watches/[id]',
  impairment: '/fire-watches/impairments/[id]',
} as const;

export const fireWatchRoutes = {
  list: (): string => '/fire-watches',
  /** One watch: the next round, its checkpoints and Record round. Null (reported) for an id `isSafeRouteId` refuses. */
  watch: (watchId: string): string | null => routePathWithId('fireWatch.watch', watchId, (id) => `/fire-watches/${id}`),
  /** One impairment, read only (edited on the web). */
  impairment: (impairmentId: string): string | null => routePathWithId('fireWatch.impairment', impairmentId, (id) => `/fire-watches/impairments/${id}`),
} as const;

/** A route parameter as a safe id (first value, trimmed), or null. */
export const readFireWatchParam = (value: string | string[] | null | undefined): string | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  if (raw === '' || raw === 'undefined' || raw === 'null') return null;

  return isSafeRouteId(raw) ? raw : null;
};
