import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

describe('Workforce Pro Hiring Assistant ranking lists, the member side (CallbackLists v4)', () => {
  it('reads the access, my lists and my offer history (with an optional take)', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getCallbackListAccess(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/CallbackLists/GetAccess' });
    await api.getMyCallbackLists(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/CallbackLists/GetMyLists' });
    await api.getMyOfferHistory(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/CallbackLists/GetMyOfferHistory' });
    await api.getMyOfferHistory(ctx, { take: 25 });
    expect(lastRequest(adapter).url).toBe('/CallbackLists/GetMyOfferHistory?take=25');
  });

  it('defines only the member routes (the list managers stay on the website)', () => {
    expect(Object.keys(api.callbackListsEndpoints).sort()).toEqual(['getCallbackListAccess', 'getMyCallbackLists', 'getMyOfferHistory']);
  });
});
