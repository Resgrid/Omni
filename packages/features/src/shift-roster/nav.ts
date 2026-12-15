import { FeatureFlagKeys } from '@resgrid/auth';
import { CalendarCheck, UsersRound } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { SHIFT_ROSTER_ROUTE_PATTERNS } from './routes';

/**
 * "On duty" (Dispatch, Shifts SM2): who is on duty now from the resolved roster, every source. Hidden unless the variant ships the dispatch
 * console and the department's Shifts.Workspace flag is on (unknown flags are off); the screen also sends the member home while it is off.
 */
export const onDutyNav: readonly FeatureNavEntry[] = [
  {
    id: 'on-duty',
    href: SHIFT_ROSTER_ROUTE_PATTERNS.onDuty,
    labelKey: 'shift_roster.on_duty_title',
    defaultLabel: 'On duty',
    icon: CalendarCheck,
    requiresFlag: FeatureFlagKeys.ShiftsWorkspace,
    requiresModule: 'dispatch-console',
  },
];

/** "Crew" (Unit, Shifts SM2): today's crew for the unit from static crews plus positions. Hidden unless Shifts.Workspace is on. */
export const unitCrewNav: readonly FeatureNavEntry[] = [
  {
    id: 'unit-crew',
    href: SHIFT_ROSTER_ROUTE_PATTERNS.unitCrew,
    labelKey: 'shift_roster.unit_crew_title',
    defaultLabel: 'Crew',
    icon: UsersRound,
    requiresFlag: FeatureFlagKeys.ShiftsWorkspace,
    requiresModule: 'unit-status',
  },
];
