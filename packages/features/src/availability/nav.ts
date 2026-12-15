import { FeatureFlagKeys } from '@resgrid/auth';
import { CalendarClock } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { AVAILABILITY_ROUTE_PATTERNS } from './routes';

/**
 * "Availability" (Responder, Shifts SM4, free tier): my windows and stand-by and, for supervisors, the team view. Hidden unless the
 * variant ships Shifts and the department's Shifts.Availability flag is on (unknown flags are off); the screens also hide themselves
 * when GetAvailabilityAccess answers 404. The add and edit screens open from it.
 */
export const availabilityNav: readonly FeatureNavEntry[] = [
  {
    id: 'availability',
    href: AVAILABILITY_ROUTE_PATTERNS.list,
    labelKey: 'availability.title',
    defaultLabel: 'Availability',
    icon: CalendarClock,
    requiresFlag: FeatureFlagKeys.ShiftsAvailability,
    requiresModule: 'shifts',
  },
];
