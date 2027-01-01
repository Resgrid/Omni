import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

const body = (config: { data?: unknown }) => JSON.parse(String(config.data));

describe('Shifts trade ledger (ShiftTradeLedger v4)', () => {
  it('reads the access, my ledger, a member’s ledger by query, the department ledger and the trade rules', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getTradeLedgerAccess(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/ShiftTradeLedger/GetTradeLedgerAccess' });
    await api.getMyTradeLedger(ctx);
    expect(lastRequest(adapter).url).toBe('/ShiftTradeLedger/GetMyTradeLedger');
    await api.getMemberTradeLedger(ctx, { userId: 'u-2' });
    expect(lastRequest(adapter).url).toBe('/ShiftTradeLedger/GetMemberTradeLedger?userId=u-2');
    await api.getDepartmentTradeLedger(ctx);
    expect(lastRequest(adapter).url).toBe('/ShiftTradeLedger/GetDepartmentTradeLedger');
    await api.getTradeRules(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/ShiftTradeLedger/GetTradeRules' });
  });

  it('forgives hours on a debt as JSON (all of them without Hours)', async () => {
    const { ctx, adapter } = createTestContext();

    await api.forgiveTradeHours(ctx, { EntryId: 41, Hours: 4.5 });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/ShiftTradeLedger/ForgiveTradeHours' });
    expect(body(lastRequest(adapter))).toEqual({ EntryId: 41, Hours: 4.5 });
    await api.forgiveTradeHours(ctx, { EntryId: 41, Hours: null });
    expect(body(lastRequest(adapter))).toEqual({ EntryId: 41, Hours: null });
  });
});
