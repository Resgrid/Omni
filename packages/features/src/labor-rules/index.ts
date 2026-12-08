// @resgrid/features/labor-rules — Shifts SM4 labor rules (free tier; Shifts.LaborRules, under the Shifts module) on the Shifts actions
// they gate: a shift sign-up (checked before it is sent), assigning a member, finishing and approving a trade. Shows a refusal, asks
// for a reason when one is needed and sends the action again with it, and shows the notes of one that went ahead. No screen of its own:
// rule sets, packs, opt-outs and the overrides log are managed on the website. Re-exported through one statement.
import { LaborRuleFindings, type LaborRuleFindingsProps } from './components/labor-rule-findings';
import { LaborRuleGatePanel, type LaborRuleGatePanelProps } from './components/labor-rule-gate-panel';
import { type LaborRuleGate, laborRulesFlagStatus, useLaborRuleGate, useLaborRulesEnabled } from './hooks/use-labor-rule-gate';
import { CLEAR_LABOR_RULE_GATE, gateFromCheck, gateFromOutcome, gateHoldsConfirm, type LaborRuleGateStage, type LaborRuleGateState, laborRuleKindKey, laborRuleSeverityLabel, orderFindings } from './lib/labor-rule-gate';

export {
  CLEAR_LABOR_RULE_GATE,
  gateFromCheck,
  gateFromOutcome,
  gateHoldsConfirm,
  LaborRuleFindings,
  type LaborRuleFindingsProps,
  type LaborRuleGate,
  LaborRuleGatePanel,
  type LaborRuleGatePanelProps,
  type LaborRuleGateStage,
  type LaborRuleGateState,
  laborRuleKindKey,
  laborRuleSeverityLabel,
  laborRulesFlagStatus,
  orderFindings,
  useLaborRuleGate,
  useLaborRulesEnabled,
};
