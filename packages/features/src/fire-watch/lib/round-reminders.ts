import { parseUtcMs } from '@resgrid/core/utils/dates';
import { type FireWatch, FireWatchState, type FireWatchSummary } from '@resgrid/models';
import type { LocalReminder } from '@resgrid/notifications';

/**
 * Local reminders for a fire watch's planned rounds (Industrial ERT G3 FW3 / G5 M5). When the member's watches sync, each
 * watch they hold (accepted, active) gets one reminder at its next round, then one every round interval until the monitoring
 * period ends: the soonest `ROUND_REMINDERS_PER_WATCH` within `ROUND_REMINDER_HORIZON_MS`. A round recorded early moves
 * every later due time, so the set is recomputed on every sync and the reminder service keeps the unchanged ones. A closed
 * watch, one handed over (the member no longer holds it) or one still waiting for acceptance gets none, so its reminders
 * are cancelled.
 */

/** Reminders scheduled per watch (iOS keeps 64 local notifications for the whole app). */
export const ROUND_REMINDERS_PER_WATCH = 12;

/** How far ahead rounds are reminded (the set is rebuilt on every sync and on return to the app). */
export const ROUND_REMINDER_HORIZON_MS = 12 * 60 * 60 * 1000;

/** Reminder ids of fire watches start with this; one watch's with `fireWatchReminderPrefix(id)`. */
export const FIRE_WATCH_REMINDER_PREFIX = 'fw:';

export const fireWatchReminderPrefix = (watchId: string): string => `${FIRE_WATCH_REMINDER_PREFIX}${watchId}:`;

export interface RoundReminderOptions {
  max?: number;
  horizonMs?: number;
}

/** Epoch ms of the watch's planned rounds after `now`: NextRoundDueOn, then every RoundIntervalMinutes until MonitoringEndOn. */
export function plannedRoundTimes(watch: Pick<FireWatch, 'State' | 'NextRoundDueOn' | 'RoundIntervalMinutes' | 'MonitoringEndOn'>, now: number, options: RoundReminderOptions = {}): number[] {
  const max = options.max ?? ROUND_REMINDERS_PER_WATCH;
  const horizon = now + (options.horizonMs ?? ROUND_REMINDER_HORIZON_MS);
  const first = parseUtcMs(watch.NextRoundDueOn);

  if (watch.State !== FireWatchState.Active || first === null || max <= 0) return [];
  const intervalMs = Math.round(watch.RoundIntervalMinutes) * 60_000;
  const end = parseUtcMs(watch.MonitoringEndOn) ?? Number.POSITIVE_INFINITY;
  const times: number[] = [];

  // Without an interval only the round already due is known.
  if (!(intervalMs > 0)) return first > now && first <= horizon && first <= end ? [first] : [];

  // Skip what is already past in whole intervals (an overdue round is the server's to escalate, not a reminder's).
  const skipped = first > now ? 0 : Math.floor((now - first) / intervalMs) + 1;

  for (let at = first + skipped * intervalMs; at <= end && at <= horizon && times.length < max; at += intervalMs) times.push(at);

  return times;
}

/** The member holds this watch now: assigned and accepted, and it is still running. */
export const holdsWatch = (summary: Pick<FireWatchSummary, 'Mine' | 'PendingForMe' | 'Watch'>): boolean => summary.Mine && !summary.PendingForMe && summary.Watch.State === FireWatchState.Active;

export interface RoundReminderText {
  title: string;
  body: string;
}

/** Every round reminder the device should hold for the member's watches (the reminder service reconciles to exactly these). */
export function fireWatchReminders(watches: readonly FireWatchSummary[], now: number, text: (watch: FireWatch, at: number) => RoundReminderText, options: RoundReminderOptions = {}): LocalReminder[] {
  return watches.filter(holdsWatch).flatMap((summary) =>
    plannedRoundTimes(summary.Watch, now, options).map((at) => ({
      id: `${fireWatchReminderPrefix(summary.Watch.Id)}${at}`,
      at,
      ...text(summary.Watch, at),
      data: { targetKind: 'fireWatch' as const, targetId: summary.Watch.Id },
    }))
  );
}
