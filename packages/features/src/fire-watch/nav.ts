import { FeatureFlagKeys } from '@resgrid/auth';
import { Flame } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { fireWatchRoutes } from './routes';

/**
 * "Fire watches" (Responder, Readiness Pro): the member's watches, the department's active watches and the open impairments.
 * Hidden without the `Readiness.FireWatch` flag (unknown flags are off); the screen also hides itself when the board answers
 * 404 / 402 (no add-on). The watch and impairment screens open from it, from the member home card and from push taps.
 */
export const fireWatchNav: readonly FeatureNavEntry[] = [
  { id: 'fire-watches', href: fireWatchRoutes.list(), labelKey: 'fire_watch.title', defaultLabel: 'Fire watches', icon: Flame, requiresFlag: FeatureFlagKeys.FireWatch, requiresModule: 'fire-watch' },
];
