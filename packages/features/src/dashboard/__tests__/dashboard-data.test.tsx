import './test-setup';

import { useCallsStore } from '@resgrid/data';
import type { CallResultData } from '@resgrid/models';
import { emitRealtimeEvent } from '@resgrid/realtime';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useDashboardData } from '../hooks/use-dashboard-data';
import { stubDataStores } from './fixtures';

const OPEN = ['1', '2', '3'];

let mocks: ReturnType<typeof stubDataStores>;

beforeEach(() => {
  mocks = stubDataStores();
  // SAFETY: the hook reads only the ids of the open calls.
  useCallsStore.setState({ calls: OPEN.map((CallId) => ({ CallId }) as CallResultData) });
});

const ready = async (): Promise<void> => {
  await renderHook(() => useDashboardData(['calls']));
  await waitFor(() => expect(mocks.fetchCallDispatches).toHaveBeenCalledWith(OPEN, { bypassCache: false }));
  mocks.fetchCallDispatches.mockClear();
};

describe('useDashboardData: call pings', () => {
  it('reads the dispatches of the call a ping names past the cache, and leaves the others to it', async () => {
    await ready();
    await act(async () => emitRealtimeEvent('callsUpdated', '2'));

    await waitFor(() => expect(mocks.fetchCallDispatches).toHaveBeenCalledTimes(2));
    expect(mocks.fetchCallDispatches).toHaveBeenCalledWith(['2'], { bypassCache: true });
    expect(mocks.fetchCallDispatches).toHaveBeenCalledWith(['1', '3'], { bypassCache: false });
  });

  it('reads every open call again after a hub join, which replays nothing, or a ping without an id', async () => {
    await ready();
    await act(async () => emitRealtimeEvent('eventingHubJoined', { hub: 'eventing', rejoin: true, at: 1 }));
    await waitFor(() => expect(mocks.fetchCallDispatches).toHaveBeenCalledWith(OPEN, { bypassCache: true }));

    mocks.fetchCallDispatches.mockClear();
    await act(async () => emitRealtimeEvent('callsUpdated', null));
    await waitFor(() => expect(mocks.fetchCallDispatches).toHaveBeenCalledWith(OPEN, { bypassCache: true }));
  });
});
