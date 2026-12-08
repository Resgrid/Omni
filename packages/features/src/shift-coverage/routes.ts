import { routePathWithQuery } from '@resgrid/core/navigation/route-paths';

/** The coverage screen's tabs (`?tab=`): the needs short on the days ahead, and the open shortfall alerts. */
export type CoverageTab = 'short' | 'alerts';

/** Shifts coverage look-ahead (Responder, under the Shifts module: `/shifts/look-ahead`). Each need opens its shift day. */
export const COVERAGE_ROUTE_PATTERNS = {
  lookAhead: '/shifts/look-ahead',
} as const;

export const coverageRoutes = {
  /** The look-ahead without `?tab=`. */
  lookAhead: (tab?: CoverageTab): string | null => routePathWithQuery('coverage.lookAhead', COVERAGE_ROUTE_PATTERNS.lookAhead, { tab: tab === 'short' ? undefined : tab }),
} as const;
