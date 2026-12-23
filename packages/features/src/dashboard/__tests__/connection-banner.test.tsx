import './test-setup';

import { useNetInfo } from '@react-native-community/netinfo';
import { useRealtimeStore } from '@resgrid/realtime';
import { act, render, screen } from '@testing-library/react-native';
import React from 'react';

import { boardConnectionState, DashboardConnectionBanner, LIVE_UPDATES_GRACE_MS } from '../components/connection-banner';
import DashboardScreen from '../screens/dashboard';
import { stubDataStores } from './fixtures';

// SAFETY: `useIsOnline` reads only these two fields of the network state.
const setOnline = (isOnline: boolean) => jest.mocked(useNetInfo).mockReturnValue({ isConnected: isOnline, isInternetReachable: isOnline } as never);

const setLive = (joined: boolean) => {
  const { hubs } = useRealtimeStore.getState();

  useRealtimeStore.setState({ hubs: { ...hubs, eventing: { status: joined ? 'connected' : 'disconnected', joined, joinedAt: joined ? 1 : 0 } }, outages: {} });
};

const banner = () => screen.queryByTestId('dashboard-connection-banner');

beforeEach(() => {
  setOnline(true);
  setLive(true);
});

describe('boardConnectionState', () => {
  const base = { isOnline: true, isLive: false, notLiveSince: 0, isExhausted: false, now: 0 };

  it('is offline without a network, whatever the hub says', () => {
    expect(boardConnectionState({ ...base, isOnline: false, isLive: true })).toBe('offline');
  });

  it('waits out a reconnect before saying live updates are down, unless every retry failed', () => {
    expect(boardConnectionState({ ...base, isLive: true })).toBe('live');
    expect(boardConnectionState({ ...base, now: LIVE_UPDATES_GRACE_MS - 1 })).toBe('live');
    expect(boardConnectionState({ ...base, now: LIVE_UPDATES_GRACE_MS })).toBe('paused');
    expect(boardConnectionState({ ...base, isExhausted: true })).toBe('paused');
  });
});

describe('DashboardConnectionBanner', () => {
  it('stays hidden while the board is live', async () => {
    await render(<DashboardConnectionBanner />);
    expect(banner()).toBeNull();
  });

  it('says the board shows its last data when it starts offline, without a time it does not know', async () => {
    setOnline(false);
    await render(<DashboardConnectionBanner />);
    expect(screen.getByTestId('dashboard-connection-banner-offline')).toHaveTextContent(/^dashboard\.connection\.offline(?!_since)/);
  });

  it('says since when once the connection drops, and goes away when it is back', async () => {
    const now = () => Date.UTC(2026, 10, 1, 18, 0);

    const { rerender } = await render(<DashboardConnectionBanner now={now} />);

    setOnline(false);
    await rerender(<DashboardConnectionBanner now={now} />);
    expect(screen.getByTestId('dashboard-connection-banner-offline')).toHaveTextContent(/^dashboard\.connection\.offline_since/);

    setOnline(true);
    await rerender(<DashboardConnectionBanner now={now} />);
    expect(banner()).toBeNull();
  });

  it('says by itself that live updates are down once the hub has been out past the grace period', async () => {
    jest.useFakeTimers();

    try {
      await render(<DashboardConnectionBanner />);
      await act(() => setLive(false));
      await act(() => jest.advanceTimersByTime(LIVE_UPDATES_GRACE_MS - 5_000));
      expect(banner()).toBeNull();

      await act(() => jest.advanceTimersByTime(5_000));
      expect(screen.getByTestId('dashboard-connection-banner-paused')).toHaveTextContent(/^dashboard\.connection\.paused_since/);

      await act(() => setLive(true));
      expect(banner()).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows on the board, also when the toolbar is off', async () => {
    stubDataStores();
    setOnline(false);
    await render(<DashboardScreen showToolbar={false} />);
    expect(banner()).toBeTruthy();
  });
});
