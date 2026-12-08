// Shifts SM4 coverage look-ahead (Core v4 `Coverage`, Models/v4/Coverage/CoverageApiModels.cs). Free tier, behind the `Shifts.Coverage`
// flag: every route answers 404 while it (or the Shifts module) is off, and the look-ahead and alerts answer 403 for a member who
// supervises no shifts. Department-local dates are "yyyy-MM-dd" strings; moments are UTC. Read only in the apps.

/** `ShiftCoverageNeedKinds`: what a need counts. */
export const CoverageNeedKind = {
  /** A role a shift group requires. */
  GroupRole: 0,
  /** A seat (position) on the shift. */
  Position: 1,
  /** The shift's minimum complement (people on the day). */
  MinimumComplement: 2,
} as const;

/** The longest look-ahead and alerts range (`CoverageController.MaxDays`). */
export const COVERAGE_MAX_DAYS = 31;

/** What the caller may read of coverage (`GetCoverageAccess`). */
export interface CoverageAccessResultData {
  Enabled: boolean;
  /** The member supervises shifts (department admin, Create Shift holder or group admin) and may read coverage. */
  CanView: boolean;
  /** Every group (department admins, Create Shift holders); otherwise only `GroupIds`. */
  AllGroups: boolean;
  GroupIds: number[];
}

/** One need short on one shift day (`CoverageNeedResultData`). */
export interface CoverageNeedResultData {
  ShiftId: number;
  ShiftName?: string | null;
  ShiftDayId: number;
  /** Department-local "yyyy-MM-dd". */
  Day: string;
  StartsOn: string;
  EndsOn: string;
  /** `CoverageNeedKind`. */
  Kind: number;
  GroupId?: number | null;
  GroupName?: string | null;
  RoleId?: number | null;
  RoleName?: string | null;
  PositionId?: number | null;
  PositionName?: string | null;
  Required: number;
  Filled: number;
  Shortfall: number;
  /** Members who said they can work the whole shift and are not on it (0 while availability is off). */
  AvailableCount: number;
  Fingerprint?: string | null;
  /** The open alert for the need, when the analyzer recorded one. */
  AlertId?: number | null;
}

/** One open shortfall alert (`CoverageAlertResultData`). */
export interface CoverageAlertResultData {
  AlertId: number;
  ShiftId: number;
  ShiftName?: string | null;
  ShiftDayId: number;
  Day: string;
  StartsOn: string;
  EndsOn: string;
  Kind: number;
  GroupId?: number | null;
  GroupName?: string | null;
  RoleId?: number | null;
  RoleName?: string | null;
  PositionId?: number | null;
  PositionName?: string | null;
  Required: number;
  Filled: number;
  Shortfall: number;
  FirstSeenOn: string;
  LastSeenOn: string;
  NotifiedOn?: string | null;
}

/** The look-ahead (`GetLookAhead`, `CoverageLookAheadResultData`). */
export interface CoverageLookAheadResultData {
  FromDate: string;
  ToDate: string;
  Needs: CoverageNeedResultData[];
  OpenAlerts: CoverageAlertResultData[];
}

/** The coverage v4 envelope. */
export interface CoverageApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
}
