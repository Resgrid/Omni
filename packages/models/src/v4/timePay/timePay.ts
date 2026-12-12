// Workforce Pro SM7 time and pay (shifts-scheduling-modernization-plan §4.7-§4.17, §14) as the v4 TimePay controller returns it: the module
// access, the member's own timecard (totals, time lines, pay lines, findings, balances, history and the caller's action flags), the
// supervisor's period board, the time clock and leave / comp-time banks with their ledger. Notes, reasons and every money figure are
// protected (ADP catalog 42): revealed only with the grant header, `Withheld` otherwise; money only for the member themself and pay setup
// managers. A refusal is ProblemDetails `{ status, type: "time_pay_<Code>", code }`: 404 PayUnavailable hides the module, 402
// WorkforceProRequired is read only after a lapse, 403 SeatRequired / PermissionRequired, 409 Conflict (a stale Revision: read again).
// "Resgrid calculates; your department confirms": every figure is a calculation for the department to review. Resgrid never calculates
// pay: it sends hours (or units) per pay code at their rate to the department's payroll system, which works out withholdings, taxes,
// deductions, benefits and net pay; hours × rate is only ever an estimated labor cost. Enum values are ints on the wire, append only and
// never renumbered (Core `WorkforcePayEnums.cs`).

/** Open → Submitted (member signs) → Approved (supervisor) → Locked (payroll lock) → Exported. Returned and reopened cards go back to Open. */
export const TimecardState = { Open: 0, Submitted: 1, Approved: 2, Locked: 3, Exported: 4 } as const;

/**
 * Where a time line came from. Roster, TimeClock and TimeOff lines are built by the server (`IsSystem`), and so may Callback (a filled
 * vacancy or recall), Holdover (a shift-day holdover or early relief), Training (LMS class attendance) and CallResponse (call dispatch
 * and check-ins) lines; a Payout line matches a bank debit. A value this app does not know reads as "other".
 */
export const TimeEntrySource = {
  Roster: 0,
  TimeClock: 1,
  Manual: 2,
  Callback: 3,
  Holdover: 4,
  TimeOff: 5,
  Training: 6,
  CallResponse: 7,
  Stipend: 8,
  Adjustment: 9,
  Payout: 10,
  /** Shifts SM4 trade ledger: the scheduled member who traded the shift away, credited as if worked (system line, never matched to punches). */
  TradeCredit: 11,
  /** Shifts SM4 trade ledger: the member who worked the shift for someone else (hours worked only under the "worker" traded time rule). */
  TradeWorked: 12,
} as const;

/** The sources a member or supervisor may add or change a line as (Core `ManualSources`). */
export const TIME_ENTRY_MANUAL_SOURCES: readonly number[] = [
  TimeEntrySource.Manual,
  TimeEntrySource.Callback,
  TimeEntrySource.Holdover,
  TimeEntrySource.Stipend,
  TimeEntrySource.Training,
  TimeEntrySource.CallResponse,
  TimeEntrySource.Adjustment,
];

/** The append-only timecard history. */
export const TimecardEventKind = {
  Generated: 1,
  Refreshed: 2,
  EntryAdded: 3,
  EntryChanged: 4,
  EntryRemoved: 5,
  Submitted: 6,
  Approved: 7,
  Returned: 8,
  Locked: 9,
  Reopened: 10,
  Exported: 11,
  FindingOverridden: 12,
  CompElected: 13,
} as const;

export const TimePunchKind = { In: 0, Out: 1 } as const;

/** Where a punch came from: the Resgrid apps send Mobile; a supervisor's correction is always Supervisor. */
export const TimePunchSource = { Web: 0, Mobile: 1, Kiosk: 2, Supervisor: 3, Api: 4 } as const;

/**
 * How the department checks where a member punches (`WorkforcePunchStatus.GeofenceMode`): Off; Warn records the punch and notes one away
 * from every punch site on the card (finding `outside_geofence`); Require refuses a punch without a location (400 LocationRequired) or
 * away from every punch site (403 OutsideGeofence).
 */
export const TimePunchGeofenceMode = { Off: 0, Warn: 1, Require: 2 } as const;

/** Why `CanApprove` is false on a card the caller could otherwise approve (`WorkforceTimecardDetailView.ApproveBlockedReason`). */
export const TimecardApproveBlockedReason = {
  /** The approver added or changed lines on this member's card, so someone else approves it. */
  ApproverHasLines: 'approver_has_lines',
} as const;

