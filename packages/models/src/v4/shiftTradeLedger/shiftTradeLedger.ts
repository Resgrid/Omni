// Shifts SM4 trade ledger (Core v4 `ShiftTradeLedger`, Models/v4/ShiftTradeLedger/ShiftTradeLedgerApiModels.cs). Free tier, behind the
// `Shifts.TradeLedger` flag: every route answers 404 while it is off. Hours are decimal hours; `WorkDate` and `DueOn` are department-local
// "yyyy-MM-dd"; `*Utc` fields are UTC (may arrive without "Z"). No field carries a trade note or reason text.

/** `ShiftTradeLedgerEntryKinds`. */
export const TradeLedgerEntryKind = {
  Worked: 1,
  Reversed: 2,
  Forgiven: 3,
  Adjusted: 4,
  OverdueNotified: 5,
} as const;

/** `ShiftTradeLedgerLegs`: the taker worked the requester's day (Source), or the requester worked the swap-back day. */
export const TradeLedgerLeg = {
  None: 0,
  Source: 1,
  SwapBack: 2,
} as const;

/** `ShiftTradeDebtStates`. */
export const TradeDebtState = {
  Owed: 0,
  Overdue: 1,
  PartlyRepaid: 2,
  Repaid: 3,
  Forgiven: 4,
} as const;

/** `ShiftTradeAdjustmentReasons`. */
export const TradeAdjustmentReason = {
  Correction: 1,
  Duplicate: 2,
  PaidOut: 3,
  Agreement: 4,
  CarriedOver: 5,
  Other: 6,
} as const;

/** `ShiftTradeApprovalModes`: each shift's Require Approval decides, or every trade needs approval. */
export const TradeApprovalMode = {
  ShiftSetting: 0,
  Always: 1,
} as const;

/** The error codes a ledger write answers with (`TradeLedgerActionResultData.Error`). */
export const TRADE_LEDGER_ERROR_CODES = ['trade_ledger_disabled', 'not_found', 'not_allowed', 'hours_invalid', 'reason_invalid', 'members_invalid', 'nothing_owed', 'policy_required', 'date_invalid'] as const;

/** What the caller may do (`GetTradeLedgerAccess`). */
export interface TradeLedgerAccess {
  /** The department's Shifts.TradeLedger flag is on (always true in an answer: the route is 404 while it is off). */
  Enabled: boolean;
  /** Manage Trade Ledger (permission 146) or a department admin: the department ledger and forgiving on a member's behalf. */
  CanManage: boolean;
  /** The manager's permission is locked to their group. */
  LockedToGroup: boolean;
  /** Department admins edit the rules (on the web). */
  CanEditRules: boolean;
}

/** One ledger row. */
export interface TradeLedgerEntry {
  EntryId: number;
  /** `TradeLedgerEntryKind`. */
  Kind: number;
  KindName?: string | null;
  ShiftSignupTradeId?: number | null;
  /** `TradeLedgerLeg`. */
  Leg: number;
  LegName?: string | null;
  OwedByUserId: string;
  OwedByName?: string | null;
  OwedToUserId: string;
  OwedToName?: string | null;
  ShiftId?: number | null;
  ShiftSignupId?: number | null;
  WorkshiftDayId?: string | null;
  /** Department-local "yyyy-MM-dd". */
  WorkDate?: string | null;
  StartsOnUtc?: string | null;
  EndsOnUtc?: string | null;
  Hours: number;
  RelatedEntryId?: number | null;
  /** Department-local "yyyy-MM-dd"; null without a repayment window. */
  DueOn?: string | null;
  /** `TradeAdjustmentReason` (adjustments). */
  ReasonCode?: number | null;
  ReasonName?: string | null;
  OccurredOnUtc: string;
}

/** A debt (a Worked or Adjusted row) and where it stands. */
export interface TradeLedgerDebt {
  Entry: TradeLedgerEntry;
  RepaidHours: number;
  ForgivenHours: number;
  RemainingHours: number;
  /** `TradeDebtState`. */
  State: number;
  StateName?: string | null;
  DaysOverdue: number;
  /** The caller may forgive what is still owed (the member owed, or a manager with the pair in scope). */
  CanForgive: boolean;
}

/** A member's balance with one other member, from the member's side. */
export interface TradeLedgerBalance {
  OtherUserId: string;
  OtherName?: string | null;
  /** Hours the member owes the other member. */
  Owes: number;
  /** Hours the other member owes the member. */
  IsOwed: number;
  /** IsOwed less Owes. */
  Net: number;
  OverdueHours: number;
  /** Every hour worked between the two, paid back or not. */
  TradedHours: number;
}

/** The department's trade rules (null: no limit). */
export interface TradeRules {
  /** `TradeApprovalMode`. */
  ApprovalMode: number;
  ApprovalAboveHoursOwed?: number | null;
  MaxOpenRequests?: number | null;
  MaxHoursOwed?: number | null;
  LeadTimeHours?: number | null;
  RepaymentDays?: number | null;
  NotifyOverdue: boolean;
}

/** A member's ledger (`GetMyTradeLedger`, `GetMemberTradeLedger`). */
export interface MemberTradeLedger {
  UserId: string;
  Name?: string | null;
  HoursOwed: number;
  HoursOwedToMember: number;
  OverdueHours: number;
  Rules?: TradeRules | null;
  Balances: TradeLedgerBalance[];
  /** Debts both ways, newest first. */
  Debts: TradeLedgerDebt[];
  /** Every row naming the member, newest first. */
  History: TradeLedgerEntry[];
}

/** One member's totals on the department ledger. */
export interface TradeLedgerMemberTotal {
  UserId: string;
  Name?: string | null;
  Owes: number;
  IsOwed: number;
  OverdueHours: number;
  OpenDebts: number;
}

/** The department ledger (`GetDepartmentTradeLedger`, managers). */
export interface DepartmentTradeLedger {
  Rules?: TradeRules | null;
  Members: TradeLedgerMemberTotal[];
  /** Debts with hours still owed. */
  OpenDebts: TradeLedgerDebt[];
}

/** Forgive hours still owed on one debt (all of them when Hours is null). */
export interface ForgiveTradeHoursInput {
  EntryId: number;
  Hours?: number | null;
}

/** A ledger write's outcome: answered HTTP 200 with `Status` "Failure" and `Success` false when refused. */
export interface TradeLedgerActionData {
  Success: boolean;
  Error?: string | null;
  Errors?: string[] | null;
  Entry?: TradeLedgerEntry | null;
  Rules?: TradeRules | null;
}

/** The trade ledger v4 envelope. */
export interface TradeLedgerApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
}
