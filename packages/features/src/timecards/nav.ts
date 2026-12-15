import { FeatureFlagKeys } from '@resgrid/auth';
import { Timer } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';

/**
 * "Time and pay" (Responder, Workforce Pro SM7): My timecard, the time clock, leave balances and, for approvers, the period board.
 * Hidden unless the department has Workforce.Pro and Workforce.Timecards on (unknown flags are off); the screens also hide themselves
 * when TimePay/GetAccess says not offered or a read answers 404 PayUnavailable.
 */
export const timecardsNav: readonly FeatureNavEntry[] = [
  {
    id: 'timecards',
    href: '/timecards',
    labelKey: 'timecards.title',
    defaultLabel: 'Time and pay',
    icon: Timer,
    requiresFlag: [FeatureFlagKeys.WorkforcePro, FeatureFlagKeys.WorkforceTimecards],
    requiresModule: 'timecards',
  },
];