/** What a department pay code pays for. */
export const PayCodeCategory = {
  Regular: 0,
  Overtime: 1,
  DoubleTime: 2,
  Holiday: 3,
  HolidayPremium: 4,
  Leave: 5,
  Callback: 6,
  Holdover: 7,
  Standby: 8,
  Training: 9,
  Travel: 10,
  Acting: 11,
  Premium: 12,
  Stipend: 13,
  PerCall: 14,
  CompEarned: 15,
  Court: 16,
  Adjustment: 17,
  Other: 18,
} as const;

/** How a pay code is priced: hours × rate × multiplier, or units × a flat amount. */
export const PayCodeBasis = { Hourly: 0, FlatPerUnit: 1 } as const;

/** How a compliance finding treats approval: RequireReason and Block need a supervisor override with a reason first. */
export const PayRuleSeverity = { Info: 0, Warn: 1, RequireReason: 2, Block: 3 } as const;

/** A finding's rule (1-99 pay rules, 101+ compliance checks); 0 is a calculation note named by `Code`. */
export const PayRuleKind = {
  WorkPeriodOvertime: 1,
  DailyOvertime: 2,
  DailyDoubleTime: 3,
  CallbackMinimum: 4,
  Rounding: 5,
  SleepExclusion: 6,
  HolidayPremium: 7,
  CompTime: 8,
  /** Who a traded shift counts for (`Mode` "scheduled", the default, or "worker"). */
  TradedTime: 9,
  MaxContinuousHours: 101,
  MinRestBetweenShifts: 102,
  MaxHoursInWorkPeriod: 103,
  MaxHoursInRollingDays: 104,
  MaxConsecutiveDays: 105,
  RollingAverageWeeklyHours: 106,
  MaxShiftLength: 107,
} as const;

/** How a pay line was split (Core `PayLineKinds`). */
export const PayLineKind = { Worked: 0, Overtime: 1, DoubleTime: 2, Coded: 3, Leave: 4, Flat: 5, Padding: 6, Sleep: 7, Premium: 8, Comp: 9 } as const;

export const AccrualBankKind = { Vacation: 0, Sick: 1, Holiday: 2, Comp: 3, Personal: 4, Custom: 5 } as const;

export const AccrualEntryKind = { Opening: 0, Accrual: 1, Usage: 2, Adjustment: 3, Payout: 4, Carryover: 5, Expiry: 6, Reversal: 7, CompEarned: 8 } as const;

/** Longest note, reason or comment Core keeps (`MaxText`). */
export const TIME_PAY_TEXT_MAX_LENGTH = 1000;

/** Most hours one line may carry (Core refuses more than 48). */
export const TIME_ENTRY_MAX_HOURS = 48;

/** Widest punch range GetPunches reads (days). */
export const TIME_PUNCH_MAX_RANGE_DAYS = 62;

/** The time and pay v4 envelope: the standard response fields, the payload and the contract version. */
export interface TimePayApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
  ContractVersion?: number;
}

/** What the member may see and do. Not offered (or Workforce.Timecards off): every flag false (GetAccess never answers 404). */
export interface WorkforcePayModuleAccess {
  Offered: boolean;
  Writable: boolean;
  ReadOnly: boolean;
  InDunningGrace: boolean;
  HoldsSeat: boolean;
  IsDepartmentAdmin: boolean;
  /** Manage pay setup (web only in the apps). */
  CanManagePay: boolean;
  /** Approve timecards: the board, approve / return, finding overrides and punch corrections. */
  CanApproveTimecards: boolean;
  /** Lock periods and export payroll (web only in the apps). */
  CanExportPayroll: boolean;
  TimecardsEnabled: boolean;
  TimeClockEnabled: boolean;
  AccrualsEnabled: boolean;
  PayrollExportEnabled: boolean;
  /** Offered, timecards on and the member holds a seat: the member has a timecard. */
  HasTimecard?: boolean;
}

export interface WorkforcePayCode {
  Id: string;
  Code?: string | null;
  Name?: string | null;
  /** `PayCodeCategory`. */
  Category: number;
  /** `PayCodeBasis`. */
  Basis: number;
  Multiplier?: number;
  FlatAmount?: number | null;
  CountsAsHoursWorked?: boolean;
  IsPaid?: boolean;
  AccrualBankId?: string | null;
  Color?: string | null;
  SortOrder?: number;
  IsArchived?: boolean;
}

