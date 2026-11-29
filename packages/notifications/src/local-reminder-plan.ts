/**
 * The pure half of the local reminder service (local-reminders.ts): which scheduled reminders to cancel and which to
 * schedule so the device holds exactly the wanted set. Idempotent — an unchanged reminder (same id, time, text and target)
 * is left alone, so reconciling the same list twice does nothing the second time. No native import: the native service,
 * the web stub and the tests share it.
 */
import type { LocalNotificationData, ReminderTargetKind } from './local-notification-data';

/** Identifier prefix of every reminder (the `reminder` local kind). */
export const REMINDER_IDENTIFIER_PREFIX = 'reminder:';

/**
 * Most reminders kept scheduled at once (soonest first). iOS keeps only the 64 soonest local notifications of an app, and
 * the status timer needs a few of them.
 */
export const LOCAL_REMINDERS_MAX = 48;

export interface LocalReminderData {
  /** What a tap opens; the app's deep-link resolver hides a target the app has no screen for. */
  targetKind?: ReminderTargetKind;
  targetId?: string;
}

export interface LocalReminder {
  /** Unique, namespaced by the caller (`fw:{watchId}:{dueMs}`) so a prefix cancels one feature's or one item's reminders. */
  id: string;
  /** When it shows (epoch ms); a time already past is not scheduled. */
  at: number;
  title: string;
  body: string;
  data?: LocalReminderData;
}

/** A reminder the device holds: its identifier and the signature it was scheduled with. */
export interface ScheduledReminderLike {
  identifier: string;
  signature: string | null;
}

export interface ReminderSyncPlan {
  /** Identifiers to cancel (no longer wanted, or changed). */
  cancel: string[];
  /** Reminders to schedule (new, or changed). */
  schedule: LocalReminder[];
}

export const reminderIdentifier = (id: string): string => `${REMINDER_IDENTIFIER_PREFIX}${id}`;

/** What a scheduled reminder is compared by. JSON, not a joined string: a separator inside a title or body cannot make two reminders match. */
export const reminderSignature = (reminder: LocalReminder): string => JSON.stringify([reminder.at, reminder.title, reminder.body, reminder.data?.targetKind ?? '', reminder.data?.targetId ?? '']);

/** `content.data` a reminder is scheduled with (the push service routes its tap through it). */
export const reminderData = (reminder: LocalReminder): LocalNotificationData => {
  const data: LocalNotificationData = { localKind: 'reminder', scope: reminder.data?.targetId || 'reminder', episode: '', signature: reminderSignature(reminder) };

  if (reminder.data?.targetKind && reminder.data.targetId) data.targetKind = reminder.data.targetKind;

  return data;
};

/** The wanted reminders the device should hold: in the future, one per id (the last wins), soonest first, at most `max`. */
export function wantedReminders(reminders: readonly LocalReminder[], now: number, max: number = LOCAL_REMINDERS_MAX): LocalReminder[] {
  const byId = new Map<string, LocalReminder>();

  for (const reminder of reminders) if (reminder.id && Number.isFinite(reminder.at) && reminder.at > now) byId.set(reminder.id, reminder);

  return [...byId.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)).slice(0, Math.max(0, max));
}

/**
 * What to change so the reminders under `prefix` ('' = every reminder) are exactly `reminders`. Reminders outside the
 * prefix are never touched; the wanted list is filtered to the prefix too, so a caller cannot schedule outside its own.
 */
export function planReminderSync(scheduled: readonly ScheduledReminderLike[], reminders: readonly LocalReminder[], options: { prefix?: string; now: number; max?: number }): ReminderSyncPlan {
  const prefix = reminderIdentifier(options.prefix ?? '');

  const wanted = new Map(
    wantedReminders(
      reminders.filter((reminder) => reminderIdentifier(reminder.id).startsWith(prefix)),
      options.now,
      options.max
    ).map((reminder) => [reminderIdentifier(reminder.id), reminder])
  );

  const cancel: string[] = [];

  for (const request of scheduled) {
    if (!request.identifier.startsWith(prefix)) continue;
    const next = wanted.get(request.identifier);

    if (next && request.signature === reminderSignature(next)) {
      wanted.delete(request.identifier);
      continue;
    }

    cancel.push(request.identifier);
  }

  return { cancel, schedule: [...wanted.values()] };
}
