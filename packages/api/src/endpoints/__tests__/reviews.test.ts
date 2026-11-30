import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

const body = (config: { data?: unknown }) => JSON.parse(String(config.data));

describe('Workforce Pro supervisor review (Reviews v4)', () => {
  it('reads the inbox, a completion’s review and a policy by query', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getReviewInbox(ctx, { perLane: 20 });
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Reviews/GetInbox?perLane=20' });
    await api.getReviewForCompletion(ctx, { completionId: 'c-1' });
    expect(lastRequest(adapter).url).toBe('/Reviews/GetForCompletion?completionId=c-1');
    await api.getReviewPolicy(ctx, { definitionId: 'd-1' });
    expect(lastRequest(adapter).url).toBe('/Reviews/GetPolicy?definitionId=d-1');
  });

  it('posts each decision at the revision read, the batch, the correction run and a policy as JSON', async () => {
    const { ctx, adapter } = createTestContext();

    for (const [action, path] of [
      [api.acknowledgeReview, '/Reviews/Acknowledge'],
      [api.approveReview, '/Reviews/Approve'],
      [api.returnReview, '/Reviews/Return'],
    ] as const) {
      await action(ctx, { ReviewId: 'r1', Revision: 2, Note: 'Fix item 4' });
      expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: path });
      expect(body(lastRequest(adapter))).toEqual({ ReviewId: 'r1', Revision: 2, Note: 'Fix item 4' });
    }

    await api.batchAcknowledgeReviews(ctx, { ReviewIds: ['r1', 'r2'] });
    expect(body(lastRequest(adapter))).toEqual({ ReviewIds: ['r1', 'r2'] });
    await api.startReviewCorrection(ctx, { ReviewId: 'r1' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Reviews/StartCorrection' });
    await api.saveReviewPolicy(ctx, { DefinitionId: 'd-1', Policy: 1, ReviewerKind: 1, ReviewerId: '5', DueMinutes: 60, AllowSubmitterReview: false, Revision: 0 });
    expect(lastRequest(adapter).url).toBe('/Reviews/SavePolicy');
  });
});
