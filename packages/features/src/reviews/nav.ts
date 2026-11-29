import { FeatureFlagKeys } from '@resgrid/auth';
import { BadgeCheck } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { reviewRoutes } from './routes';

/**
 * "My reviews" (Responder, Workforce Pro supervisor review): every queue waiting on the member as reviewer, lane by lane. Hidden
 * unless the department has Workforce.Pro and Workforce.Reviews on (unknown flags are off); the screen also hides itself when
 * Reviews/GetInbox answers 404 ReviewsUnavailable.
 */
export const reviewsNav: readonly FeatureNavEntry[] = [
  {
    id: 'reviews',
    href: reviewRoutes.list(),
    labelKey: 'reviews.title',
    defaultLabel: 'My reviews',
    icon: BadgeCheck,
    requiresFlag: [FeatureFlagKeys.WorkforcePro, FeatureFlagKeys.WorkforceReviews],
    requiresModule: 'reviews',
  },
];
