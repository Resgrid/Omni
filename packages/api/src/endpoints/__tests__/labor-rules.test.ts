import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

const body = (config: { data?: unknown }) => JSON.parse(String(config.data));

describe('Shifts labor rules (LaborRules v4)', () => {
  it('reads the access and a shift day check, for the caller or a member', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getLaborRulesAccess(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/LaborRules/GetLaborRulesAccess' });
    await api.checkLaborRulesForShiftDay(ctx, { shiftDayId: 812 });
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/LaborRules/CheckShiftDay?shiftDayId=812' });
    await api.checkLaborRulesForShiftDay(ctx, { shiftDayId: 812, userId: 'user-b' });
    expect(lastRequest(adapter).url).toBe('/LaborRules/CheckShiftDay?shiftDayId=812&userId=user-b');
  });

  it('sends the labor rule reason with the Shifts actions it gates', async () => {
    const { ctx, adapter } = createTestContext();

    await api.signupForShiftDay(ctx, { ShiftDayId: 812, GroupId: 4, LaborRuleReason: 'Covering a vacancy' });
    expect(body(lastRequest(adapter))).toEqual({ ShiftDayId: 812, GroupId: 4, LaborRuleReason: 'Covering a vacancy' });
    await api.assignToShiftDay(ctx, { ShiftDayId: 812, UserId: 'user-b', GroupId: 4, LaborRuleReason: 'Only qualified driver' });
    expect(body(lastRequest(adapter))).toEqual({ ShiftDayId: 812, UserId: 'user-b', GroupId: 4, LaborRuleReason: 'Only qualified driver' });
    await api.finishShiftTrade(ctx, { ShiftSignupTradeId: 9, AcceptedUserId: 'user-b', TargetShiftSignupId: null, LaborRuleReason: 'Agreed swap' });
    expect(body(lastRequest(adapter))).toMatchObject({ ShiftSignupTradeId: 9, LaborRuleReason: 'Agreed swap' });
    await api.reviewShiftTrade(ctx, { ShiftSignupTradeId: 9, Approve: true, Note: '', LaborRuleReason: 'Approved by chief' });
    expect(body(lastRequest(adapter))).toMatchObject({ ShiftSignupTradeId: 9, Approve: true, LaborRuleReason: 'Approved by chief' });
  });
});
