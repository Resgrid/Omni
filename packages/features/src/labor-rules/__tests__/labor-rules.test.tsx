// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { featureFlagsStore, useAuthStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { useLaborRulesStore, useShiftsStore } from '@resgrid/data';
import { type CheckLaborRulesResultData, type LaborRuleFindingData, LaborRuleKind, LaborRuleSeverity, ShiftTradeDirection, ShiftTradeStatus } from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useFocusEffect } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import commonEnglish from '../../../../i18n/src/translations/common/en.json';
import { failedOutcome, makeDay, makeTrade, mockShiftActions, okOutcome } from '../../shifts/__tests__/fixtures';
import { ShiftActionSheet } from '../../shifts/components/shift-action-sheet';
import { ShiftDayDetails } from '../../shifts/components/shift-day-details';
import { ShiftTradeCard } from '../../shifts/components/shift-trade-card';
import { getShiftErrorKey } from '../../shifts/lib/shift-rules';
import strings from '../i18n.en.json';
import { CLEAR_LABOR_RULE_GATE, gateFromCheck, gateFromOutcome, gateHoldsConfirm, laborRuleKindKey, laborRuleSeverityLabel, orderFindings } from '../lib/labor-rule-gate';

const q = { includeHiddenElements: true } as const;

const FLAGS = { 'Shifts.LaborRules': { enabled: true } };

const finding = (id: number, overrides: Partial<LaborRuleFindingData> = {}): LaborRuleFindingData => ({
  LaborRuleSetId: 1,
  RuleSetVersion: 1,
  LaborRuleId: id,
  Kind: LaborRuleKind.MinRestBetweenShifts,
  Severity: LaborRuleSeverity.RequireReason,
  Measured: 8,
  Limit: 10,
  Message: `Finding ${id}`,
  ...overrides,
});

const check = (overrides: Partial<CheckLaborRulesResultData> = {}): CheckLaborRulesResultData => ({ IsBlocked: false, NeedsReason: false, CanOverride: false, Findings: [], ...overrides });

const toasts = () => useToastStore.getState().toasts.map((toast) => `${toast.type}:${toast.title ? `${toast.title}|` : ''}${toast.message}`);

/** A day the member can sign up for, with one team (preselected). */
const signupDay = (id: string) => makeDay(id, { CanSignup: true, Needs: [{ GroupId: 'g1', GroupName: 'Station 1', GroupNeeds: [{ RoleId: 'r1', RoleName: 'EMT', Needed: 1 }], CanManage: false }] });

let actions: ReturnType<typeof mockShiftActions>;

const checkShiftDay = jest.fn(async (_shiftDayId: string): Promise<CheckLaborRulesResultData | null> => null);

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  actions = mockShiftActions();
  checkShiftDay.mockReset();
  checkShiftDay.mockResolvedValue(null);
  useLaborRulesStore.setState({ checkShiftDay, checksByDayId: {}, loading: {}, errors: {} });
  featureFlagsStore.setState({ flags: FLAGS, isLoaded: true });
  useAuthStore.setState({ userId: 'me' });
  useToastStore.getState().clearToasts();
  // Focus = mount (expo-router's focus effect without a navigator).
  jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
});

