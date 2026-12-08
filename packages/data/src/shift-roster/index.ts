// Shifts SM1 resolved roster (GetRoster, GetRosterRange) for every app: who is on now, a unit's crew, the calendar's week and agenda, the
// shift roster panel. Department-local dates come from the screens. Re-exported through one statement.
import {
  rangeKey,
  rosterKey,
  segmentsRunningAt,
  SHIFT_ROSTER_KEPT_WINDOWS,
  type ShiftRosterAvailability,
  type ShiftRosterRangeRequest,
  type ShiftRosterState,
  type ShiftRosterWindow,
  useShiftRosterStore,
} from './shift-roster-store';

export { rangeKey, rosterKey, segmentsRunningAt, SHIFT_ROSTER_KEPT_WINDOWS, type ShiftRosterAvailability, type ShiftRosterRangeRequest, type ShiftRosterState, type ShiftRosterWindow, useShiftRosterStore };
