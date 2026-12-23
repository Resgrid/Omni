import { useCallDetailStore } from '@resgrid/data';
import { ProtectedRevealBar } from '@resgrid/features/data-protection';
import React, { useCallback } from 'react';

export interface CallRevealBarProps {
  callId: string;
}

/**
 * The shared reveal bar for a call. A reveal or conceal re-reads the call and every part of it that has been loaded: the
 * open tab reads its own part only when it mounts, so it would otherwise keep the values (or placeholders) it had.
 */
export const CallRevealBar: React.FC<CallRevealBarProps> = ({ callId }) => {
  const refresh = useCallback(async () => {
    const store = useCallDetailStore.getState();
    const loaded = store.details[callId];
    const live = { bypassCache: true };

    await Promise.all([
      store.fetchCallDetail(callId, live),
      loaded?.notes.length ? store.fetchCallNotes(callId, live) : undefined,
      loaded?.images ? store.fetchCallImages(callId, live) : undefined,
      loaded?.files ? store.fetchCallFiles(callId, live) : undefined,
      loaded?.audio ? store.fetchCallAudio(callId, live) : undefined,
      loaded?.siteInfo ? store.fetchCallSiteInfo(callId, live) : undefined,
      loaded?.locationHistory ? store.fetchCallLocationHistory(callId, live) : undefined,
    ]);
  }, [callId]);

  return <ProtectedRevealBar onRefresh={refresh} />;
};