describe('labor rules lib', () => {
  it('reads an action answer: refused, held for a reason, notes or nothing', () => {
    const findings = [finding(1)];
    expect(gateFromOutcome({ errorCode: 'labor_rule_blocked', requiresReason: false, laborRuleFindings: findings })).toEqual({ stage: 'blocked', findings });
    expect(gateFromOutcome({ errorCode: 'requires_reason', requiresReason: true, laborRuleFindings: findings })).toEqual({ stage: 'reason', findings });
    // RequiresReason without the error code still asks for one.
    expect(gateFromOutcome({ errorCode: 'unknown', requiresReason: true, laborRuleFindings: [] }).stage).toBe('reason');
    expect(gateFromOutcome({ errorCode: null, requiresReason: false, laborRuleFindings: findings })).toEqual({ stage: 'notes', findings });
    expect(gateFromOutcome({ errorCode: null, requiresReason: false, laborRuleFindings: [] })).toEqual(CLEAR_LABOR_RULE_GATE);
  });

  it('reads an advance check: a block an override can pass asks for a reason instead', () => {
    expect(gateFromCheck(null)).toEqual(CLEAR_LABOR_RULE_GATE);
    expect(gateFromCheck(check({ IsBlocked: true })).stage).toBe('blocked');
    expect(gateFromCheck(check({ IsBlocked: true, CanOverride: true })).stage).toBe('reason');
    expect(gateFromCheck(check({ NeedsReason: true })).stage).toBe('reason');
    expect(gateFromCheck(check({ Findings: [finding(2, { Severity: LaborRuleSeverity.Warn })] })).stage).toBe('notes');
    expect(gateFromCheck(check())).toEqual(CLEAR_LABOR_RULE_GATE);
  });

  it('holds the confirm while refused or while a reason is asked for and none is typed', () => {
    expect(gateHoldsConfirm('blocked', 'anything')).toBe(true);
    expect(gateHoldsConfirm('reason', '  ')).toBe(true);
    expect(gateHoldsConfirm('reason', 'Short staffed')).toBe(false);
    expect(gateHoldsConfirm('notes', '')).toBe(false);
    expect(gateHoldsConfirm('clear', '')).toBe(false);
  });

  it('names severities and rule kinds, most severe first', () => {
    expect(laborRuleSeverityLabel(LaborRuleSeverity.Block)).toEqual({ key: 'laborRules.severity.block', action: 'error' });
    expect(laborRuleSeverityLabel(LaborRuleSeverity.RequireReason)).toEqual({ key: 'laborRules.severity.require_reason', action: 'warning' });
    expect(laborRuleSeverityLabel(LaborRuleSeverity.Warn).key).toBe('laborRules.severity.warn');
    expect(laborRuleSeverityLabel(99).key).toBe('laborRules.severity.info');
    expect(laborRuleKindKey(LaborRuleKind.RollingAverageHours)).toBe('laborRules.kind.rolling_average_hours');
    expect(laborRuleKindKey(42)).toBe('laborRules.kind.other');
    const ordered = orderFindings([finding(1, { Severity: LaborRuleSeverity.Info }), finding(2, { Severity: LaborRuleSeverity.Block }), finding(3, { Severity: LaborRuleSeverity.Warn }), finding(4)]);
    expect(ordered.map((entry) => entry.LaborRuleId)).toEqual([2, 4, 3, 1]);
  });

  it('turns the labor rule refusals into their own messages', () => {
    expect(getShiftErrorKey('requires_reason')).toBe('laborRules.errors.requires_reason');
    expect(getShiftErrorKey('LABOR_RULE_BLOCKED')).toBe('laborRules.errors.labor_rule_blocked');
    expect(getShiftErrorKey('day_full')).not.toMatch(/^laborRules\./);
  });

  it('has every string it names, in the shared English translations too', () => {
    const prefixed = (prefix: string, values: Readonly<Record<string, string>>) => Object.fromEntries(Object.entries(values).map(([key, value]) => [`${prefix}${key}`, value]));
    const { severity, kind, errors, ...top } = commonEnglish.laborRules;

    for (const level of Object.values(LaborRuleSeverity)) expect(Object.keys(strings)).toContain(laborRuleSeverityLabel(level).key);

    for (const ruleKind of [...Object.values(LaborRuleKind), 0]) expect(Object.keys(strings)).toContain(laborRuleKindKey(ruleKind));
    expect({ ...prefixed('laborRules.', top), ...prefixed('laborRules.severity.', severity), ...prefixed('laborRules.kind.', kind), ...prefixed('laborRules.errors.', errors) }).toEqual(strings);
  });
});

