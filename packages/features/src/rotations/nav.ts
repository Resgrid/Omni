import { FeatureFlagKeys } from '@resgrid/auth';
import { UsersRound } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { ROTATION_ROUTE_PATTERNS } from './routes';

/**
 * "Crews" (Responder, Shifts SM3 rotations, free tier): crews on duty and the member's relief days. Hidden unless the variant ships Shifts
 * and the department's Shifts.Rotations flag is on (unknown flags are off); the screen also hides itself when GetRotationAccess answers 404.
 */
export const rotationsNav: readonly FeatureNavEntry[] = [
  {
    id: 'crews',
    href: ROTATION_ROUTE_PATTERNS.crews,
    labelKey: 'rotations.crews_title',
    defaultLabel: 'Crews',
    icon: UsersRound,
    requiresFlag: FeatureFlagKeys.ShiftsRotations,
    requiresModule: 'shifts',
  },
];
