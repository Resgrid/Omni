// Shifts SM4 labor rules (Core v4 `LaborRules`, Models/v4/LaborRules/LaborRuleApiModels.cs). Free tier, behind the `Shifts.LaborRules`
// flag: every route answers 404 while it (or the Shifts module) is off. The apps read the caller's access and a member's check against a
// shift day, and handle the findings the Shifts sign-up, assignment and trade replies now carry; rule sets, packs, activation, opt-outs
// and the overrides log are managed on the web.

/** `LaborRuleSeverities`. */
export const LaborRuleSeverity = {
  Info: 0,
  Warn: 1,
  /** Refused unless someone with Override Labor Rules goes past it with a reason (never for themself). */
  Block: 2,
  /** Allowed with a reason (recorded as an override). */
  RequireReason: 3,
} as const;

/** `LaborRuleKinds`: what a rule measures. */
export const LaborRuleKind = {
  MaxContinuousHours: 1,
  MinRestBetweenShifts: 2,
  MaxShiftLength: 3,
  RollingWindowWorkRest: 4,
  MaxConsecutiveDays: 5,
  MinDaysOffAfter: 6,
  WeeklyRest: 7,
  NightWorkAverage: 8,
  BreakAfterHours: 9,
  RollingAverageHours: 10,
} as const;

/** The longest `LaborRuleReason` Core keeps (`LaborRuleOverride.MaxReasonLength`); longer text is cut. */
export const LABOR_RULE_MAX_REASON_LENGTH = 1000;

/** The `ErrorCode` a Shifts action answers when a labor rule stops it: send it again with `LaborRuleReason`, or it is refused. */
export const LABOR_RULE_SHIFT_ERROR_CODES = ['requires_reason', 'labor_rule_blocked'] as const;

export type LaborRuleShiftErrorCode = (typeof LABOR_RULE_SHIFT_ERROR_CODES)[number];

/** What the caller may do with labor rules (`GetLaborRulesAccess`). */
export interface LaborRulesAccessResultData {
  Enabled: boolean;
  /** Manage Labor Rules (148): rule sets, rules, activation and opt-outs (on the web). */
  CanManage: boolean;
  /** Override Labor Rules (149): go past a Block finding with a reason (never for themself). */
  CanOverride: boolean;
  /** 149 is locked to group: only for members of the holder's groups. */
  OverrideLockedToGroup: boolean;
  CanViewOverrides: boolean;
}

/** One labor rule finding (`LaborRuleFindingData`; also on the Shifts sign-up, assignment and trade replies). */
export interface LaborRuleFindingData {
  /** The member the finding is about. */
  UserId?: string | null;
  LaborRuleSetId: number;
  RuleSetVersion: number;
  LaborRuleId: number;
  Kind: number;
  /** The rule kind's name in the caller's language. */
  KindName?: string | null;
  /** `LaborRuleSeverity`. */
  Severity: number;
  SeverityName?: string | null;
  Measured: number;
  Limit: number;
  WindowStartUtc?: string | null;
  WindowEndUtc?: string | null;
  /** The finding in words, in the caller's language. */
  Message?: string | null;
}

/** A member's check against a shift day (`CheckShiftDay`, `CheckLaborRulesResultData`). Records nothing. */
export interface CheckLaborRulesResultData {
  IsBlocked: boolean;
  /** The action needs a reason (a RequireReason finding, or a Block the caller may override). */
  NeedsReason: boolean;
  /** The caller could go past a Block finding with a reason (holds 149 for the member, and is not the member). */
  CanOverride: boolean;
  Findings: LaborRuleFindingData[];
}

/** The labor rules v4 envelope. */
export interface LaborRulesApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
}
