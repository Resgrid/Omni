import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

const body = (config: { data?: unknown }) => JSON.parse(String(config.data));

describe('Shifts emergency recall (Recalls v4)', () => {
  it('reads the recalls, a console and my recalls by query', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getRecalls(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Recalls/GetRecalls' });
    await api.getRecalls(ctx, { days: 7 });
    expect(lastRequest(adapter).url).toBe('/Recalls/GetRecalls?days=7');
    await api.getRecall(ctx, { recallId: 12 });
    expect(lastRequest(adapter).url).toBe('/Recalls/GetRecall?recallId=12');
    await api.getMyRecalls(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Recalls/GetMyRecalls' });
  });

  it('posts a start, a poll, a close and an answer as JSON', async () => {
    const { ctx, adapter } = createTestContext();
    const input = { Message: 'Structure fire, all off-duty report', ReportTo: 'Station 1', GroupId: 4, RoleIds: [2, 3], NeededCount: 6, Channels: 3, IncludeOnDuty: false };

    await api.startRecall(ctx, input);
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Recalls/StartRecall' });
    expect(body(lastRequest(adapter))).toEqual(input);
    await api.startDeploymentPoll(ctx, { ...input, DeploymentId: 'dep-1' });
    expect(lastRequest(adapter).url).toBe('/Recalls/StartDeploymentPoll');
    await api.closeRecall(ctx, { RecallId: 12, StandDown: true });
    expect(lastRequest(adapter).url).toBe('/Recalls/CloseRecall');
    expect(body(lastRequest(adapter))).toEqual({ RecallId: 12, StandDown: true });

    await api.respondToRecall(ctx, { Token: 'feedbeef', Coming: true, EtaMinutes: 15 });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Recalls/Respond' });
    expect(body(lastRequest(adapter))).toEqual({ Token: 'feedbeef', Coming: true, EtaMinutes: 15 });
    await api.respondToRecall(ctx, { RecallId: 12, Coming: false });
    expect(body(lastRequest(adapter))).toEqual({ RecallId: 12, Coming: false });
  });
});
