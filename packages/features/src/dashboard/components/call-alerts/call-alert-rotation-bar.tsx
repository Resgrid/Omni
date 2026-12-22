import { useTranslation } from '@resgrid/i18n';
import { Text } from '@resgrid/ui';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useCallAlertsQueueStore } from '../../hooks/use-call-alerts-queue-store';
import { currentCallAlert, formatCountdown, rotationRemainingMs } from '../../lib/call-alerts';

export interface CallAlertRotationBarProps {
  rotationTimeMs: number;
  displayTimeMs: number;
  /** Larger text for a wall screen. */
  large: boolean;
}

/** Redraws the countdowns this often (the bar moves smoothly enough without animating every frame). */
const TICK_MS = 250;

const useNow = (intervalMs: number): number => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);

    return () => clearInterval(timer);
  }, [intervalMs]);

  return now;
};

/**
 * How long until the board moves on: with several calls up, a bar that empties over each call's turn and "Next call in
 * 12 s" (or "Paused"); with one, the bar empties over its display time. Always "Closes in m:ss" for the call on screen.
 * Ticks on its own, so the call details and the map above it do not redraw every quarter second.
 */
export const CallAlertRotationBar: React.FC<CallAlertRotationBarProps> = ({ rotationTimeMs, displayTimeMs, large }) => {
  const { t } = useTranslation();
  const now = useNow(TICK_MS);
  const entries = useCallAlertsQueueStore((state) => state.entries);
  const currentCallId = useCallAlertsQueueStore((state) => state.currentCallId);
  const rotationStartedAt = useCallAlertsQueueStore((state) => state.rotationStartedAt);
  const pausedRemainingMs = useCallAlertsQueueStore((state) => state.pausedRemainingMs);
  const queue = { entries, currentCallId, rotationStartedAt, pausedRemainingMs };
  const current = currentCallAlert(queue);
  const rotating = rotationRemainingMs(queue, now, rotationTimeMs);
  const closesIn = current ? Math.max(0, current.expiresAt - now) : 0;
  const fraction = rotating !== null ? rotating / rotationTimeMs : displayTimeMs > 0 ? closesIn / displayTimeMs : 0;
  const paused = pausedRemainingMs !== null;
  const nextLabel = rotating === null ? null : paused ? t('call_alerts.paused') : t('call_alerts.next_in', { seconds: Math.max(1, Math.ceil(rotating / 1000)) });
  const textClass = large ? 'text-xl text-typography-800' : 'text-sm text-typography-800';

  return (
    <View testID="call-alert-rotation">
      <View style={styles.track} className="bg-background-200" accessibilityElementsHidden={true} importantForAccessibility="no-hide-descendants">
        <View
          style={StyleSheet.flatten([styles.fill, { width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 1000) / 10}%` }])}
          className={paused ? 'bg-background-500' : 'bg-primary-500'}
          testID="call-alert-rotation-progress"
        />
      </View>
      <View style={styles.labels}>
        {nextLabel ? (
          <Text className={`${textClass} font-semibold`} testID="call-alert-next-in" accessibilityLiveRegion="none">
            {nextLabel}
          </Text>
        ) : null}
        <View style={styles.spacer} />
        <Text className={textClass} testID="call-alert-closes-in">
          {t('call_alerts.closes_in', { time: formatCountdown(closesIn) })}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  labels: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  spacer: { flex: 1 },
});
