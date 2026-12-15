import { createRealtimeRefetch, onRealtimeEvent, type RealtimeFetcher, useRealtimeRefetch } from '@resgrid/realtime';
import { useEffect, useRef } from 'react';

import { rosterPingMatches } from '../lib/board-model';

/**
 * Reads the day board again (single flight, cache-bypassing) when a `shiftRosterUpdated` ping is about this day (its id, or a shift-wide
 * change with no id) and after the hub rejoins (`eventingHubJoined`: the hub replays nothing). Pings for other days are ignored.
 */
export function useBoardRefetch(shiftDayId: string, fetcher: RealtimeFetcher, enabled: boolean = true): void {
  const fetcherRef = useRef(fetcher);

  useEffect(() => {
    fetcherRef.current = fetcher;
  }, [fetcher]);

  useRealtimeRefetch(['eventingHubJoined'], fetcher, enabled);

  useEffect(() => {
    if (!enabled) return undefined;
    const refetch = createRealtimeRefetch((context) => fetcherRef.current(context), 'shift board refetch');

    return onRealtimeEvent('shiftRosterUpdated', (id) => {
      if (rosterPingMatches(id, shiftDayId)) void refetch();
    });
  }, [shiftDayId, enabled]);
}
