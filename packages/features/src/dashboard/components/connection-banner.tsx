import { safeFormatDate } from '@resgrid/core/utils/dates';
import { useIsOnline } from '@resgrid/features/calls';
import { useTranslation } from '@resgrid/i18n';
import { useRealtimeStatus } from '@resgrid/realtime';
import { Text, View } from '@resgrid/ui';
import { CloudOff } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';

/** How long live updates may be down (a reconnect, a server restart) before the board says so. */
export const LIVE_UPDATES_GRACE_MS = 30_000;

const TICK_MS = 5_000;

export type BoardConnectionState = 'live' | 'offline' | 'paused';

export interface BoardConnectionInput {
  isOnline: boolean;
  /** The eventing hub is in its department group: live updates are flowing. */
  isLive: boolean;
  notLiveSince: number | null;
  /** The eventing hub spent every reconnection attempt. */
  isExhausted: boolean;
  now: number;
}

/**
 * Offline wins. Online, the board is `paused` once live updates have been down past the grace period, or every
 * reconnection attempt failed; until then it is still `live`.
 */
export const boardConnectionState = ({ isOnline, isLive, notLiveSince, isExhausted, now }: BoardConnectionInput): BoardConnectionState => {
  if (!isOnline) return 'offline';

  if (isLive) return 'live';

  return isExhausted || (notLiveSince !== null && now - notLiveSince >= LIVE_UPDATES_GRACE_MS) ? 'paused' : 'live';
};

/** When `isDown` last became true (epoch ms), null while it is false. `initial` is the answer when it starts out true. */
const useDownSince = (isDown: boolean, now: () => number, initial: () => number | null): number | null => {
  const [tracked, setTracked] = useState(() => ({ isDown, since: isDown ? initial() : null }));

  if (tracked.isDown !== isDown) setTracked({ isDown, since: isDown ? now() : null });

  return tracked.since;
};

const unknownStart = (): null => null;

interface BoardConnection {
  state: BoardConnectionState;
  /** When the connection was lost (epoch ms), null when the board started offline. */
  since: number | null;
}

const useBoardConnection = (now: () => number): BoardConnection => {
  const isOnline = useIsOnline();
  const { isLive, outages } = useRealtimeStatus();
  // Offline at start: the data is whatever the board stored last, from a time it does not know.
  const offlineSince = useDownSince(!isOnline, now, unknownStart);
  const notLiveSince = useDownSince(!isLive, now, now);
  const [, setTick] = useState(0);

  // Re-evaluate the grace period while live updates are down.
  useEffect(() => {
    if (isLive) return undefined;

    const timer = setInterval(() => setTick((tick) => tick + 1), TICK_MS);

    return () => clearInterval(timer);
  }, [isLive]);

  const state = boardConnectionState({ isOnline, isLive, notLiveSince, isExhausted: outages.eventing?.exhausted === true, now: now() });

  return { state, since: state === 'offline' ? offlineSince : notLiveSince };
};

export interface DashboardConnectionBannerProps {
  /** Clock, for tests. */
  now?: () => number;
}

/**
 * Tells whoever reads the wall display that it is not current: without a connection the board keeps showing the last data
 * it has, so this says it is offline, or online with live updates down past the grace period. Nothing while it is live.
 */
export const DashboardConnectionBanner: React.FC<DashboardConnectionBannerProps> = ({ now = Date.now }) => {
  const { t } = useTranslation();
  const { state, since } = useBoardConnection(now);

  if (state === 'live') return null;

  // With the date: a board can stay disconnected overnight.
  const time = since !== null ? safeFormatDate(since, 'MMM d, h:mm a', '') : '';
  const key = state === 'offline' ? 'dashboard.connection.offline' : 'dashboard.connection.paused';

  return (
    <View className="mx-3 my-1.5 flex-row items-center rounded-lg border border-warning-300 bg-warning-50 px-3 py-2" accessibilityRole="alert" accessibilityLiveRegion="polite" testID="dashboard-connection-banner">
      <View className="mr-2">
        <CloudOff size={18} color="#d97706" />
      </View>
      <Text className="flex-1 text-sm font-semibold text-warning-700" testID={`dashboard-connection-banner-${state}`}>
        {time ? t(`${key}_since`, { time }) : t(key)}
      </Text>
    </View>
  );
};
