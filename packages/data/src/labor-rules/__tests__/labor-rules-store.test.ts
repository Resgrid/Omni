import * as api from '@resgrid/api';
import { type CheckLaborRulesResultData, type LaborRuleFindingData, LaborRuleSeverity, type ShiftActionResult } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, httpError, networkError, ok } from '../../__tests__/helpers';
import { useShiftsStore } from '../../shifts/shifts-store';
import { useLaborRulesStore } from '../labor-rules-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    checkLaborRulesForShiftDay: jest.fn(),
    signupForShiftDay: jest.fn(),
    assignToShiftDay: jest.fn(),
    finishShiftTrade: jest.fn(),
    reviewShiftTrade: jest.fn(),
    getTodaysShifts: jest.fn(),
    getMyShifts: jest.fn(),
    getShiftDaysForDateRange: jest.fn(),
    getShiftTrades: jest.fn(),
    getOpenShiftTrades: jest.fn(),
    getPendingApprovals: jest.fn(),
    getOnDutyPersonnel: jest.fn(),
  };
});

const finding = (overrides: Partial<LaborRuleFindingData> = {}): LaborRuleFindingData => ({
  LaborRuleSetId: 1,
  RuleSetVersion: 2,
  LaborRuleId: 3,
  Kind: 0,
  Severity: LaborRuleSeverity.Warn,
  Measured: 60,
  Limit: 56,
  Message: '60 hours in 7 days (limit 56)',
  ...overrides,
});

const check = (overrides: Partial<CheckLaborRulesResultData> = {}): CheckLaborRulesResultData => ({ IsBlocked: false, NeedsReason: false, CanOverride: false, Findings: [], ...overrides });

const reset = async () => {
  await defaultResetRegistry.getStoreResets().get('data.labor-rules')?.('logout');
};

/** A Shifts action reply as an endpoint mock resolves it. */
const shiftReply = (fields: Partial<ShiftActionResult>): never => {
  // SAFETY: every Shifts action endpoint answers the flat ShiftActionResult (sign-up's type extends it); the store reads only these fields.
  return { Id: '', ApprovalPending: false, ErrorCode: '', ...fields } as never;
};

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime({ variant: 'responder' });
  await reset();

  for (const read of [api.getTodaysShifts, api.getMyShifts, api.getShiftDaysForDateRange, api.getShiftTrades, api.getOpenShiftTrades, api.getOnDutyPersonnel]) {
    // SAFETY: the refresh after an action reads these lists; an empty envelope stands for each list type.
    jest.mocked(read).mockResolvedValue(ok([]) as never);
  }

  // SAFETY: a GetPendingApprovals envelope with no sign-ups and no trades.
  jest.mocked(api.getPendingApprovals).mockResolvedValue(ok({ Signups: [], Trades: [] }) as never);
});

describe('labor rules store: the advance check', () => {
  it('checks a shift day each time it is asked and keeps the last answer by day', async () => {
    jest.mocked(api.checkLaborRulesForShiftDay).mockResolvedValueOnce(ok(check({ NeedsReason: true, Findings: [finding({ Severity: LaborRuleSeverity.RequireReason })] })));
    expect(await useLaborRulesStore.getState().checkShiftDay(' 812 ')).toMatchObject({ NeedsReason: true });
    expect(api.checkLaborRulesForShiftDay).toHaveBeenCalledWith(expect.anything(), { shiftDayId: 812 });
    expect(useLaborRulesStore.getState().checksByDayId['812']).toMatchObject({ NeedsReason: true });

    jest.mocked(api.checkLaborRulesForShiftDay).mockResolvedValueOnce(ok(check()));
    expect(await useLaborRulesStore.getState().checkShiftDay('812')).toMatchObject({ NeedsReason: false });
    expect(api.checkLaborRulesForShiftDay).toHaveBeenCalledTimes(2);
  });

  it('answers null (and forgets the day) when the check cannot be read, and asks nothing for an id that is not a number', async () => {
    jest.mocked(api.checkLaborRulesForShiftDay).mockResolvedValueOnce(ok(check({ IsBlocked: true })));
    await useLaborRulesStore.getState().checkShiftDay('812');
    jest.mocked(api.checkLaborRulesForShiftDay).mockRejectedValueOnce(httpError(404));
    expect(await useLaborRulesStore.getState().checkShiftDay('812')).toBeNull();
    expect(useLaborRulesStore.getState().checksByDayId).toEqual({});

    jest.mocked(api.checkLaborRulesForShiftDay).mockRejectedValueOnce(networkError());
    expect(await useLaborRulesStore.getState().checkShiftDay('812')).toBeNull();

    expect(await useLaborRulesStore.getState().checkShiftDay('day-1')).toBeNull();
    expect(api.checkLaborRulesForShiftDay).toHaveBeenCalledTimes(3);
  });
});

