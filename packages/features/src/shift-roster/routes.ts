import { routePathWithQuery } from '@resgrid/core/navigation/route-paths';

/** Shifts SM2 roster screens outside Responder's Shifts module: Dispatch's on duty (`/on-duty`) and the Unit crew view (`/crew`). */
export const SHIFT_ROSTER_ROUTE_PATTERNS = {
  onDuty: '/on-duty',
  unitCrew: '/crew',
} as const;

export const shiftRosterRoutes = {
  /** Who is on duty now (every roster source). */
  onDuty: (): string | null => routePathWithQuery('shiftRoster.onDuty', SHIFT_ROSTER_ROUTE_PATTERNS.onDuty, {}),
  /** Today's crew for the unit. */
  unitCrew: (): string | null => routePathWithQuery('shiftRoster.unitCrew', SHIFT_ROSTER_ROUTE_PATTERNS.unitCrew, {}),
} as const;
