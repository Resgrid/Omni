import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

describe('department announcements (Announcements v4)', () => {
  it('reads the open ones and acknowledges a revision with the device time', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getActiveAnnouncements(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Announcements/GetActive' });

    const input = { AnnouncementId: 41, Revision: 2, AcknowledgedOn: '2026-07-04T09:00:00.000Z' };
    await api.acknowledgeAnnouncement(ctx, input);
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Announcements/Acknowledge' });
    expect(JSON.parse(String(lastRequest(adapter).data))).toEqual(input);
  });
});
