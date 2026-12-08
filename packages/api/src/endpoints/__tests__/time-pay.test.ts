import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

const body = (config: { data?: unknown }) => JSON.parse(String(config.data));

describe('Workforce Pro time and pay (TimePay v4)', () => {
  it('reads access, my card by date, a card by path, the board, punches and balances by query', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getTimePayAccess(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/TimePay/GetAccess' });
    await api.getMyTimecard(ctx);
    expect(lastRequest(adapter).url).toBe('/TimePay/GetMyTimecard');
    await api.getMyTimecard(ctx, { date: '2026-11-20' });
    expect(lastRequest(adapter).url).toBe('/TimePay/GetMyTimecard?date=2026-11-20');
    await api.getTimecard(ctx, { id: 'c1' });
    expect(lastRequest(adapter).url).toBe('/TimePay/GetTimecard/c1');
    await api.getTimecardBoard(ctx, { payCalendarId: 'cal-1', date: '2026-12-01' });
    expect(lastRequest(adapter).url).toBe('/TimePay/GetBoard?payCalendarId=cal-1&date=2026-12-01');
    await api.getPunchStatus(ctx);
    expect(lastRequest(adapter).url).toBe('/TimePay/GetPunchStatus');
    await api.getPunches(ctx, { from: '2026-12-01', to: '2026-12-14', userId: 'u2' });
    expect(lastRequest(adapter).url).toBe('/TimePay/GetPunches?from=2026-12-01&to=2026-12-14&userId=u2');
    await api.getTimePayBalances(ctx, { bankId: 'b1' });
    expect(lastRequest(adapter).url).toBe('/TimePay/GetBalances?bankId=b1');
  });

  it('posts line changes, the comp election, overrides, sign-off and punches as JSON, and refreshes a card by path', async () => {
    const { ctx, adapter } = createTestContext();

    await api.saveTimeEntry(ctx, { TimecardId: 'c1', Entry: { WorkDate: '2026-12-02', Hours: 1.5, Source: 3, Revision: 0 } });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/TimePay/SaveEntry' });
    expect(body(lastRequest(adapter))).toEqual({ TimecardId: 'c1', Entry: { WorkDate: '2026-12-02', Hours: 1.5, Source: 3, Revision: 0 } });
    await api.excludeTimeEntry(ctx, { TimecardId: 'c1', EntryId: 'e1', Excluded: true, Reason: 'Twice' });
    expect(lastRequest(adapter).url).toBe('/TimePay/ExcludeEntry');
    await api.setCompElection(ctx, { TimecardId: 'c1', Hours: 4 });
    expect(body(lastRequest(adapter))).toEqual({ TimecardId: 'c1', Hours: 4 });
    await api.overrideFinding(ctx, { TimecardId: 'c1', FindingKey: '102:20261204', Reason: 'Recall' });
    expect(lastRequest(adapter).url).toBe('/TimePay/OverrideFinding');

    for (const [action, path] of [
      [api.submitTimecard, '/TimePay/SubmitTimecard'],
      [api.approveTimecard, '/TimePay/ApproveTimecard'],
      [api.returnTimecard, '/TimePay/ReturnTimecard'],
    ] as const) {
      await action(ctx, { TimecardId: 'c1', Revision: 3, Reason: null });
      expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: path });
      expect(body(lastRequest(adapter))).toEqual({ TimecardId: 'c1', Revision: 3, Reason: null });
    }

    await api.punch(ctx, { Kind: 0, Source: 1, Latitude: 39.5, Longitude: -119.8, AccuracyMeters: 12 });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/TimePay/Punch' });
    expect(body(lastRequest(adapter))).toEqual({ Kind: 0, Source: 1, Latitude: 39.5, Longitude: -119.8, AccuracyMeters: 12 });
    await api.refreshTimecard(ctx, { id: 'c1' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/TimePay/RefreshTimecard/c1' });
    await api.generateTimecards(ctx, { PeriodDate: '2026-12-01' });
    expect(lastRequest(adapter).url).toBe('/TimePay/GenerateTimecards');
  });
});
