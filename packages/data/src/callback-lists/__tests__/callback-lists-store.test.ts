import * as api from '@resgrid/api';
import type { MyCallbackPositionData, MyOfferHistoryData } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, httpError, networkError, ok } from '../../__tests__/helpers';
import { CALLBACK_HISTORY_TAKE, useCallbackListsStore } from '../callback-lists-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return { ...actual, getMyCallbackLists: jest.fn(), getMyOfferHistory: jest.fn() };
});

const position = (overrides: Partial<MyCallbackPositionData> = {}): MyCallbackPositionData => ({
  CallbackListId: 5,
  ListName: 'Engineer overtime',
  Style: 1,
  FillKinds: 1,
  Position: 3,
  RankedMembers: 12,
  Tier: 0,
  Hours: 24,
  IsExempt: false,
  PeriodStartedOn: '2026-01-01T00:00:00Z',
  Charges: [],
  ...overrides,
});

const historyRow = (overrides: Partial<MyOfferHistoryData> = {}): MyOfferHistoryData => ({
  VacancyOfferId: 9,
  OfferStatus: 2,
  CallbackListId: 5,
  ListName: 'Engineer overtime',
  ListRank: 3,
  CallbackListChargeId: 41,
  ChargeKind: 2,
  ChargeHours: 12,
  ChargeMoves: true,
  ChargedOnUtc: '2026-12-01T19:00:00Z',
  ...overrides,
});

const reset = async () => defaultResetRegistry.getStoreResets().get('data.callback-lists')?.('logout');

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime({ variant: 'responder' });
  await reset();
});

describe('callback lists store', () => {
  it('reads my lists and my offer history (the lists are available)', async () => {
    jest.mocked(api.getMyCallbackLists).mockResolvedValueOnce(ok([position()]));
    await useCallbackListsStore.getState().fetchMyLists();
    expect(useCallbackListsStore.getState()).toMatchObject({ availability: 'available', myLists: [{ CallbackListId: 5, Position: 3 }] });

    jest.mocked(api.getMyOfferHistory).mockResolvedValueOnce(ok([historyRow()]));
    await useCallbackListsStore.getState().fetchHistory();
    expect(api.getMyOfferHistory).toHaveBeenCalledWith(expect.anything(), { take: CALLBACK_HISTORY_TAKE });
    expect(useCallbackListsStore.getState().history).toEqual([expect.objectContaining({ CallbackListChargeId: 41 })]);
  });

  it('hides everything once a read answers 404 (Workforce Pro or the Hiring Assistant is off)', async () => {
    jest.mocked(api.getMyCallbackLists).mockResolvedValueOnce(ok([position()]));
    await useCallbackListsStore.getState().fetchMyLists();

    jest.mocked(api.getMyOfferHistory).mockRejectedValueOnce(httpError(404));
    expect(await useCallbackListsStore.getState().fetchHistory()).toBeNull();
    expect(useCallbackListsStore.getState()).toMatchObject({ availability: 'unavailable', myLists: null, history: null });
  });

  it('keeps my lists on screen when a refresh fails offline', async () => {
    jest.mocked(api.getMyCallbackLists).mockResolvedValueOnce(ok([position()]));
    await useCallbackListsStore.getState().fetchMyLists();
    jest.mocked(api.getMyCallbackLists).mockRejectedValueOnce(networkError());
    expect(await useCallbackListsStore.getState().fetchMyLists({ bypassCache: true })).toHaveLength(1);
    expect(useCallbackListsStore.getState().errors.lists?.code).toBe('network');
    expect(useCallbackListsStore.getState().availability).toBe('available');
  });

  it('forgets my place and history on sign-out', async () => {
    jest.mocked(api.getMyCallbackLists).mockResolvedValueOnce(ok([position()]));
    jest.mocked(api.getMyOfferHistory).mockResolvedValueOnce(ok([historyRow()]));
    await useCallbackListsStore.getState().fetchMyLists();
    await useCallbackListsStore.getState().fetchHistory();

    await reset();
    expect(useCallbackListsStore.getState()).toMatchObject({ availability: 'unknown', myLists: null, history: null });
  });
});
