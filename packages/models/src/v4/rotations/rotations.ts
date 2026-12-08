// Shifts SM3 rotations and positions (Core v4 `Rotations`, Models/v4/Rotations/RotationApiModels.cs). Free tier, behind the
// `Shifts.Rotations` flag: every route answers 404 while it is off. Department-local dates are "yyyy-MM-dd" strings. The apps read the
// member views (crews, a shift day's seats and suggestions, relief days) and a supervisor's seat override; patterns, bindings, positions
// and role coverage are managed on the web.

/** `SeatQualificationModes`: a member whose qualification is not current sits with a warning (Warn) or is kept out (Block). */
export const SeatQualificationMode = {
  Warn: 0,
  Block: 1,
} as const;

/** What the caller may do with rotations (`GetRotationAccess`). */
export interface RotationAccessResultData {
  /** The department's Shifts.Rotations flag is on (always true in an answer: the route is 404 while it is off). */
  Enabled: boolean;
  /** Patterns and the role coverage hierarchy (department admins, or Manage Rotations 147 not locked to a group). */
  CanManageDepartment: boolean;
  /** Holds Manage Rotations (147); with LockedToGroup only shifts with one of the holder's groups. */
  CanManage: boolean;
  LockedToGroup: boolean;
}

/** A crew bound to a shift (`GetCrews`, `CrewData`): whether it works today and is on duty now. */
export interface RotationCrewData {
  /** The pattern's crew label ("A", "B"…). */
  Crew: string;
  ShiftId: number;
  ShiftName?: string | null;
  PatternName?: string | null;
  WorksToday: boolean;
  OnDutyNow: boolean;
  /** Department-local "yyyy-MM-dd" (today when the crew works today); null when the cycle has no work day ahead. */
  NextWorkDay?: string | null;
  MemberCount: number;
}

/** A shift's position (`ShiftPositionData`). */
export interface ShiftPositionData {
  ShiftPositionId: number;
  ShiftId: number;
  DepartmentGroupId?: number | null;
  Name: string;
  RequiredRoleId?: number | null;
  UnitId?: number | null;
  MinimumCount: number;
  IsRequired: boolean;
  /** `SeatQualificationMode`. */
  QualificationMode: number;
  /** Minutes from the start of the shift day the seat is active from / to; null for the whole day. */
  ActiveFromMinute?: number | null;
  ActiveToMinute?: number | null;
  SortOrder: number;
}

/** One member in one seat (`SeatData`). */
export interface PositionSeatData {
  UserId: string;
  Name?: string | null;
  /** Filling the seat acting up through the coverage hierarchy (the acting badge). */
  Acting: boolean;
  /** The role the member holds that let them sit (the seat's role, or one that covers it). */
  ViaRoleName?: string | null;
  /** Seated in Warn mode while their qualification for the role is not current, or seated by a supervisor's override in Block mode. */
  QualificationWarning: boolean;
  /** Seated by a supervisor's override in Block mode ("Seat anyway", the Overridden badge). Older servers leave it out. */
  Overridden?: boolean;
  /** The override that seats the member (RemoveSeatOverride takes it); null when not overridden. */
  ShiftSeatOverrideId?: number | null;
}

/** A member a Block-mode seat keeps out because their qualification is not current (`BlockedMemberData`). */
export interface BlockedSeatMemberData {
  UserId: string;
  Name?: string | null;
}

/** `SeatSuggestionKinds`: move an on-duty member up from another seat, or bring in an off-duty member. */
export const SeatSuggestionKind = {
  MoveUp: 0,
  Backfill: 1,
} as const;

/**
 * Who could fill a short seat (`SeatSuggestionData`, only with `suggestions=true`). Suggestions only: nothing is assigned. Move up: an
 * on-duty member seated elsewhere, with who could backfill the seat they leave. Backfill: an off-duty member, stand-by members first.
 */
export interface SeatSuggestionData {
  /** `SeatSuggestionKind`. */
  Kind: number;
  UserId: string;
  Name?: string | null;
  /** The role that lets them fill the seat (the seat's own, or one that covers it). */
  ViaRoleName?: string | null;
  Acting: boolean;
  /** Warn mode: they could sit, but their qualification is not current. */
  QualificationWarning: boolean;
  /** Backfill: marked stand-by or available (listed first). */
  StandBy: boolean;
  /** Move up: the seat they would leave. */
  FromShiftPositionId?: number | null;
  FromPositionName?: string | null;
  /** Move up: who could take the seat they leave; null when no one can. */
  BackfillUserId?: string | null;
  BackfillName?: string | null;
  /** Move up: the backfill is on duty (an unseated on-duty member) rather than off duty. */
  BackfillOnDuty: boolean;
}