describe('labor rules on a shift sign-up', () => {
  it('checks the day first, asks for a reason and sends it with the sign-up', async () => {
    checkShiftDay.mockResolvedValue(check({ NeedsReason: true, Findings: [finding(5, { Message: 'Only 8 hours of rest' })] }));
    useShiftsStore.setState({ shiftDaysById: { '812': signupDay('812') } });
    await render(<ShiftDayDetails shiftDayId="812" />);

    await fireEvent.press(screen.getByTestId('shift-day-signup-button'));
    await waitFor(() => expect(screen.getByTestId('shift-day-signup-labor-rules-reason-needed')).toBeTruthy());
    expect(checkShiftDay).toHaveBeenCalledWith('812');
    expect(screen.getByTestId('shift-day-signup-labor-rules-findings-5')).toHaveTextContent(/Only 8 hours of rest/);
    expect(screen.getByTestId('shift-day-signup-labor-rules-findings-5')).toHaveTextContent(/laborRules.severity.require_reason/);
    expect(screen.getByTestId('shift-day-signup-confirm')).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('shift-day-signup-labor-rules-reason'), '  Short staffed  ');
    expect(screen.getByTestId('shift-day-signup-confirm')).toBeEnabled();
    await fireEvent.press(screen.getByTestId('shift-day-signup-confirm'));
    await waitFor(() => expect(actions.signupForShift).toHaveBeenCalledWith('812', 'g1', 'Short staffed'));
    expect(toasts()).toContain('success:shifts.signup_success');
  });

  it('shows a refusal before sending and keeps the sign-up from going ahead', async () => {
    checkShiftDay.mockResolvedValue(check({ IsBlocked: true, Findings: [finding(6, { Severity: LaborRuleSeverity.Block, Kind: LaborRuleKind.MaxShiftLength, Message: '' })] }));
    useShiftsStore.setState({ shiftDaysById: { '812': signupDay('812') } });
    await render(<ShiftDayDetails shiftDayId="812" />);

    await fireEvent.press(screen.getByTestId('shift-day-signup-button'));
    await waitFor(() => expect(screen.getByTestId('shift-day-signup-labor-rules-blocked')).toBeTruthy());
    // A finding without a message is named by its rule kind.
    expect(screen.getByTestId('shift-day-signup-labor-rules-findings-6')).toHaveTextContent(/laborRules.kind.max_shift_length/);
    expect(screen.getByTestId('shift-day-signup-confirm')).toBeDisabled();
    expect(actions.signupForShift).not.toHaveBeenCalled();
  });

  it('asks for a reason when the sign-up itself is held for one, then sends it again with the reason', async () => {
    actions.signupForShift.mockResolvedValueOnce(failedOutcome('requires_reason', { requiresReason: true, laborRuleFindings: [finding(7)] }));
    useShiftsStore.setState({ shiftDaysById: { d1: signupDay('d1') } });
    await render(<ShiftDayDetails shiftDayId="d1" />);

    await fireEvent.press(screen.getByTestId('shift-day-signup-button'));
    // The advance check finds nothing to say here; the sign-up's own answer holds it.
    expect(checkShiftDay).toHaveBeenCalledWith('d1');
    await fireEvent.press(screen.getByTestId('shift-day-signup-confirm'));
    await waitFor(() => expect(screen.getByTestId('shift-day-signup-labor-rules-reason-needed')).toBeTruthy());
    expect(actions.signupForShift).toHaveBeenCalledWith('d1', 'g1');
    expect(toasts()).toContain('error:laborRules.errors.requires_reason');

    await fireEvent.changeText(screen.getByTestId('shift-day-signup-labor-rules-reason'), 'Covering for a sick call');
    await fireEvent.press(screen.getByTestId('shift-day-signup-confirm'));
    await waitFor(() => expect(actions.signupForShift).toHaveBeenLastCalledWith('d1', 'g1', 'Covering for a sick call'));
    await waitFor(() => expect(screen.getByTestId('shift-day-signup-button')).toBeTruthy());
  });

  it('shows the notes of a sign-up that went ahead', async () => {
    actions.signupForShift.mockResolvedValueOnce(okOutcome({ laborRuleFindings: [finding(8, { Severity: LaborRuleSeverity.Warn, Message: 'Sixth day in a row' })] }));
    useShiftsStore.setState({ shiftDaysById: { d1: signupDay('d1') } });
    await render(<ShiftDayDetails shiftDayId="d1" />);

    await fireEvent.press(screen.getByTestId('shift-day-signup-button'));
    await fireEvent.press(screen.getByTestId('shift-day-signup-confirm'));
    await waitFor(() => expect(toasts()).toContain('warning:laborRules.notes_title|Sixth day in a row'));
  });

  it('checks nothing and shows nothing without Shifts.LaborRules', async () => {
    featureFlagsStore.setState({ flags: { 'Shifts.LaborRules': { enabled: false } }, isLoaded: true });
    useShiftsStore.setState({ shiftDaysById: { '812': signupDay('812') } });
    await render(<ShiftDayDetails shiftDayId="812" />);

    await fireEvent.press(screen.getByTestId('shift-day-signup-button'));
    expect(checkShiftDay).not.toHaveBeenCalled();
    expect(screen.queryByTestId('shift-day-signup-labor-rules-checking')).toBeNull();
    expect(screen.getByTestId('shift-day-signup-confirm')).toBeEnabled();
  });

  it('drops an advance check that answers after the panel was closed', async () => {
    let answer: (value: CheckLaborRulesResultData) => void = () => undefined;
    checkShiftDay.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    useShiftsStore.setState({ shiftDaysById: { '812': signupDay('812') } });
    await render(<ShiftDayDetails shiftDayId="812" />);

    await fireEvent.press(screen.getByTestId('shift-day-signup-button'));
    expect(screen.getByTestId('shift-day-signup-labor-rules-checking')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('shift-day-signup-confirm-back'));
    await act(async () => answer(check({ IsBlocked: true })));

    await fireEvent.press(screen.getByTestId('shift-day-signup-button'));
    expect(screen.queryByTestId('shift-day-signup-labor-rules-blocked')).toBeNull();
  });
});