export interface WorkforcePayCalendar {
  Id: string;
  Name?: string | null;
  /** Weekly 0, Biweekly 1, SemiMonthly 2, Monthly 3. */
  Frequency: number;
  AnchorDate?: string;
  PayDateOffsetDays?: number;
  IsDefault?: boolean;
  IsArchived?: boolean;
}

/** One member's timecard for one pay period (hours, findings and states are operational; money is in the detail's `Money`). */
export interface WorkforceTimecard {
  Id: string;
  UserId: string;
  PayCalendarId?: string | null;
  /** First day of the pay period (department local date, "yyyy-MM-ddT00:00:00"). */
  PeriodStart: string;
  /** Last day, inclusive. */
  PeriodEnd: string;
  RuleSetId?: string | null;
  RuleSetVersion?: number;
  /** `TimecardState`. */
  State: number;
  TotalHours: number;
  RegularHours: number;
  OvertimeHours: number;
  DoubleTimeHours: number;
  LeaveHours: number;
  OtherHours: number;
  CompEarnedHours: number;
  FindingCount: number;
  /** Findings that stop approval until overridden. */
  BlockingCount: number;
  /** Overtime hours taken as comp time this period. */
  CompElectionHours: number;
  CalculatedOn?: string | null;
  SubmittedOn?: string | null;
  ApprovedOn?: string | null;
  LockedOn?: string | null;
  ExportedOn?: string | null;
  UpdatedOn?: string | null;
  Revision: number;
}

/** An input line of a timecard. */
export interface WorkforceTimeEntry {
  Id: string;
  TimecardId: string;
  UserId: string;
  /** Department local date the time counts on. */
  WorkDate: string;
  StartsOnUtc?: string | null;
  EndsOnUtc?: string | null;
  Hours: number;
  Units?: number | null;
  PayCodeId?: string | null;
  /** `TimeEntrySource` (a value this app does not know reads as "other"). */
  Source: number;
  SourceRef?: string | null;
  /** Built from the roster, punches or time off; only the note and the sleep flag change. */
  IsSystem: boolean;
  /** Taken off the card (kept for the record, not paid). */
  IsExcluded: boolean;
  SleepInterrupted: boolean;
  AdjustsTimecardId?: string | null;
  ShiftId?: number | null;
  CallId?: number | null;
  Revision: number;
}

export interface WorkforceTimeEntryView {
  Entry: WorkforceTimeEntry;
  PayCodeName?: string | null;
  PayCodeCode?: string | null;
  /** Protected: null when withheld. */
  Note?: string | null;
  /** Money: the member themself and pay setup managers only. */
  Amount?: number | null;
  /** Department local start and end. */
  StartsOnLocal?: string | null;
  EndsOnLocal?: string | null;
}

export interface WorkforcePayLineView {
  Date: string;
  PayCodeId?: string | null;
  PayCodeCode?: string | null;
  PayCodeName?: string | null;
  /** `PayCodeCategory`. */
  Category: number;
  /** `PayLineKind`. */
  Kind: number;
  Hours: number;
  Units?: number | null;
  EntryId?: string | null;
  /** Money: the member themself and pay setup managers only. */
  Rate?: number | null;
  /** Hours (or units) × rate: an estimate for planning, never pay (the department's payroll system calculates pay). */
  EstimatedCost?: number | null;
}

/** A compliance finding or calculation note on a card. */
export interface PayFinding {
  /** Stable per card ("102:20261204"): overrides attach to it. */
  Key: string;
  /** `PayRuleKind`, or 0 for a calculation note (`Code`). */
  RuleKind: number;
  /**
   * Calculation notes and checks: "sleep_excluded", "comp_cap", "unknown_pay_code", "missing_punch", "no_rule_set", "trade_excluded",
   * "outside_geofence", "nominal_fee_ceiling", "status_guard", "balance_short"; a code this app does not know reads as a general note.
   */
  Code?: string | null;
  /** `PayRuleSeverity`. */
  Severity: number;
  Date: string;
  Value: number;
  Limit: number;
  /** The department's own rule label. */
  Label?: string | null;
  Citation?: string | null;
  Overridden: boolean;
  OverriddenByUserId?: string | null;
  OverriddenOn?: string | null;
  /** Stops approval until a supervisor overrides it. */
  Blocks?: boolean;
}

