// Shifts SM2 roster board (Core v4 `ShiftBoard`, shifts plan §5.3 "Board"; Shift_View, writes inside the caller's shift management scope).
// The Omni day board reads one shift day and assigns, moves and removes members with a tap (no drag). Department-local dates are
// "yyyy-MM-dd"; instants are UTC ISO 8601. Ids are numbers (board ids) except user ids. Behind the `Shifts.Workspace` flag.
import type { LaborRuleFindingData } from '../laborRules/laborRules';

/** `ShiftBoardScopes`: how far a board change reaches. */
export const ShiftBoardScope = {
  /** This shift day only (a supervisor-assigned sign-up or a removal marker). */
  DayOnly: 0,
  /** From this day on: the standing roster, effective-dated. */
  FromThisDayOn: 1,
} as const;

export type ShiftBoardScopeValue = (typeof ShiftBoardScope)[keyof typeof ShiftBoardScope];

/**
 * Core's board error codes the apps tell apart (the v4 Shifts snake_case codes plus the board's own). `scope_not_available` is what the
 * apps show for Core's `not_assigned_shift` ("From this day on" edits the standing roster, which only assigned shifts have). Core also
 * answers `invalid_request` and `invalid_group`; those read as `unknown`.
 */
export const SHIFT_BOARD_ERRORS = ['not_found', 'not_allowed', 'day_in_past', 'already_on_roster', 'not_on_shift', 'requires_reason', 'labor_rule_blocked', 'scope_not_available', 'invalid_scope'] as const;

export type ShiftBoardErrorCode = (typeof SHIFT_BOARD_ERRORS)[number];

/**
 * Core codes that mean one of the board's codes. "From this day on" goes through Core's roster-change service, whose item reasons
 * (`RosterChangeReasons`) differ from the single-day codes.
 */
export const SHIFT_BOARD_ERROR_ALIASES = {
  not_assigned_shift: 'scope_not_available',
  already_on: 'already_on_roster',
  not_on: 'not_on_shift',
  not_member: 'not_found',
  no_shift_day: 'not_found',
} as const satisfies Readonly<Record<string, ShiftBoardErrorCode>>;

/** `ShiftAssignmentTypes`: who puts members on a shift. Only an assigned shift has a standing roster ("From this day on"). */
export const ShiftBoardAssignmentType = {
  Assigned: 0,
  Signup: 1,
} as const;

/** `RosterConflictKinds`: what a member's day overlaps. */
export const ShiftBoardConflictKind = {
  /** Another roster window (a second shift, a static crew, a desk row). */
  Segment: 1,
  Deployment: 2,
  CalendarItem: 3,
  TrainingSession: 4,
} as const;

export interface ShiftBoardRoleRequirement {
  RoleId: number;
  Required: number;
}

export interface ShiftBoardShiftGroup {
  GroupId: number;
  Name?: string | null;
  CanManage: boolean;
  Roles: ShiftBoardRoleRequirement[];
}

export interface ShiftBoardShift {
  ShiftId: number;
  Name?: string | null;
  Code?: string | null;
  Color?: string | null;
  /** Null when Core cannot resolve the shift's times. */
  StartMinuteOfDay: number | null;
  DurationMinutes: number | null;
  /** `ShiftBoardAssignmentType` (0 assigned, 1 sign-up). */
  AssignmentType: number;
  CanManage: boolean;
  Groups: ShiftBoardShiftGroup[];
}

export interface ShiftBoardNamed {
  Name?: string | null;
}

export interface ShiftBoardRole extends ShiftBoardNamed {
  RoleId: number;
}

export interface ShiftBoardGroup extends ShiftBoardNamed {
  GroupId: number;
}

/** A member of the department pool (supervisors; everyone else sees only members on the days). */
export interface ShiftBoardPoolMember {
  UserId: string;
  Name?: string | null;
  /** The member's department group; Core sends 0 for none. */
  GroupId?: number | null;
  RoleIds: number[];
  Hidden: boolean;
}

export interface ShiftBoardSegment {
  StartsOnUtc: string;
  EndsOnUtc: string;
  /** `RosterSegmentSource`. */
  Source: number;
}

export interface ShiftBoardCertificationWarning {
  RoleId: number;
  Reason?: string | null;
}

export interface ShiftBoardConflict {
  /** `ShiftBoardConflictKind` (a number, never a label). */
  Kind: number;
  /** The other shift's name, the calendar item's title or the class name; may be empty. */
  Label?: string | null;
  StartsOnUtc?: string | null;
  EndsOnUtc?: string | null;
}

/** A member on a board day. */
export interface ShiftBoardMember {
  UserId: string;
  Name?: string | null;
  /** The day group the member is in (0 = no group). */
  GroupId?: number | null;
  /** `ShiftRosterSources`: 0 Assigned, 1 Signup, 2 SupervisorAssigned, 3 Trade. */
  Source: number;
  ShiftSignupId?: number | null;
  /** Waiting for approval. */
  Pending: boolean;
  /** Shown as "Off", never the leave type. */
  OnLeave: boolean;
  Hidden: boolean;
  TradedFromUserId?: string | null;
  RoleIds: number[];
  Segments: ShiftBoardSegment[];
  CertificationWarnings: ShiftBoardCertificationWarning[];
  Conflicts: ShiftBoardConflict[];
}

