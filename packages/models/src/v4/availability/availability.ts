// Shifts SM4 availability and stand-by (Core v4 `Availability`, Models/v4/Availability/AvailabilityApiModels.cs). Free tier, behind the
// `Shifts.Availability` flag: every route answers 404 while it (or the Shifts module) is off. Weekly windows carry department-local day
// bits (Sunday = 1 … Saturday = 64), a start minute and a length; one-off windows carry UTC instants; dates are "yyyy-MM-dd"
// department-local. The apps read and write the member's own windows and read the team view; labor classes, a supervisor's edits of a
// member's windows, segment adjustments and converting Staffing Schedules stay on the web.

/** `MemberAvailabilityKinds`. */
export const AvailabilityKind = {
  /** Can be called in or signed up. */
  Available: 0,
  /** Cannot work (not leave: no approval, no pay). */
  Unavailable: 1,
  /** Would rather work these hours (sign-up suggestions). */
  Preferred: 2,
  /** On stand-by / on call: reachable and able to respond within `ResponseMinutes`. */
  Standby: 3,
} as const;

/** `MemberAvailabilitySources`: who wrote a window. */
export const AvailabilitySource = {
  Member: 0,
  Supervisor: 1,
  Integration: 2,
  /** Converted from a Staffing Schedule. */
  Converted: 3,
} as const;

/** A weekly window's length limits (`AvailabilityExpander.MinDurationMinutes`, `MemberAvailability.MaxDurationMinutes`: 14 days). */
export const AVAILABILITY_MIN_DURATION_MINUTES = 15;

export const AVAILABILITY_MAX_DURATION_MINUTES = 20160;

/** Stand-by response time limit (24 hours). */
export const AVAILABILITY_MAX_RESPONSE_MINUTES = 1440;

/** The team view's longest range (`AvailabilityRules.MaxTeamDays`). */
export const AVAILABILITY_MAX_TEAM_DAYS = 62;

/**
 * The `AvailabilityErrors` names (snake_case, `Data.Error`) a save or delete of the caller's own window can answer with. `disabled` never
 * arrives: the route answers 404 instead.
 */
export const AVAILABILITY_WINDOW_ERROR_CODES = [
  'not_found',
  'not_allowed',
  'not_a_member',
  'invalid_kind',
  'invalid_days',
  'invalid_start_minute',
  'invalid_duration',
  'invalid_effective_dates',
  'invalid_window',
  'response_not_standby',
  'invalid_response_minutes',
  'invalid_staffing_level',
] as const;

export type AvailabilityWindowErrorCode = (typeof AVAILABILITY_WINDOW_ERROR_CODES)[number];

/** What the caller may do with availability (`GetAvailabilityAccess`). */
export interface AvailabilityAccessResultData {
  /** The department's Shifts.Availability flag is on (an answer only comes while it is). */
  Enabled: boolean;
  IsDepartmentAdmin: boolean;
  /** Reads and edits other members' windows (department admins: everyone; group admins: their groups' members) and the team view. */
  CanSupervise: boolean;
  CanManageLaborClasses: boolean;
  /** Groups the caller is a group admin of. */
  AdminOfGroupIds: number[];
  /** Active Staffing Schedules the caller has that ConvertStaffingSchedules would turn into windows (converted on the web). */
  StaffingSchedulesToConvert: number;
}

/** One availability window (`AvailabilityWindowData`), read and saved. */
export interface AvailabilityWindowData {
  /** 0 to add a window. */
  MemberAvailabilityId: number;
  /** The member (blank on save: the caller). */
  UserId?: string | null;
  /** `AvailabilityKind`. */
  Kind: number;
  /** Weekly: day bits, Sunday = 1, Monday = 2 … Saturday = 64. 0 = a one-off window. */
  DaysOfWeek: number;
  /** Weekly: department-local start, minutes after midnight (0–1439). */
  StartMinuteOfDay?: number | null;
  /** Weekly: length in minutes (15 – 20160); may cross midnight. */
  DurationMinutes?: number | null;
  /** Weekly: first department-local date (yyyy-MM-dd), optional. */
  EffectiveFrom?: string | null;
  /** Weekly: last department-local date (yyyy-MM-dd), optional. */
  EffectiveTo?: string | null;
  /** One-off: start (UTC). */
  StartsOnUtc?: string | null;
  /** One-off: end (UTC). */
  EndsOnUtc?: string | null;
  /** Stand-by only: minutes the member needs to respond (0–1440). */
  ResponseMinutes?: number | null;
  /** The staffing level set when the window starts (a custom staffing level id, or a built-in UserStateTypes value). */
  StaffingLevel?: number | null;
  /** `AvailabilitySource` (read only). */
  Source?: number;
  /** The Staffing Schedule a converted window came from (read only). */
  ScheduledTaskId?: number | null;
}

/** `DeleteAvailabilityInput`. */
export interface DeleteAvailabilityInput {
  MemberAvailabilityId: number;
  /** The member whose window it is (blank: the caller). */
  UserId?: string | null;
}

/** A write's answer (`AvailabilityActionResultData`): HTTP 200 with `Status: "failure"` and `Error` when refused. */
export interface AvailabilityActionResultData {
  Success: boolean;
  /** A snake_case `AvailabilityErrors` name (`invalid_duration`…), null on success. */
  Error?: string | null;
  /** The saved row's id. */
  Id?: number | null;
  /** ConvertStaffingSchedules: the windows written. */
  Windows?: AvailabilityWindowData[] | null;
}

/** One member's window on a team view day (`TeamAvailabilityWindowData`). */
export interface TeamAvailabilityWindowData {
  MemberAvailabilityId: number;
  UserId: string;
  Name?: string | null;
  /** `AvailabilityKind`. */
  Kind: number;
  StartsOnUtc: string;
  EndsOnUtc: string;
  ResponseMinutes?: number | null;
  StaffingLevel?: number | null;
  IsRecurring: boolean;
}

/** One department-local day of the team view (`TeamAvailabilityDayData`): members with a window of each kind, and the windows. */
export interface TeamAvailabilityDayData {
  /** Department-local "yyyy-MM-dd". */
  Date: string;
  StartsOnUtc: string;
  EndsOnUtc: string;
  Available: number;
  Unavailable: number;
  Preferred: number;
  Standby: number;
  Windows: TeamAvailabilityWindowData[];
}

/** The availability v4 envelope. */
export interface AvailabilityApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
}
