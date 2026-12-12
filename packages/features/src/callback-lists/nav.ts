import { FeatureFlagKeys } from '@resgrid/auth';
import { ListOrdered } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { CALLBACK_LIST_ROUTE_PATTERNS } from './routes';

/**
 * "Callback lists" (Responder, Workforce Pro SM6 Hiring Assistant): the member's own place on each ranking list and their offer
 * history. Hidden unless the variant ships Shifts and the department has Workforce.Pro and Workforce.HiringAssistant on (unknown flags
 * are off); the screens also hide themselves when CallbackLists/GetMyLists answers 404. Setting up and running the lists is web only.
 */
export const callbackListsNav: readonly FeatureNavEntry[] = [
  {
    id: 'callback-lists',
    href: CALLBACK_LIST_ROUTE_PATTERNS.list,
    labelKey: 'callback_lists.title',
    defaultLabel: 'Callback lists',
    icon: ListOrdered,
    requiresFlag: [FeatureFlagKeys.WorkforcePro, FeatureFlagKeys.WorkforceHiringAssistant],
    requiresModule: 'shifts',
  },
];
