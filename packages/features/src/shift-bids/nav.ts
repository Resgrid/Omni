import { FeatureFlagKeys } from '@resgrid/auth';
import { Gavel } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';

/**
 * "Bids" (Responder, Workforce Pro SM8): My bid rounds and my turn in each (vacation days, a shift, a position or a relief group picked in
 * seniority order). Hidden unless the department has Workforce.Pro and Workforce.Bids on (unknown flags are off); the screens also hide
 * themselves when ShiftBids/GetAccess says not offered. Running rounds and the seniority list stay on the website.
 */
export const shiftBidsNav: readonly FeatureNavEntry[] = [
  {
    id: 'shift-bids',
    href: '/shift-bids',
    labelKey: 'shift_bids.title',
    defaultLabel: 'Bids',
    icon: Gavel,
    requiresFlag: [FeatureFlagKeys.WorkforcePro, FeatureFlagKeys.WorkforceBids],
    requiresModule: 'shift-bids',
  },
];
