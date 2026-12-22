import { useHasModule } from '@resgrid/config';
import React, { useEffect, useState } from 'react';

import { useCallAlertSettings } from '../../hooks/use-call-alert-settings-store';
import { useCallAlertWatcher } from '../../hooks/use-call-alert-watcher';
import { useCallAlertsQueueStore } from '../../hooks/use-call-alerts-queue-store';
import { type CallAlertSettings, nextCallAlertChangeAt, rotationMs } from '../../lib/call-alerts';
import { CallAlertOverlay } from './call-alert-overlay';

/**
 * Moves the overlay on by itself: one timer, set for the next thing that changes (the next call's turn, or a call
 * reaching its display time), then set again. A timer that fires early (timers and the wall clock drift by a millisecond
 * or two) changes nothing in the queue, so it is set again for the time left.
 */
const useCallAlertClock = (settings: CallAlertSettings, enabled: boolean): void => {
  const entries = useCallAlertsQueueStore((state) => state.entries);
  const currentCallId = useCallAlertsQueueStore((state) => state.currentCallId);
  const rotationStartedAt = useCallAlertsQueueStore((state) => state.rotationStartedAt);
  const pausedRemainingMs = useCallAlertsQueueStore((state) => state.pausedRemainingMs);
  const rotationTimeMs = rotationMs(settings);
  const [earlyFires, setEarlyFires] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    const now = Date.now();
    const at = nextCallAlertChangeAt({ entries, currentCallId, rotationStartedAt, pausedRemainingMs }, now, rotationTimeMs);

    if (at === null) return undefined;

    const timer = setTimeout(
      () => {
        const later = Date.now();
        const queue = useCallAlertsQueueStore.getState();

        queue.prune(later);
        queue.rotate(later, rotationTimeMs);

        if (later < at) setEarlyFires((count) => count + 1);
      },
      Math.max(0, at - now)
    );

    return () => clearTimeout(timer);
  }, [currentCallId, earlyFires, enabled, entries, pausedRemainingMs, rotationStartedAt, rotationTimeMs]);
};

const CallAlertsWatch: React.FC = () => {
  const settings = useCallAlertSettings();
  const hasAlerts = useCallAlertsQueueStore((state) => state.entries.length > 0);

  useCallAlertWatcher(settings, settings.enabled);
  useCallAlertClock(settings, settings.enabled);

  // Turning alerts off takes down what is up; so does leaving (sign-out unmounts the shell).
  useEffect(() => {
    if (!settings.enabled) useCallAlertsQueueStore.getState().clear();
  }, [settings.enabled]);
  useEffect(() => () => useCallAlertsQueueStore.getState().clear(), []);

  return settings.enabled && hasAlerts ? <CallAlertOverlay settings={settings} /> : null;
};

/**
 * Station call alerts (BigBoard dashboard module), mounted once as a shell overlay: while they are on (Settings → Call
 * alerts) a new call comes up full screen with its details, who is dispatched from this board's station and the drive
 * from the station, rotating through several calls. Inert in apps without the dashboard module.
 */
export const CallAlertsHost: React.FC = () => (useHasModule('dashboard') ? <CallAlertsWatch /> : null);
