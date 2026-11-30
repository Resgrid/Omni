import { FeatureFlagKeys } from '@resgrid/auth';
import { NotebookPen } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { shiftLogRoutes } from './routes';

/**
 * "My crew's log" (Responder, Workforce Pro shift log and handover): the current and recent logs of the member's crews. Hidden unless
 * the department has Workforce.Pro and Workforce.ShiftLog on (unknown flags are off); the screens also hide themselves when
 * ShiftLogs/GetAccess says not offered or a read answers 404 ShiftLogUnavailable.
 */
export const shiftLogsNav: readonly FeatureNavEntry[] = [
  {
    id: 'shift-logs',
    href: shiftLogRoutes.list(),
    labelKey: 'shift_logs.title',
    defaultLabel: "My crew's log",
    icon: NotebookPen,
    requiresFlag: [FeatureFlagKeys.WorkforcePro, FeatureFlagKeys.WorkforceShiftLog],
    requiresModule: 'shift-logs',
  },
];