export interface ShiftBoardRoleNeed {
  RoleId: number;
  Needed: number;
}

/** A group on a board day (GroupId 0 = no group). */
export interface ShiftBoardDayGroup {
  GroupId: number;
  Needs: ShiftBoardRoleNeed[];
  Members: ShiftBoardMember[];
}

export interface ShiftBoardSeat {
  UserId: string;
  /** 0 when the seat was not filled through a role. */
  ViaRoleId?: number | null;
  Acting: boolean;
  QualificationWarning: boolean;
}

/** A position on a board day (empty while Shifts.Rotations is off). Core sends 0 for an unset group, role or unit. */
export interface ShiftBoardPosition {
  ShiftPositionId: number;
  Name?: string | null;
  GroupId?: number | null;
  RoleId?: number | null;
  UnitId?: number | null;
  MinimumCount: number;
  IsRequired: boolean;
  Active: boolean;
  Shortfall: number;
  Seats: ShiftBoardSeat[];
  BlockedUserIds: string[];
}

export interface ShiftBoardDay {
  ShiftDayId: number;
  ShiftId: number;
  /** Department-local "yyyy-MM-dd". */
  Date: string;
  StartsOnUtc: string;
  EndsOnUtc: string;
  IsActive: boolean;
  IsPast: boolean;
  LeaveUnavailable: boolean;
  OpenSlots: number;
  RequiredShortfall: number;
  Groups: ShiftBoardDayGroup[];
  Positions: ShiftBoardPosition[];
}

export interface ShiftBoardStaticCrewUnit {
  /** 0 for crew members without a unit. */
  UnitId: number;
  Name?: string | null;
  /** `OnLeave`: off for the whole crew day (shown as Off, never the leave type). */
  Members: { UserId: string; Name?: string | null; OnLeave?: boolean }[];
}

/** A shift the board can be filtered to (every shift of the department). */
export interface ShiftBoardShiftOption {
  ShiftId: number;
  Name?: string | null;
  Color?: string | null;
}

export interface ShiftBoardStaticCrewDay {
  WorkshiftId: string;
  WorkshiftDayId: string;
  Name?: string | null;
  Color?: string | null;
  Date: string;
  StartsOnUtc: string;
  EndsOnUtc: string;
  Units: ShiftBoardStaticCrewUnit[];
}

/** `GET ShiftBoard/GetBoard` (≤ 31 days) and `GET ShiftBoard/GetBoardDay?shiftDayId=` (one day, its shift, with checks). */
export interface ShiftBoardData {
  Start: string;
  End: string;
  TimeZone?: string | null;
  /** The department's today, "yyyy-MM-dd". */
  Today?: string | null;
  GeneratedOnUtc?: string | null;
  /** The caller supervises shifts in the department (writes are still checked per shift and group). */
  CanManage: boolean;
  StaticCrewsOnDuty: boolean;
  /** Seats (`Positions`) were evaluated (Shifts.Rotations on). */
  PositionsIncluded?: boolean;
  Shifts: ShiftBoardShift[];
  ShiftOptions?: ShiftBoardShiftOption[] | null;
  Roles: ShiftBoardRole[];
  Groups: ShiftBoardGroup[];
  Members: ShiftBoardPoolMember[];
  Days: ShiftBoardDay[];
  StaticCrews?: ShiftBoardStaticCrewDay[] | null;
}

/** The v4 envelope of a board read. */
export interface ShiftBoardResult {
  Data: ShiftBoardData | null;
  Status?: string;
  PageSize?: number;
}

/** A board write's answer: the day after the change (`Data`), or a refusal (`Status` "Failure" with `ErrorCode`, HTTP 200). */
export interface ShiftBoardActionResult {
  Id?: string | null;
  ErrorCode?: string | null;
  RequiresReason?: boolean;
  LaborRuleFindings?: LaborRuleFindingData[] | null;
  Status?: string;
  Data?: ShiftBoardDay | null;
}

/** `POST ShiftBoard/AssignMember`. */
export interface ShiftBoardAssignInput {
  ShiftDayId: number;
  UserId: string;
  GroupId?: number | null;
  Scope: ShiftBoardScopeValue;
  LaborRuleReason?: string;
}

/** `POST ShiftBoard/MoveMember`: same day, group to group. */
export interface ShiftBoardMoveInput {
  ShiftDayId: number;
  UserId: string;
  FromGroupId?: number | null;
  ToGroupId?: number | null;
  Scope: ShiftBoardScopeValue;
  LaborRuleReason?: string;
  Note?: string;
}

/** `POST ShiftBoard/RemoveMember`. */
export interface ShiftBoardRemoveInput {
  ShiftDayId: number;
  UserId: string;
  /** A group: only the member's entry in that group goes. Null or absent: every entry the member has on the day (every group). */
  GroupId?: number | null;
  Scope: ShiftBoardScopeValue;
  Note?: string;
}
