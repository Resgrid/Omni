import { useHasModule } from '@resgrid/config';
import { useAppLifecycle } from '@resgrid/core/lifecycle/app-lifecycle';
import { useNow } from '@resgrid/core/lifecycle/use-now';
import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { useFireProtectionStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { cancelLocalRemindersByPrefix, reconcileLocalReminders } from '@resgrid/notifications';
import React, { useEffect, useMemo } from 'react';

import { useFireWatchVisibility } from '../hooks/use-fire-watch-visibility';
import { FIRE_WATCH_REMINDER_PREFIX, fireWatchReminders } from '../lib/round-reminders';

/** How often the member's watches are read again while the app is open (rounds recorded by a co-watcher move the due times). */
const REFRESH_MS = 5 * 60 * 1000;

/**
 * Keeps the device's fire watch round reminders matching the member's watches (Industrial ERT G3 FW3, G5 M5): one reminder per
 * planned round of every watch they hold, rebuilt whenever the watches sync (start-up, return to the app, after a round,
 * accept, hand-over or close) and cancelled when the module is unavailable here. Reminders reach the member with the app
 * closed or offline; the server's missed-round escalation does not depend on them. Renders nothing.
 */
const FireWatchRemindersHost: React.FC = () => {
  const { t } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const visibility = useFireWatchVisibility();
  const { isActive } = useAppLifecycle();
  const myWatches = useFireProtectionStore((state) => state.myWatches);
  const fetchedAt = useFireProtectionStore((state) => state.fetchedAt.mine ?? 0);
  // Re-read on each return to the app and every few minutes while open, whether or not the watches sync: offline for hours,
  // the watches on the device still plan the rounds after the reminders already delivered.
  const planFrom = useNow(REFRESH_MS, isActive && visibility === 'visible');

  // Read the member's watches on start and on every return to the foreground (and every few minutes while open).
  useEffect(() => {
    if (visibility !== 'visible' || !isActive) return undefined;
    void useFireProtectionStore.getState().fetchMyWatches({ bypassCache: true });
    const timer = setInterval(() => void useFireProtectionStore.getState().fetchMyWatches({ bypassCache: true }), REFRESH_MS);

    return () => clearInterval(timer);
  }, [isActive, visibility]);

  // Rebuilt on every sync (fetchedAt), even one that returned the same watches, and as time moves on (planFrom): "now" moves
  // past reminders already delivered.
  const reminders = useMemo(
    () =>
      visibility === 'visible'
        ? fireWatchReminders(myWatches, Math.max(Date.now(), fetchedAt, planFrom), (watch, at) => ({
            title: t('fire_watch.reminder_title', { title: watch.Title || t('fire_watch.untitled') }),
            body: t('fire_watch.reminder_body', { time: formatUtcInDepartmentTime(new Date(at).toISOString(), timeZone, { hour: 'numeric', minute: '2-digit' }) }),
          }))
        : [],
    [myWatches, fetchedAt, planFrom, t, timeZone, visibility]
  );

  useEffect(() => {
    if (visibility === 'loading') return;

    if (visibility === 'hidden') void cancelLocalRemindersByPrefix(FIRE_WATCH_REMINDER_PREFIX);
    else void reconcileLocalReminders(FIRE_WATCH_REMINDER_PREFIX, reminders);
  }, [reminders, visibility]);

  return null;
};

/** In apps that ship the fire watch module only. */
export const FireWatchReminders: React.FC = () => (useHasModule('fire-watch') ? <FireWatchRemindersHost /> : null);
