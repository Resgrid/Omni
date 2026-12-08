import { FeatureFlagKeys } from '@resgrid/auth';
import { CalendarRange } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { COVERAGE_ROUTE_PATTERNS } from './routes';

/**
 * "Coverage" (Responder, Shifts SM4 coverage look-ahead, free tier): the shift days ahead short of people and the open shortfall alerts,
 * for members who supervise shifts. Hidden unless the variant ships Shifts and the department's Shifts.Coverage flag is on (unknown flags
 * are off); the screen also hides itself when GetCoverageAccess answers 404, and says it is for supervisors when the member may not read it.
 */
export const coverageNav: readonly FeatureNavEntry[] = [
  {
    id: 'coverage',
    href: COVERAGE_ROUTE_PATTERNS.lookAhead,
    labelKey: 'coverage.title',
    defaultLabel: 'Coverage',
    icon: CalendarRange,
    requiresFlag: FeatureFlagKeys.ShiftsCoverage,
    requiresModule: 'shifts',
  },
];