describe('labor rules on a trade', () => {
  it('finishing a trade held for a reason keeps the sheet open and sends the reason next time', async () => {
    const trade = makeTrade('t2', { Direction: ShiftTradeDirection.Outgoing, IsOpen: true, Users: [{ UserId: 'a1', Name: 'Alex', Declined: false, Offered: true, Reason: '', OfferedShifts: [] }] });
    const onAction = jest.fn();
    await render(<ShiftTradeCard trade={trade} onAction={onAction} />);
    await fireEvent.press(screen.getByTestId('trade-pick-t2-a1'));

    actions.finishTrade.mockResolvedValueOnce(failedOutcome('requires_reason', { requiresReason: true, laborRuleFindings: [finding(9)] }));
    const onClose = jest.fn();
    await render(<ShiftActionSheet action={onAction.mock.calls[0][0]} onClose={onClose} />);
    await fireEvent.press(screen.getByTestId('shift-action-confirm', q));
    await waitFor(() => expect(screen.getByTestId('shift-action-labor-rules-reason-needed', q)).toBeTruthy());
    expect(actions.finishTrade).toHaveBeenCalledWith('t2', 'a1', null);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('shift-action-confirm', q)).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('shift-action-labor-rules-reason', q), 'Agreed with the captain');
    await fireEvent.press(screen.getByTestId('shift-action-confirm', q));
    await waitFor(() => expect(actions.finishTrade).toHaveBeenLastCalledWith('t2', 'a1', null, 'Agreed with the captain'));
    expect(onClose).toHaveBeenCalled();
  });

  it('a refused trade approval says so and cannot be confirmed again', async () => {
    const trade = makeTrade('t5', { CanReview: true, Status: ShiftTradeStatus.PendingApproval, AcceptedUserId: 'a1', AcceptedUserName: 'Alex' });
    actions.reviewTrade.mockResolvedValueOnce(failedOutcome('labor_rule_blocked', { laborRuleFindings: [finding(10, { Severity: LaborRuleSeverity.Block })] }));
    const onClose = jest.fn();
    await render(<ShiftActionSheet action={{ kind: 'review-trade', trade, approve: true }} onClose={onClose} />);
    await fireEvent.press(screen.getByTestId('shift-action-confirm', q));
    await waitFor(() => expect(screen.getByTestId('shift-action-labor-rules-blocked', q)).toBeTruthy());
    expect(toasts()).toContain('error:laborRules.errors.labor_rule_blocked');
    expect(screen.getByTestId('shift-action-confirm', q)).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
