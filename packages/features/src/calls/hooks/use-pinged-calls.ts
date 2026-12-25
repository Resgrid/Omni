import { useCallsStore } from '@resgrid/data';
import { useRealtimeEvent } from '@resgrid/realtime';
import { useCallback, useRef } from 'react';

/** What call pings asked to read again: the calls they name, or every open call (a ping without an id, a hub join). */
interface PingedCalls {
  all: boolean;
  ids: Set<string>;
}

const noPingedCalls = (): PingedCalls => ({ all: false, ids: new Set() });

/**
 * Re-reads the dispatches of the open calls that call pings were about since the last read, past the store's per-call
 * cache (`all`: every open call, a refresh by hand). Each call is its own request, so the others keep their copy. Call the
 * returned function once the calls are in: a new call's own ping is then among the open ones.
 */
export function usePingedCallDispatches(enabled: boolean): (options?: { all?: boolean }) => Promise<void> {
  const pinged = useRef(noPingedCalls());

  const note = (callId: string | null): void => {
    if (callId) pinged.current.ids.add(callId);
    else pinged.current.all = true;
  };

  useRealtimeEvent('callsUpdated', note, enabled);
  useRealtimeEvent('callAdded', note, enabled);
  useRealtimeEvent('eventingHubJoined', () => note(null), enabled);

  return useCallback(async (options) => {
    const { all, ids } = pinged.current;
    pinged.current = noPingedCalls();
    const store = useCallsStore.getState();
    const open = store.calls.map((call) => call.CallId);
    const changed = all || options?.all ? open : open.filter((id) => ids.has(id));

    if (changed.length > 0) await store.fetchCallDispatches(changed, { bypassCache: true });
  }, []);
}
