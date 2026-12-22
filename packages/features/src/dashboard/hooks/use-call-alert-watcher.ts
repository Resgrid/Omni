import { useCallsStore, usePersonnelStore } from '@resgrid/data';
import { type RealtimeEventName, useRealtimeRefetch } from '@resgrid/realtime';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { baselineSeenCalls, type CallAlertSettings, displayMs, selectCallAlerts, stationGroupIds } from '../lib/call-alerts';
import { useCallAlertsQueueStore } from './use-call-alerts-queue-store';

/** Call events that can bring a new call, or a station added to one, or end one. */
const CALL_EVENTS: readonly RealtimeEventName[] = ['callAdded', 'callsUpdated', 'callClosed', 'eventingHubJoined'];

/** A scheduled call goes out, or a waiting call ages out, without any push: the open calls are looked at again this often. */
export const CALL_ALERT_RECHECK_MS = 15 * 1000;

/**
 * Watches the department's open calls for new ones while call alerts are on (BigBoard, mounted by the overlay host) and
 * puts each new call that alerts on the overlay. Realtime pings re-read the calls bypassing caches, and the dispatches
 * of every call still waiting on the station (a dispatcher can add the station after saving the call) are read again
 * with them. The calls open when watching starts are the baseline: only calls that come in afterwards alert.
 */
export function useCallAlertWatcher(settings: CallAlertSettings, enabled: boolean): void {
  const calls = useCallsStore((state) => state.calls);
  const callsLoaded = useCallsStore((state) => state.fetchedAt.calls !== undefined);
  const dispatches = useCallsStore((state) => state.callDispatches);
  const groups = usePersonnelStore((state) => state.groups);
  const stationIds = useMemo(() => stationGroupIds(settings.stationGroupId, groups), [groups, settings.stationGroupId]);
  // null until the baseline is taken (from the first calls this board has); reset whenever watching stops.
  const seenRef = useRef<Set<string> | null>(null);
  const waitingRef = useRef<string[]>([]);
  const [recheck, setRecheck] = useState(0);

  useEffect(() => {
    if (!enabled) {
      seenRef.current = null;
      waitingRef.current = [];

      return undefined;
    }

    void useCallsStore.getState().fetchCalls();
    void useCallsStore.getState().fetchCallPriorities();
    void usePersonnelStore.getState().fetchGroups();
    const timer = setInterval(() => setRecheck((value) => value + 1), CALL_ALERT_RECHECK_MS);

    return () => clearInterval(timer);
  }, [enabled]);

  const refresh = useCallback(async () => {
    await useCallsStore.getState().fetchCalls({ bypassCache: true });
    const open = new Set(useCallsStore.getState().calls.map((call) => call.CallId));
    // Waiting calls may have the station by now, and the calls on screen may have more units on them.
    const shown = useCallAlertsQueueStore.getState().entries.map((entry) => entry.callId);
    const reread = [...new Set([...waitingRef.current, ...shown])].filter((id) => open.has(id));

    if (reread.length > 0) await useCallsStore.getState().fetchCallDispatches(reread, { bypassCache: true });
  }, []);

  useRealtimeRefetch(CALL_EVENTS, refresh, enabled);

  useEffect(() => {
    if (!enabled || !callsLoaded) return;
    const now = Date.now();
    const queue = useCallAlertsQueueStore.getState();

    if (seenRef.current === null) {
      seenRef.current = baselineSeenCalls(calls, now);

      return;
    }

    const seen = seenRef.current;
    const selection = selectCallAlerts({ calls, seen, now, settings, stationIds, dispatches });

    for (const id of selection.skip) seen.add(id);

    for (const id of selection.alert) {
      seen.add(id);
      queue.enqueue(id, now, displayMs(settings));
    }

    waitingRef.current = selection.waiting;

    if (selection.needsDispatches.length > 0) void useCallsStore.getState().fetchCallDispatches(selection.needsDispatches);
    // Closed calls leave the overlay, and the seen list keeps only open calls (it never grows past the board's calls).
    const open = new Set(calls.map((call) => call.CallId));

    queue.prune(now, open);

    for (const id of [...seen]) if (!open.has(id)) seen.delete(id);
  }, [calls, callsLoaded, dispatches, enabled, recheck, settings, stationIds]);
}
