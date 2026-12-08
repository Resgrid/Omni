import { routePathWithQuery } from '@resgrid/core/navigation/route-paths';

/** Shifts rotations (Responder, under the Shifts module: `/shifts/crews`). The seats show on the shift day screen (`/shifts/day/[id]`). */
export const ROTATION_ROUTE_PATTERNS = {
  crews: '/shifts/crews',
} as const;

export const rotationRoutes = {
  /** Crews on duty and the member's relief days. */
  crews: (): string | null => routePathWithQuery('rotations.crews', ROTATION_ROUTE_PATTERNS.crews, {}),
} as const;
