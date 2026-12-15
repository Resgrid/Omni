import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

describe('Shifts coverage look-ahead (Coverage v4)', () => {
  it('reads the access, the look-ahead by days and the open alerts by days ahead', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getCoverageAccess(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Coverage/GetCoverageAccess' });
    await api.getCoverageLookAhead(ctx, { days: 14 });
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Coverage/GetLookAhead?days=14' });
    await api.getCoverageLookAhead(ctx, { days: 7, groupId: 3 });
    expect(lastRequest(adapter).url).toBe('/Coverage/GetLookAhead?days=7&groupId=3');
    await api.getCoverageOpenAlerts(ctx, { daysAhead: 13 });
    expect(lastRequest(adapter).url).toBe('/Coverage/GetOpenAlerts?daysAhead=13');
  });
});
