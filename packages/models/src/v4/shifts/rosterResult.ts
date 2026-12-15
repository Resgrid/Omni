// Shifts SM1 resolved roster (Core v4 `Shifts/GetRoster` and `Shifts/GetRosterRange`, Models/v4/Shifts/RosterResult.cs and the SM1
// range read). One roster for every app: segments with UTC instants and the department's time zone id, so clients show local times in
// the department's zone. A failed roster read is `Status: "Failure"`, never an empty roster (SF-13). Ids are strings.

/** `RosterSegmentSources`: why a member is on (or listed for) a window. */
export const RosterSegmentSource = {
  Standing: 0,
  Signup: 1,
  SupervisorAssigned: 2,
  Trade: 3,
  StaticCrew: 4,
  Dispatcher: 5,
  Callback: 6,
  /** After the shift day's end. */
  Holdover: 7,
  /** Before the shift day's start. */
  EarlyRelief: 8,
  /** Part of the shift day. */
  Partial: 9,
} as const;

/** `RosterSegmentStates`. */
export const RosterSegmentState = {
  Confirmed: 0,
  WaitingForApproval: 1,
} as const;

/** One member on (or listed for) one window (`RosterSegmentResultData`). */
export interface RosterSegmentResultData {
  UserId: string;
  /** Null when the server could not name the member. */
  Name?: string | null;
  ShiftId?: string | null;
  ShiftDayId?: string | null;
  /** Shift or static shift name. */
  ShiftName?: string | null;
  /** Static shift id (static crews). */
  WorkshiftId?: string | null;
  GroupId?: string | null;
  RoleId?: string | null;
  /** Unit id (static crews; null for a crew member without a unit, and for every shift day segment). */
  UnitId?: string | null;
  /** UTC, ISO 8601. */
  StartsOnUtc: string;
  /** UTC, ISO 8601, exclusive. */
  EndsOnUtc: string;
  /** Elapsed hours (daylight-saving correct). */
  Hours: number;
  /** `RosterSegmentSource`. */
  Source: number;
  /** `RosterSegmentState`. */
  State: number;
  /** Confirmed and not on leave. */
  OnDuty: boolean;
  /** On off-duty leave: shown as Off, never the leave type. */
  OnLeave: boolean;
  /** Hidden in the department (shift supervisors only; false for everyone else). */
  IsHiddenMember: boolean;
}

/**
 * `GET Shifts/GetRoster?start=&end=` (department-local dates, at most 62 days; default today). Segments are chosen by overlap: every window
 * running at some moment between the start of `start` and the end of `end` in the department's zone (a night shift that began the evening
 * before is listed). Static crew segments (Source 4, with `UnitId`) come only while `StaticCrewsOnDuty`; dispatcher rows never. No segment
 * at all answers `Status: "not_found"` (an empty roster, not an error).
 */
export interface RosterResultData {
  /** The department's time zone id (Windows or IANA, as stored). */
  TimeZone?: string | null;
  FromUtc: string;
  ToUtc: string;
  /** Static (unit) crews count as on duty in this department (roster settings). */
  StaticCrewsOnDuty: boolean;
  Segments: RosterSegmentResultData[];
}

/** One role a shift group still needs on a shift day. */
export interface RosterRangeRoleNeedData {
  RoleId: string;
  RoleName?: string | null;
  /** The group's requirement for the role. */
  Required: number;
  /** Still open (never below 0). */
  Needed: number;
}

/** A shift group's needs on a shift day. */
export interface RosterRangeNeedData {
  GroupId: string;
  GroupName?: string | null;
  CanManage: boolean;
  Roles: RosterRangeRoleNeedData[];
}

/** A member in a seat (SM3 positions; only with `includeSeats=true`). */
export interface RosterRangeSeatedData {
  UserId: string;
  Name?: string | null;
  ViaRoleId?: string | null;
  Acting: boolean;
  QualificationWarning: boolean;
}

/**
 * A position (seat) on a shift day (only with `includeSeats=true`, ranges of 14 days or less, Shifts.Rotations on). Core sends "" (not null)
 * for an unset `GroupId`, `RoleId` or `UnitId`, and for a seated member's `ViaRoleId`.
 */
export interface RosterRangeSeatData {
  PositionId: string;
  Name?: string | null;
  GroupId?: string | null;
  RoleId?: string | null;
  UnitId?: string | null;
  IsRequired: boolean;
  MinimumCount: number;
  Active: boolean;
  Shortfall: number;
  Seated: RosterRangeSeatedData[];
}

/** One shift day with its roster and needs (it belongs to its own start date). */
export interface RosterRangeShiftDayData {
  ShiftDayId: string;
  ShiftId: string;
  ShiftName?: string | null;
  ShiftCode?: string | null;
  Color?: string | null;
  /** `ShiftAssignmentType`. */
  AssignmentType: number;
  RequireApproval: boolean;
  /** UTC, ISO 8601. */
  StartsOnUtc: string;
  /** UTC, ISO 8601, exclusive. */
  EndsOnUtc: string;
  Hours: number;
  IsActive: boolean;
  Filled: boolean;
  OpenSlots: number;
  CanManage: boolean;
  Needs: RosterRangeNeedData[];
  Seats?: RosterRangeSeatData[] | null;
  RequiredShortfall: number;
  /** Pending (State 1), on-leave (Off), partial, holdover and early-relief segments included. */
  Segments: RosterSegmentResultData[];
}

/** One department-local date of the range (every date is present, even an empty one). */
export interface RosterRangeDayData {
  /** Department-local "yyyy-MM-dd". */
  Date: string;
  ShiftDays: RosterRangeShiftDayData[];
  /** Static crew segments (Source 4) whose start falls on this date (only while `StaticCrewsOnDuty` and without a `shiftId` filter). */
  StaticSegments: RosterSegmentResultData[];
}

/** `GET Shifts/GetRosterRange?start=&end=&shiftId=&includeSeats=` (department-local dates, at most 62 days; default today). */
export interface RosterRangeResultData {
  TimeZone?: string | null;
  FromUtc: string;
  ToUtc: string;
  StaticCrewsOnDuty: boolean;
  SeatsIncluded: boolean;
  Days: RosterRangeDayData[];
}

/** The v4 envelope of the roster reads. `Status` "Failure" when the range is bad or the roster could not be read. */
export interface RosterApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
}
