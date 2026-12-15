import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

const body = (config: { data?: unknown }) => JSON.parse(String(config.data));

describe('Shifts availability (Availability v4)', () => {
  it('reads the access, my windows and the team view by local dates', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getAvailabilityAccess(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Availability/GetAvailabilityAccess' });
    await api.getMyAvailability(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Availability/GetMyAvailability' });
    await api.getTeamAvailability(ctx, { from: '2026-12-07', to: '2026-12-20' });
    expect(lastRequest(adapter).url).toBe('/Availability/GetTeamAvailability?from=2026-12-07&to=2026-12-20');
    await api.getTeamAvailability(ctx);
    expect(lastRequest(adapter).url).toBe('/Availability/GetTeamAvailability');
  });

  it('saves and deletes a window as JSON', async () => {
    const { ctx, adapter } = createTestContext();
    const window = { MemberAvailabilityId: 0, Kind: 3, DaysOfWeek: 0, StartsOnUtc: '2026-12-07T18:00:00.000Z', EndsOnUtc: '2026-12-08T02:00:00.000Z', ResponseMinutes: 10 };

    await api.saveAvailability(ctx, window);
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Availability/SaveAvailability' });
    expect(body(lastRequest(adapter))).toEqual(window);
    await api.deleteAvailability(ctx, { MemberAvailabilityId: 12 });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Availability/DeleteAvailability' });
    expect(body(lastRequest(adapter))).toEqual({ MemberAvailabilityId: 12 });
  });
});
