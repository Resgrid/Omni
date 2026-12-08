import type { ShiftActionOutcome } from '@resgrid/data';
import { type CheckLaborRulesResultData, type LaborRuleFindingData, LaborRuleKind, LaborRuleSeverity } from '@resgrid/models';

// Pure helpers for the labor rule gate on Shifts actions (Shifts SM4). The server decides: a check before sending is advice, the
// action's own answer is what counts. A refusal stops the action; a request for a reason holds it until one is typed and sent again.

/**
 * Where an action stands with labor rules: `clear` nothing to show, `notes` Warn / Info findings (it may go ahead), `reason` it goes ahead
 * only with a reason, `blocked` it is refused.
 */
export type LaborRuleGateStage = 'clear' | 'notes' | 'reason' | 'blocked';

export interface LaborRuleGateState {
  stage: LaborRuleGateStage;
  findings: readonly LaborRuleFindingData[];
}

export const CLEAR_LABOR_RULE_GATE: LaborRuleGateState = { stage: 'clear', findings: [] };

const notesOrClear = (findings: readonly LaborRuleFindingData[]): LaborRuleGateState => (findings.length > 0 ? { stage: 'notes', findings } : CLEAR_LABOR_RULE_GATE);

/** An action's answer: refused (`labor_rule_blocked`), held for a reason (`requires_reason`), or the notes of one that went ahead. */
export const gateFromOutcome = (outcome: Pick<ShiftActionOutcome, 'errorCode' | 'requiresReason' | 'laborRuleFindings'>): LaborRuleGateState => {
  const findings = outcome.laborRuleFindings;

  if (outcome.errorCode === 'labor_rule_blocked') return { stage: 'blocked', findings };

  if (outcome.errorCode === 'requires_reason' || outcome.requiresReason) return { stage: 'reason', findings };

  return notesOrClear(findings);
};

/** A check before sending (`LaborRules/CheckShiftDay`): blocked without an override is refused; anything else that needs a reason asks for one. */
export const gateFromCheck = (check: CheckLaborRulesResultData | null | undefined): LaborRuleGateState => {
  if (!check) return CLEAR_LABOR_RULE_GATE;
  const findings = check.Findings ?? [];

  if (check.IsBlocked && !check.CanOverride) return { stage: 'blocked', findings };

  if (check.NeedsReason || check.IsBlocked) return { stage: 'reason', findings };

  return notesOrClear(findings);
};

/** Whether the action's confirm waits: it is refused, or a reason is asked for and none is typed. */
export const gateHoldsConfirm = (stage: LaborRuleGateStage, reason: string): boolean => stage === 'blocked' || (stage === 'reason' && reason.trim() === '');

/** A finding severity as a badge: its translation key and colour. */
export interface LaborRuleSeverityBadge {
  key: string;
  action: 'error' | 'warning' | 'info';
}

/** A finding's severity: its translation key and badge colour. An unknown severity reads as a note. */
export const laborRuleSeverityLabel = (severity: number): LaborRuleSeverityBadge => {
  switch (severity) {
    case LaborRuleSeverity.Block:
      return { key: 'laborRules.severity.block', action: 'error' };
    case LaborRuleSeverity.RequireReason:
      return { key: 'laborRules.severity.require_reason', action: 'warning' };
    case LaborRuleSeverity.Warn:
      return { key: 'laborRules.severity.warn', action: 'warning' };
    default:
      return { key: 'laborRules.severity.info', action: 'info' };
  }
};

const KIND_KEYS = new Map<number, string>([
  [LaborRuleKind.MaxContinuousHours, 'max_continuous_hours'],
  [LaborRuleKind.MinRestBetweenShifts, 'min_rest_between_shifts'],
  [LaborRuleKind.MaxShiftLength, 'max_shift_length'],
  [LaborRuleKind.RollingWindowWorkRest, 'rolling_window_work_rest'],
  [LaborRuleKind.MaxConsecutiveDays, 'max_consecutive_days'],
  [LaborRuleKind.MinDaysOffAfter, 'min_days_off_after'],
  [LaborRuleKind.WeeklyRest, 'weekly_rest'],
  [LaborRuleKind.NightWorkAverage, 'night_work_average'],
  [LaborRuleKind.BreakAfterHours, 'break_after_hours'],
  [LaborRuleKind.RollingAverageHours, 'rolling_average_hours'],
]);

/** A rule kind's translation key (`laborRules.kind.max_shift_length`…); an unknown kind reads as a labor rule. */
export const laborRuleKindKey = (kind: number): string => `laborRules.kind.${KIND_KEYS.get(kind) ?? 'other'}`;

/** The findings most severe first (a refusal before a note), in the server's order within a severity. */
export const orderFindings = (findings: readonly LaborRuleFindingData[]): LaborRuleFindingData[] => {
  const rank = (severity: number): number => (severity === LaborRuleSeverity.Block ? 0 : severity === LaborRuleSeverity.RequireReason ? 1 : severity === LaborRuleSeverity.Warn ? 2 : 3);

  return [...findings].sort((a, b) => rank(a.Severity) - rank(b.Severity));
};