describe('shifts store: labor rule results', () => {
  it('reads a request for a reason and the findings, and sends the reason only when there is one', async () => {
    jest
      .mocked(api.signupForShiftDay)
      .mockResolvedValueOnce(shiftReply({ ErrorCode: 'requires_reason', RequiresReason: true, LaborRuleFindings: [finding({ Severity: LaborRuleSeverity.RequireReason })], Status: 'failure' }));

    const asked = await useShiftsStore.getState().signupForShift('812', '4');

    expect(asked).toMatchObject({ success: false, errorCode: 'requires_reason', requiresReason: true, laborRuleFindings: [{ Severity: LaborRuleSeverity.RequireReason }] });
    expect(jest.mocked(api.signupForShiftDay).mock.calls[0]?.[1]).not.toHaveProperty('LaborRuleReason', expect.anything());

    jest.mocked(api.signupForShiftDay).mockResolvedValueOnce(shiftReply({ Id: 's9', LaborRuleFindings: [finding()], Status: 'success' }));

    const done = await useShiftsStore.getState().signupForShift('812', '4', '  Covering a vacancy ');

    expect(done).toMatchObject({ success: true, requiresReason: false, laborRuleFindings: [{ Severity: LaborRuleSeverity.Warn }] });
    expect(api.signupForShiftDay).toHaveBeenLastCalledWith(expect.anything(), { ShiftDayId: 812, GroupId: 4, LaborRuleReason: 'Covering a vacancy' });
  });

  it('reads a refusal, and sends the reason with assign, finish and review', async () => {
    jest.mocked(api.assignToShiftDay).mockResolvedValueOnce(shiftReply({ ErrorCode: 'labor_rule_blocked', LaborRuleFindings: [finding({ Severity: LaborRuleSeverity.Block })], Status: 'failure' }));
    expect(await useShiftsStore.getState().assignToShiftDay('812', 'user-b', '4', 'Only driver')).toMatchObject({ success: false, errorCode: 'labor_rule_blocked', requiresReason: false });
    expect(api.assignToShiftDay).toHaveBeenLastCalledWith(expect.anything(), { ShiftDayId: 812, UserId: 'user-b', GroupId: 4, LaborRuleReason: 'Only driver' });

    jest.mocked(api.finishShiftTrade).mockResolvedValueOnce(shiftReply({ Id: '9', Status: 'success' }));
    await useShiftsStore.getState().finishTrade('9', 'user-b', null, 'Agreed swap');
    expect(api.finishShiftTrade).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ ShiftSignupTradeId: 9, LaborRuleReason: 'Agreed swap' }));

    jest.mocked(api.reviewShiftTrade).mockResolvedValueOnce(shiftReply({ Id: '9', Status: 'success' }));
    const reviewed = await useShiftsStore.getState().reviewTrade('9', true, '', '   ');
    expect(reviewed).toMatchObject({ success: true, laborRuleFindings: [] });
    expect(api.reviewShiftTrade).toHaveBeenLastCalledWith(expect.anything(), { ShiftSignupTradeId: 9, Approve: true, Note: '' });
  });
});
