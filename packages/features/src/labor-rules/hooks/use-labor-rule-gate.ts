import { FeatureFlagKeys, featureFlagsStore, getFeatureFlagStatus } from '@resgrid/auth';
import { hasModule } from '@resgrid/config';
import { type ShiftActionOutcome, useLaborRulesStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { LaborRuleSeverity } from '@resgrid/models';
import { useToast } from '@resgrid/ui';
import { useCallback, useMemo, useRef, useState } from 'react';

import { CLEAR_LABOR_RULE_GATE, gateFromCheck, gateFromOutcome, gateHoldsConfirm, type LaborRuleGateState, laborRuleKindKey, orderFindings } from '../lib/labor-rule-gate';

export const laborRulesFlagStatus = (state: Parameters<typeof getFeatureFlagStatus>[0]) => getFeatureFlagStatus(state, FeatureFlagKeys.ShiftsLaborRules);

/** Labor rules apply here: the variant ships Shifts and the department's Shifts.LaborRules flag is on (unknown flags are off). */
export function useLaborRulesEnabled(): boolean {
  // The flag first: before the flags load, or without Shifts.LaborRules, nothing else is read.
  const flag = featureFlagsStore(laborRulesFlagStatus);

  return flag === 'enabled' && hasModule('shifts');
}

export interface LaborRuleGate extends LaborRuleGateState {
  /** The reason typed for going ahead (kept while the gate asks for one). */
  reason: string;
  setReason: (value: string) => void;
  /** The arguments to add to the action: the trimmed reason while one is asked for and typed, otherwise none. */
  reasonArgs: [] | [string];
  /** The action's confirm waits: it is refused, or a reason is asked for and none is typed. */
  holdsConfirm: boolean;
  /** The advance check is out. */
  checking: boolean;
  /** Reads an action's answer: a refusal or a request for a reason stays on screen; one that went ahead toasts its notes and clears. */
  apply: (outcome: ShiftActionOutcome) => void;
  /** Checks signing the caller up for a shift day before it is sent (only while labor rules are on). */
  checkSignup: (shiftDayId: string) => Promise<void>;
  /** Back to nothing to show (a panel closed or opened again); an advance check still out is dropped. */
  reset: () => void;
}

/**
 * The labor rule gate of one Shifts action (sign-up, assign, finishing or approving a trade). The server decides each time; this keeps
 * what it said on screen, collects a reason when one is asked for, and adds it when the action is sent again.
 */
export function useLaborRuleGate(): LaborRuleGate {
  const { t } = useTranslation();
  const toast = useToast();
  const enabled = useLaborRulesEnabled();
  const [state, setState] = useState<LaborRuleGateState>(CLEAR_LABOR_RULE_GATE);
  const [reason, setReason] = useState('');
  const [checking, setChecking] = useState(false);
  // Each reset starts a new round: an advance check from an earlier one is not applied.
  const round = useRef(0);

  const reset = useCallback(() => {
    round.current += 1;
    setState(CLEAR_LABOR_RULE_GATE);
    setReason('');
    setChecking(false);
  }, []);

  const apply = useCallback(
    (outcome: ShiftActionOutcome) => {
      const next = gateFromOutcome(outcome);

      // The action's own answer outranks an advance check still out.
      round.current += 1;
      setChecking(false);

      if (outcome.success) {
        if (next.findings.length > 0) {
          const notes = orderFindings(next.findings).map((finding) => finding.Message?.trim() || t(laborRuleKindKey(finding.Kind)));
          const warns = next.findings.some((finding) => finding.Severity !== LaborRuleSeverity.Info);

          toast.show(warns ? 'warning' : 'info', notes.join('\n'), t('laborRules.notes_title'));
        }

        reset();

        return;
      }

      // Other refusals (a full shift, no answer) leave the gate as it stood.
      if (next.stage === 'reason' || next.stage === 'blocked') setState(next);
    },
    [reset, t, toast]
  );

  const checkSignup = useCallback(
    async (shiftDayId: string) => {
      if (!enabled) return;
      const started = round.current;

      setChecking(true);
      const check = await useLaborRulesStore.getState().checkShiftDay(shiftDayId);

      if (started !== round.current) return;
      setChecking(false);
      setState(gateFromCheck(check));
    },
    [enabled]
  );

  const trimmed = reason.trim();
  const reasonArgs = useMemo<[] | [string]>(() => (state.stage === 'reason' && trimmed ? [trimmed] : []), [state.stage, trimmed]);

  return { ...state, reason, setReason, reasonArgs, holdsConfirm: gateHoldsConfirm(state.stage, reason), checking, apply, checkSignup, reset };
}
