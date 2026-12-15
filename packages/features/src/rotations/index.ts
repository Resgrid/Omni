// @resgrid/features/rotations — Shifts SM3 rotations and positions (free tier; Shifts.Rotations, under the Shifts module): Crews (crews on
// duty, their next work day, the member's relief days and their time-off type) and a shift day's crew and seats (shown on the shift day
// screen; supervisors may seat a kept-out member anyway, remove an override and show move-up and backfill suggestions). Online only;
// patterns, bindings, relief rules, positions and role coverage are managed on the website. Route files:
//   export { CrewsScreen as default } from '@resgrid/features/rotations';
// Re-exported through one statement.
import { CrewCard, type CrewCardProps } from './components/crew-card';
import { ReliefDaysSection, type ReliefDaysSectionProps } from './components/relief-days-section';
import { RotationsGate, type RotationsGateProps } from './components/rotations-gate';
import { ShiftDaySeats, type ShiftDaySeatsProps } from './components/shift-day-seats';
import { type RotationsFlagStatus, rotationsFlagStatus, type RotationsVisibility, rotationsVisibility, type RotationsVisibilityInput, useRotationsVisibility } from './hooks/use-rotations-visibility';
import {
  addRotationDays,
  type CrewDuty,
  crewDuty,
  crewDutyAction,
  crewDutyKey,
  crewForShift,
  crewNextWorkDay,
  crewSubtitle,
  formatMinuteOfDay,
  formatRotationDate,
  isShortSeat,
  myReliefDays,
  orderPositions,
  positionHours,
  RELIEF_DAYS_AHEAD,
  reliefShiftIds,
  reliefTimeOffTypeNames,
  rotationErrorKey,
  rotationToday,
  type SeatKind,
  seatKind,
  type SeatSuggestionGroups,
  seatSuggestions,
} from './lib/rotation-format';
import { rotationsNav } from './nav';
import { ROTATION_ROUTE_PATTERNS, rotationRoutes } from './routes';
import CrewsScreen from './screens/crews';

export {
  addRotationDays,
  CrewCard,
  type CrewCardProps,
  type CrewDuty,
  crewDuty,
  crewDutyAction,
  crewDutyKey,
  crewForShift,
  crewNextWorkDay,
  CrewsScreen,
  crewSubtitle,
  formatMinuteOfDay,
  formatRotationDate,
  isShortSeat,
  myReliefDays,
  orderPositions,
  positionHours,
  RELIEF_DAYS_AHEAD,
  ReliefDaysSection,
  type ReliefDaysSectionProps,
  reliefShiftIds,
  reliefTimeOffTypeNames,
  ROTATION_ROUTE_PATTERNS,
  rotationErrorKey,
  rotationRoutes,
  type RotationsFlagStatus,
  rotationsFlagStatus,
  RotationsGate,
  type RotationsGateProps,
  rotationsNav,
  type RotationsVisibility,
  rotationsVisibility,
  type RotationsVisibilityInput,
  rotationToday,
  type SeatKind,
  seatKind,
  type SeatSuggestionGroups,
  seatSuggestions,
  ShiftDaySeats,
  type ShiftDaySeatsProps,
  useRotationsVisibility,
};
