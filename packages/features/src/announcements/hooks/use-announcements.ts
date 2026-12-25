import { useAppLifecycle } from '@resgrid/core/lifecycle/app-lifecycle';
import { dataNow, selectCurrentAnnouncement, useAnnouncementsStore } from '@resgrid/data';
import type { ActiveAnnouncementResultData } from '@resgrid/models';
import { onPushReceived, parseEventCode, registerAlertSuppressor } from '@resgrid/notifications';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/** How often an open app asks again: a department may publish without a push, and an announcement may end while it shows. */
export const ANNOUNCEMENTS_REFRESH_MS = 5 * 60 * 1000;

/** On web `useAppLifecycle` is always active, so a tab coming back into view is watched here. Returns the stop function. */
function onTabShown(listener: () => void): () => void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return () => undefined;

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') listener();
  };

  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => document.removeEventListener('visibilitychange', onVisibilityChange);
}

/**
 * Keeps the member's open announcements current for the signed-in shell (mount once): read at the start, on every return to
 * the foreground, every five minutes while the app is open, and when an announcement's push arrives. That push raises no
 * modal of its own while the app is open: the announcement itself comes up.
 */
export function useAnnouncementsSync(): void {
  const { isActive } = useAppLifecycle();

  useEffect(() => {
    if (!isActive) return undefined;

    const refresh = () => void useAnnouncementsStore.getState().fetchActive();
    const timer = setInterval(refresh, ANNOUNCEMENTS_REFRESH_MS);

    const stopPushes = onPushReceived((notification) => {
      if (parseEventCode(notification.eventCode).kind === 'announcement') refresh();
    });

    const stopTab = onTabShown(refresh);

    refresh();

    return () => {
      clearInterval(timer);
      stopTab();
      stopPushes();
    };
  }, [isActive]);

  useEffect(() => registerAlertSuppressor('announcements', (alert) => alert.channel === 'modal' && alert.kind === 'announcement'), []);
}

/** The announcement to show now, or null. One that ends while it is up goes at its end. */
export function useCurrentAnnouncement(): ActiveAnnouncementResultData | null {
  const announcements = useAnnouncementsStore((state) => state.announcements);
  const closed = useAnnouncementsStore((state) => state.closed);
  const [, setTick] = useState(0);
  const { isActive } = useAppLifecycle();

  useEffect(() => {
    if (!isActive || announcements.length === 0) return undefined;
    const timer = setInterval(() => setTick((tick) => tick + 1), 30_000);

    return () => clearInterval(timer);
  }, [announcements.length, isActive]);

  return selectCurrentAnnouncement({ announcements, closed }, dataNow());
}