export interface WorkforceTimecardEvent {
  Id: string;
  TimecardId: string;
  UserId?: string | null;
  /** `TimecardEventKind`. */
  Kind: number;
  FromState?: number | null;
  ToState?: number | null;
  EntryId?: string | null;
  CreatedOn: string;
}

export interface WorkforceTimecardEventView {
  Event: WorkforceTimecardEvent;
  /** Null for the system. */
  ActorName?: string | null;
  /** Protected: null when withheld. */
  Reason?: string | null;
}

/**
 * The card's rate and its estimated labor cost (the member themself and pay setup managers only). An estimate for planning, never pay: no
 * pay components, employer cost or loaded cost; the department's payroll system calculates pay from the hours per pay code at their rate.
 */
export interface WorkforceTimecardMoney {
  Currency: string;
  BaseRate?: number | null;
  RateSource?: string | null;
  /** Hours (or units) × rate summed over the card's lines. */
  EstimatedLaborCost: number;
  NeedsReview: boolean;
  ReviewReasons?: string[];
}

/** A leave or comp-time bank balance. */
export interface AccrualBalance {
  BankId: string;
  BankName?: string | null;
  BankCode?: string | null;
  /** `AccrualBankKind`. */
  Kind: number;
  Hours: number;
  MaxBalanceHours?: number | null;
  AllowNegative: boolean;
}

export interface WorkforceTimecardDetailView {
  Access?: WorkforcePayModuleAccess | null;
  Timecard: WorkforceTimecard;
  MemberName?: string | null;
  RuleSetName?: string | null;
  Entries: WorkforceTimeEntryView[];
  Lines: WorkforcePayLineView[];
  Findings: PayFinding[];
  Events: WorkforceTimecardEventView[];
  /** Active pay codes (the line editor's choices). */
  PayCodes: WorkforcePayCode[];
  Balances: AccrualBalance[];
  /** Null when money is not the caller's to see, or withheld. */
  Money?: WorkforceTimecardMoney | null;
  IsOwn: boolean;
  CanEdit: boolean;
  CanSubmit: boolean;
  CanApprove: boolean;
  /**
   * Why the caller may not approve a card they otherwise could (`CanApprove` false): "approver_has_lines" (`TimecardApproveBlockedReason`)
   * when they added or changed lines on it; null otherwise. Older servers leave it out.
   */
  ApproveBlockedReason?: string | null;
  CanReturn: boolean;
  CanLock: boolean;
  CanReopen: boolean;
  CanOverride?: boolean;
  /** Protected notes and amounts were withheld (no ADP grant). */
  Withheld: boolean;
}

export interface WorkforceTimecardBoardRow {
  UserId: string;
  Name?: string | null;
  GroupName?: string | null;
  /** Null until the member's card is built for the period. */
  TimecardId?: string | null;
  /** `TimecardState`, null without a card. */
  State?: number | null;
  TotalHours: number;
  RegularHours: number;
  OvertimeHours: number;
  DoubleTimeHours: number;
  LeaveHours: number;
  OtherHours: number;
  FindingCount: number;
  BlockingCount: number;
  /** Hours × rate over the card's lines, an estimate (never pay); null without a card or when money is not the caller's to see. */
  EstimatedLaborCost?: number | null;
  Revision: number;
}

export interface WorkforceTimecardBoardView {
  Access?: WorkforcePayModuleAccess | null;
  Calendar?: WorkforcePayCalendar | null;
  Calendars: WorkforcePayCalendar[];
  PeriodStart: string;
  PeriodEnd: string;
  PreviousPeriodStart: string;
  NextPeriodStart: string;
  Rows: WorkforceTimecardBoardRow[];
  MoneyVisible: boolean;
  IsConfigured: boolean;
}

/** A time clock punch. Append-only: a correction is a new punch that replaces (or voids) the earlier one. */
export interface WorkforceTimePunch {
  Id: string;
  UserId: string;
  /** `TimePunchKind`. */
  Kind: number;
  /** UTC; may arrive without "Z". */
  PunchedOn: string;
  /** `TimePunchSource`. */
  Source: number;
  Latitude?: number | null;
  Longitude?: number | null;
  AccuracyMeters?: number | null;
  ReplacesPunchId?: string | null;
  IsVoid: boolean;
  CreatedOn?: string | null;
  CreatedBy?: string | null;
}

