import { FeatureFlagKeys } from '@resgrid/auth';
import { Siren } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { RECALL_ROUTE_PATTERNS } from './routes';

/**
 * "Recall" (Responder, Shifts SM5 emergency recall): the recalls waiting for the member's answer and, for Start Recall holders, the recall
 * list, the start form and the headcount console. Hidden unless the variant ships Shifts and the department's Shifts.Recall flag is on
 * (unknown flags are off); the screens also hide themselves when GetMyRecalls answers 404.
 */
export const recallNav: readonly FeatureNavEntry[] = [
  {
    id: 'recall',
    href: RECALL_ROUTE_PATTERNS.list,
    labelKey: 'recall.title',
    defaultLabel: 'Recall',
    icon: Siren,
    requiresFlag: FeatureFlagKeys.ShiftsRecall,
    requiresModule: 'shifts',
  },
];
