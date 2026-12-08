import { FeatureFlagKeys } from '@resgrid/auth';
import { CalendarOff } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { TIME_OFF_ROUTE_PATTERNS } from './routes';

/**
 * "Time off" (Responder, Shifts SM4, free tier): my requests, who is off and, for approvers, the queue. Hidden unless the
 * variant ships Shifts and the department's Shifts.TimeOff flag is on (unknown flags are off); the screens also hide themselves
 * when a TimeOff list answers 404. The request and request-detail screens open from it.
 */
export const timeOffNav: readonly FeatureNavEntry[] = [
  {
    id: 'time-off',
    href: TIME_OFF_ROUTE_PATTERNS.list,
    labelKey: 'time_off.title',
    defaultLabel: 'Time off',
    icon: CalendarOff,
    requiresFlag: FeatureFlagKeys.ShiftsTimeOff,
    requiresModule: 'shifts',
  },
];
