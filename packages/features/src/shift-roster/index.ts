// @resgrid/features/shift-roster — Shifts SM1/SM2 roster pieces every app shares: the Shifts.Workspace gate, the department's "today"
// (SF-17) and roster formatting in the department's zone (multi-day windows, SF-20). Screens: Dispatch's on duty and the Unit crew view.
// Re-exported through one statement.
import { RosterStaleBanner, type RosterStaleBannerProps } from './components/roster-stale-banner';
import { ShiftsWorkspaceGate, type ShiftsWorkspaceGateProps } from './components/shifts-workspace-gate';
import { UnitCrewRow, type UnitCrewRowProps } from './components/unit-crew-row';
import { useDepartmentToday } from './hooks/use-department-today';
import { ROSTER_CLOCK_MS, useRosterClock } from './hooks/use-roster-clock';
import { type ShiftsWorkspaceVisibility, shiftsWorkspaceVisibility, useShiftsWorkspaceEnabled, useShiftsWorkspaceVisibility } from './hooks/use-shifts-workspace';
import { groupOnDutyNow, type OnDutyGroup, onDutyWindow, startingLaterToday } from './lib/on-duty';
import {
  formatRosterDay,
  formatRosterTime,
  formatRosterWindow,
  formatShiftDayNeeds,
  onDutyMemberCount,
  rangeShiftDays,
  rosterDatesCovered,
  rosterMemberName,
  type RosterMemberState,
  rosterMemberState,
  rosterSourceKey,
  rosterSpanDays,
  shownRosterSegments,
  sortSegmentsByName,
} from './lib/roster-format';
import { splitUnitCrew, unitCrewSegments, type UnitCrewSplit } from './lib/unit-crew';
import { onDutyNav, unitCrewNav } from './nav';
import { SHIFT_ROSTER_ROUTE_PATTERNS, shiftRosterRoutes } from './routes';
import OnDutyScreen from './screens/on-duty-screen';
import UnitCrewScreen from './screens/unit-crew-screen';

export {
  formatRosterDay,
  formatRosterTime,
  formatRosterWindow,
  formatShiftDayNeeds,
  groupOnDutyNow,
  type OnDutyGroup,
  onDutyMemberCount,
  onDutyNav,
  OnDutyScreen,
  onDutyWindow,
  rangeShiftDays,
  ROSTER_CLOCK_MS,
  rosterDatesCovered,
  rosterMemberName,
  type RosterMemberState,
  rosterMemberState,
  rosterSourceKey,
  rosterSpanDays,
  RosterStaleBanner,
  type RosterStaleBannerProps,
  SHIFT_ROSTER_ROUTE_PATTERNS,
  shiftRosterRoutes,
  ShiftsWorkspaceGate,
  type ShiftsWorkspaceGateProps,
  type ShiftsWorkspaceVisibility,
  shiftsWorkspaceVisibility,
  shownRosterSegments,
  sortSegmentsByName,
  splitUnitCrew,
  startingLaterToday,
  unitCrewNav,
  UnitCrewRow,
  type UnitCrewRowProps,
  UnitCrewScreen,
  unitCrewSegments,
  type UnitCrewSplit,
  useDepartmentToday,
  useRosterClock,
  useShiftsWorkspaceEnabled,
  useShiftsWorkspaceVisibility,
};
