import './test-setup';

import type { getCallRoute } from '@resgrid/api';
import { renderHook, waitFor } from '@testing-library/react-native';

import { resetStationRoutes, STATION_ROUTE_CACHE_LIMIT, STATION_ROUTE_RETRY_MS, useStationCallRoute } from '../hooks/use-station-call-route';
import type { LonLat } from '../lib/call-alerts';

type RouteContext = Parameters<typeof getCallRoute>[0];

type RouteQuery = Parameters<typeof getCallRoute>[1];

// The server has no route: the answer is kept (for the retry time) like any other.
const mockGetCallRoute = jest.fn(async (_query: RouteQuery) => ({ Data: null }));

let mockHasApiContext = true;

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  getCallRoute: (_context: RouteContext, query: RouteQuery) => mockGetCallRoute(query),
}));

jest.mock('@resgrid/data', () => ({
  ...jest.requireActual('@resgrid/data'),
  hasDataApiContext: () => mockHasApiContext,
  getDataApiContext: () => ({}),
}));

const STATION: LonLat = [-119.8, 39.5];

/** Shows the call's route until its answer is in, then leaves. */
const visit = async (callId: string): Promise<void> => {
  const { result, unmount } = await renderHook(() => useStationCallRoute(callId, STATION, 'en', true));

  await waitFor(() => expect(result.current.status).toBe('unavailable'));
  await unmount();
};

const requestsFor = (callId: string): number => mockGetCallRoute.mock.calls.filter(([query]) => query.callId === callId).length;

beforeEach(() => {
  resetStationRoutes();
  mockHasApiContext = true;
  mockGetCallRoute.mockClear();
});

afterEach(() => jest.restoreAllMocks());

describe('the station route cache', () => {
  it('asks once per call while its answer is fresh, and again once it expired', async () => {
    await visit('1');
    await visit('1');
    expect(requestsFor('1')).toBe(1);

    const later = Date.now() + STATION_ROUTE_RETRY_MS + 1;

    jest.spyOn(Date, 'now').mockReturnValue(later);
    await visit('1');
    expect(requestsFor('1')).toBe(2);
  });

  it('drops the oldest routes past its limit', async () => {
    for (let id = 0; id <= STATION_ROUTE_CACHE_LIMIT; id += 1) await visit(String(id));
    await visit(String(STATION_ROUTE_CACHE_LIMIT));
    expect(requestsFor(String(STATION_ROUTE_CACHE_LIMIT))).toBe(1);
    await visit('0');
    expect(requestsFor('0')).toBe(2);
  });

  it('forgets every route on sign-out, including an answer still on its way', async () => {
    await visit('1');
    let answer: () => void = () => undefined;

    mockGetCallRoute.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ Data: null });
        })
    );
    const pending = await renderHook(() => useStationCallRoute('2', STATION, 'en', true));

    await waitFor(() => expect(requestsFor('2')).toBe(1));
    resetStationRoutes();
    answer();
    await waitFor(() => expect(pending.result.current.status).toBe('unavailable'));
    await pending.unmount();

    await visit('1');
    await visit('2');
    expect(requestsFor('1')).toBe(2);
    expect(requestsFor('2')).toBe(2);
  });

  it('asks for nothing while disabled', async () => {
    const { result } = await renderHook(() => useStationCallRoute('1', STATION, 'en', true, false));

    expect(result.current.status).toBe('idle');
    expect(mockGetCallRoute).not.toHaveBeenCalled();
  });

  it('is idle, not loading, without an API context', async () => {
    mockHasApiContext = false;
    const { result } = await renderHook(() => useStationCallRoute('1', STATION, 'en', true));

    expect(result.current.status).toBe('idle');
    expect(mockGetCallRoute).not.toHaveBeenCalled();
  });
});