export interface WorkforcePunchStatus {
  /** The clock is on and the member may punch (licensed, seated). */
  Enabled: boolean;
  ClockedIn: boolean;
  LastPunch?: WorkforceTimePunch | null;
  LastPunchLocal?: string | null;
  /** Today's effective punches (department local day). */
  Today: WorkforceTimePunch[];
  /** `TimePunchGeofenceMode`: above Off the app sends the device position with each punch. Older servers leave it out (Off). */
  GeofenceMode?: number;
  /** The member's last punch was away from every punch site (Warn mode notes it on the card). */
  LastPunchOutsideGeofence?: boolean;
}

export interface WorkforceAccrualBank {
  Id: string;
  Name?: string | null;
  Code?: string | null;
  /** `AccrualBankKind`. */
  Kind: number;
  AllowNegative?: boolean;
  MaxBalanceHours?: number | null;
  CarryoverMaxHours?: number | null;
}

export interface WorkforceAccrualEntry {
  Id: string;
  BankId: string;
  UserId: string;
  /** `AccrualEntryKind`. */
  Kind: number;
  /** Signed: earned is positive; used, paid out and expired are negative. */
  Hours: number;
  EffectiveOn: string;
  SourceKind?: number;
  ReversesEntryId?: string | null;
  CreatedOn?: string | null;
}

export interface WorkforceAccrualEntryView {
  Entry: WorkforceAccrualEntry;
  /** Protected: null when withheld. */
  Reason?: string | null;
  PayoutAmount?: number | null;
  RunningBalance: number;
}

export interface WorkforceAccrualLedgerView {
  UserId: string;
  MemberName?: string | null;
  Balances: AccrualBalance[];
  /** The bank asked for (null: every bank). */
  Bank?: WorkforceAccrualBank | null;
  Entries: WorkforceAccrualEntryView[];
  Withheld: boolean;
}

/** Adds (`Id` empty) or changes a manual line. Times are department local ("yyyy-MM-ddTHH:mm:ss"). */
export interface WorkforceTimeEntryInput {
  Id?: string | null;
  WorkDate: string;
  StartsOnLocal?: string | null;
  EndsOnLocal?: string | null;
  Hours: number;
  Units?: number | null;
  PayCodeId?: string | null;
  /** One of `TIME_ENTRY_MANUAL_SOURCES`. */
  Source: number;
  SleepInterrupted?: boolean;
  CallId?: number | null;
  /** Protected. */
  Note?: string | null;
  /** The line's Revision when changing it (0 when adding). */
  Revision: number;
}

export interface TimeEntryApiInput {
  TimecardId: string;
  Entry: WorkforceTimeEntryInput;
}

/** A sign-off command: the card, the Revision read (required for Submit, Approve and Return) and the reason (Return, Reopen). */
export interface TimecardCommandApiInput {
  TimecardId: string;
  Revision?: number | null;
  Reason?: string | null;
}

/** Takes a line off a card (a reason required) or puts it back. */
export interface TimeEntryExcludeApiInput {
  TimecardId: string;
  EntryId: string;
  Excluded: boolean;
  Reason?: string | null;
}

export interface CompElectionApiInput {
  TimecardId: string;
  Hours: number;
}

export interface FindingOverrideApiInput {
  TimecardId: string;
  FindingKey: string;
  Reason: string;
}

/** The member's own punch (no `UserId`; stamped with the server's clock), or a supervisor's correction (`UserId`, time, replace or void, reason). */
export interface PunchApiInput {
  UserId?: string | null;
  /** `TimePunchKind`. */
  Kind: number;
  /** Corrections only: department local time. */
  PunchedOnLocal?: string | null;
  /** The member's own punch: `TimePunchSource.Mobile`. */
  Source?: number | null;
  Latitude?: number | null;
  Longitude?: number | null;
  AccuracyMeters?: number | null;
  ReplacesPunchId?: string | null;
  Void?: boolean;
  Reason?: string | null;
}

/** Builds the cards of the pay period containing `PeriodDate` (department local; required) on a calendar (empty: the default). */
export interface TimecardPeriodApiInput {
  PayCalendarId?: string | null;
  PeriodDate: string;
}
