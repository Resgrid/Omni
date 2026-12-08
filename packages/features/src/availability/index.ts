// @resgrid/features/availability — Shifts SM4 availability and stand-by (free tier; Shifts.Availability, under the Shifts module): My
// availability (stand-by now, weekly and one-off windows, add, change and delete) and, for supervisors, the read-only team view. Online
// only; labor classes, segment adjustments, converting Staffing Schedules and a supervisor's edits of a member's windows are managed on the
// website. Route files:
//   export { AvailabilityScreen as default } from '@resgrid/features/availability';
//   export { AvailabilityWindowScreen as default } from '@resgrid/features/availability';
// Re-exported through one statement.
import { AvailabilityChips, type AvailabilityChipsProps } from './components/availability-chips';
import { AvailabilityGate, type AvailabilityGateProps } from './components/availability-gate';
import { AvailabilityWindowCard, type AvailabilityWindowCardProps } from './components/availability-window-card';
import { StandbyCard, type StandbyCardProps } from './components/standby-card';
import { TeamAvailabilityDay, type TeamAvailabilityDayProps } from './components/team-availability-day';
import { type AvailabilityFlagStatus, availabilityFlagStatus, type AvailabilityVisibility, availabilityVisibility, type AvailabilityVisibilityInput, useAvailabilityVisibility } from './hooks/use-availability-visibility';
import {
  type ActiveStandby,
  activeStandby,
  availabilityErrorKey,
  availabilityKindLabel,
  availabilitySourceKey,
  clockToMinute,
  daysOfWeekLabel,
  durationBetween,
  endedStandby,
  sectionWindows,
  standbyWindow,
  weeklyHoursLabel,
  weeklyWindowActive,
} from './lib/availability-format';
import { availabilityNav } from './nav';
import { AVAILABILITY_ROUTE_PATTERNS, availabilityRoutes, type AvailabilityTab, readAvailabilityParam } from './routes';
import AvailabilityScreen from './screens/availability';
import AvailabilityWindowScreen from './screens/availability-window';

export {
  type ActiveStandby,
  activeStandby,
  AVAILABILITY_ROUTE_PATTERNS,
  AvailabilityChips,
  type AvailabilityChipsProps,
  availabilityErrorKey,
  type AvailabilityFlagStatus,
  availabilityFlagStatus,
  AvailabilityGate,
  type AvailabilityGateProps,
  availabilityKindLabel,
  availabilityNav,
  availabilityRoutes,
  AvailabilityScreen,
  availabilitySourceKey,
  type AvailabilityTab,
  type AvailabilityVisibility,
  availabilityVisibility,
  type AvailabilityVisibilityInput,
  AvailabilityWindowCard,
  type AvailabilityWindowCardProps,
  AvailabilityWindowScreen,
  clockToMinute,
  daysOfWeekLabel,
  durationBetween,
  endedStandby,
  readAvailabilityParam,
  sectionWindows,
  StandbyCard,
  type StandbyCardProps,
  standbyWindow,
  TeamAvailabilityDay,
  type TeamAvailabilityDayProps,
  useAvailabilityVisibility,
  weeklyHoursLabel,
  weeklyWindowActive,
};
