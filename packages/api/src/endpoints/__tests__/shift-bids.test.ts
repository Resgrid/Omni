import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

const body = (config: { data?: unknown }) => JSON.parse(String(config.data));

describe('Workforce Pro bids, the member side (ShiftBids v4)', () => {
  it('reads access, my rounds and a round’s turn by path', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getShiftBidAccess(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/ShiftBids/GetAccess' });
    await api.getMyBidRounds(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/ShiftBids/GetMyRounds' });
    await api.getBidTurn(ctx, { roundId: '6f1c2a9e-0d4b-4e3a-9b7c-2f5d8e1a4c30' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/ShiftBids/GetTurn/6f1c2a9e-0d4b-4e3a-9b7c-2f5d8e1a4c30' });
  });

  it('posts a vacation pick, an option pick and finishing a turn as JSON', async () => {
    const { ctx, adapter } = createTestContext();

    await api.pickShiftBid(ctx, { RoundId: 'r1', StartDate: '2027-07-05', EndDate: '2027-07-09', RequestId: 'req-1' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/ShiftBids/Pick' });
    expect(body(lastRequest(adapter))).toEqual({ RoundId: 'r1', StartDate: '2027-07-05', EndDate: '2027-07-09', RequestId: 'req-1' });
    await api.pickShiftBid(ctx, { RoundId: 'r1', OptionId: 'o2', RequestId: 'req-2' });
    expect(body(lastRequest(adapter))).toEqual({ RoundId: 'r1', OptionId: 'o2', RequestId: 'req-2' });
    await api.finishBidTurn(ctx, { RoundId: 'r1' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/ShiftBids/FinishTurn' });
    expect(body(lastRequest(adapter))).toEqual({ RoundId: 'r1' });
  });
});