/** A position with who fills it on the day (`PositionFillData`). */
export interface PositionFillData {
  Position: ShiftPositionData;
  /** The position's required role, by name. */
  RoleName?: string | null;
  /** False when the seat's hours do not include the day's evaluated time. */
  Active: boolean;
  /** Seats still empty (0 for an inactive or satisfied position). */
  Shortfall: number;
  Seats: PositionSeatData[];
  /** Block mode: members kept out because their qualification is not current. */
  BlockedCount: number;
  /** Block mode: who is kept out (a supervisor may seat them anyway). Older servers send only `BlockedCount`. */
  Blocked?: BlockedSeatMemberData[];
  /** Move-up and backfill suggestions for a short, active seat (up to 5 of each); empty unless asked with `suggestions=true`. */
  Suggestions?: SeatSuggestionData[];
}

/** A shift day's seats (`GetShiftDayPositions`, `ShiftDayPositionsData`). */
export interface ShiftDayPositionsData {
  ShiftId: number;
  ShiftDayId: number;
  /** Required seats still empty across the day's positions. */
  RequiredShortfall: number;
  Positions: PositionFillData[];
  /** The caller may seat a blocked member anyway and remove an override (Manage Rotations, or can manage the shift). */
  CanManage?: boolean;
}

/** "Seat anyway" (`POST OverrideSeat`): seats a member a Block-mode seat keeps out, on one shift day. Audited. */
export interface OverrideSeatInput {
  ShiftDayId: number;
  ShiftPositionId: number;
  UserId: string;
}

/** A relief (Kelly) day (`GetReliefDays`, `ReliefDayData`): the member is off the roster that day. */
export interface ReliefDayData {
  ShiftReliefDayId: number;
  ReliefRuleId: number;
  ShiftId: number;
  UserId: string;
  Name?: string | null;
  /** Department-local "yyyy-MM-dd". */
  Day: string;
  /** Cancelled: the member is back on the roster (the row stays). */
  Cancelled: boolean;
  /** The approved time-off request the day was granted as (the rule names a time-off type and time off is on); null otherwise. */
  TimeOffRequestId?: number | null;
}

/** A shift's binding to a pattern crew (`ShiftRotationData`). */
export interface ShiftRotationData {
  ShiftId: number;
  RotationPatternId: number;
  /** The crew label the shift works ("A"). */
  Crew: string;
  /** Only days with this work code (D, N); null for any work day. */
  ShiftCode?: string | null;
  /** Department-local "yyyy-MM-dd": day 1 of the cycle. */
  AnchorDate: string;
  GenerateDaysAhead: number;
  GeneratedThrough?: string | null;
  IsActive: boolean;
}

/** A skipped, holiday or moved rotation day (`DayExceptionData`). */
export interface DayExceptionData {
  ShiftDayExceptionId: number;
  ShiftId: number;
  Day: string;
  /** `ShiftDayExceptionKinds`: 0 Skip, 1 Holiday, 2 Moved. */
  Kind: number;
  MovedToDay?: string | null;
  Note?: string | null;
}

/** A shift's relief (Kelly) rule (`ReliefRuleData`). */
export interface ReliefRuleData {
  ReliefRuleId: number;
  ShiftId: number;
  Name?: string | null;
  EveryNthTour: number;
  /** The time-off type each relief day is granted as; null for plain relief leave. */
  TimeOffTypeId?: number | null;
  /** The time-off type, by name. Older servers leave it out. */
  TimeOffTypeName?: string | null;
  IsActive: boolean;
  /** Member user id → relief group (1..EveryNthTour). */
  MemberGroups?: Record<string, number> | null;
}

/** A shift's rotation (`GetShiftRotation`, `ShiftRotationDetailData`): binding, exceptions and relief rules. */
export interface ShiftRotationDetailData {
  /** Null when the shift is not on a rotation. */
  Rotation?: ShiftRotationData | null;
  Exceptions: DayExceptionData[];
  ReliefRules: ReliefRuleData[];
  /** The caller may change this shift's rotation, exceptions, relief and positions. */
  CanManage: boolean;
}

/**
 * Core's rotation write refusals (`RotationActionResultData.Error`). The apps write only seat overrides; the rest are web writes, listed
 * so an answer always reads as a known code.
 */
export const ROTATION_ERRORS = [
  'disabled',
  'not_allowed',
  'not_found',
  'invalid_name',
  'invalid_grid',
  'pattern_in_use',
  'invalid_crew',
  'invalid_code',
  'invalid_anchor',
  'invalid_horizon',
  'invalid_exception',
  'invalid_rule',
  'invalid_groups',
  'not_a_rotation_shift',
  'already_cancelled',
  'not_blocked',
  'invalid_time_off_type',
] as const;

export type RotationErrorCode = (typeof ROTATION_ERRORS)[number];

/** Every rotation and position write (`RotationActionResult`): a refusal is HTTP 200 with Status "Failure" and `Success` false. */
export interface RotationActionResultData {
  Success: boolean;
  /** A `RotationErrorCode` on failure. */
  Error?: string | null;
  GridError?: string | null;
  /** On success, the row the action is about (OverrideSeat: the override id). */
  Id?: number | null;
  DaysAdded?: string[];
  DaysRemoved?: string[];
  DaysKept?: string[];
  ReliefDaysWritten?: number;
}

/** The rotations v4 envelope. */
export interface RotationApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
}
