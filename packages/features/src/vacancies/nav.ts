import { FeatureFlagKeys } from '@resgrid/auth';
import { CalendarPlus } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { VACANCY_ROUTE_PATTERNS } from './routes';

/**
 * "Callbacks" (Responder, Shifts SM5 vacancies): the member's open offers and, for Manage Vacancies holders, the vacancies board.
 * Hidden unless the variant ships Shifts and the department's Shifts.Vacancies flag is on (unknown flags are off); the screens also
 * hide themselves when GetMyOffers answers 404. The vacancy detail screen opens from it.
 */
export const vacanciesNav: readonly FeatureNavEntry[] = [
  {
    id: 'callbacks',
    href: VACANCY_ROUTE_PATTERNS.list,
    labelKey: 'vacancies.title',
    defaultLabel: 'Callbacks',
    icon: CalendarPlus,
    requiresFlag: FeatureFlagKeys.ShiftsVacancies,
    requiresModule: 'shifts',
  },
];
