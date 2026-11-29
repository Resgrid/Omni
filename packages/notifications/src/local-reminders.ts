/**
 * The local reminder service (Industrial ERT G5 M5): reminders for known due times scheduled on the device itself with
 * expo-notifications date triggers, so they arrive with the app closed and without a network (a fire watch's next rounds;
 * later tasks and checks). Callers pass namespaced ids and hand over their whole wanted set on every sync (`reconcile`);
 * every call is idempotent, runs one at a time, and never rejects (a failure is logged and the next sync tries again).
 *
 * Nothing is scheduled while the member has not allowed notifications (the app never asks from here: push registration
 * asks once, and Settings → Notifications opens the system settings); cancelling always works. Reminders use the general
 * notification channel and the `notifications` category every app creates, show as a banner in the foreground, and open
 * their target on a tap. Sign-out removes them with every other local notification (`cancelAllLocalNotifications`).
 * Android without exact alarms (Responder does not declare them) may deliver a reminder a few minutes late; the server's
 * escalation does not depend on it. Web and Electron resolve `local-reminders.web.ts`, which schedules nothing.
 */
import { logger } from '@resgrid/core';
import * as Notifications from 'expo-notifications';

import { LOCAL_NOTIFICATION_KINDS, readLocalNotificationData } from './local-notification-data';
import { type LocalReminder, planReminderSync, REMINDER_IDENTIFIER_PREFIX, reminderData, reminderIdentifier, type ScheduledReminderLike, wantedReminders } from './local-reminder-plan';

let queue: Promise<unknown> = Promise.resolve();

type ReminderOperation = 'reconcile' | 'schedule' | 'cancel';

const enqueue = (operation: ReminderOperation, task: () => Promise<void>): Promise<void> => {
  const run = queue.then(task);

  queue = run.catch(() => undefined);

  return run.catch((cause: unknown) => logger.warn({ message: 'Local reminders could not be updated', context: { operation, errorName: cause instanceof Error ? cause.name : 'UnknownError' } }));
};

/** Whether the member allows this app's notifications (iOS provisional counts). */
async function notificationsAllowed(): Promise<boolean> {
  try {
    const permission = await Notifications.getPermissionsAsync();

    return permission.granted === true || permission.status === 'granted' || permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
  } catch {
    return false;
  }
}

async function scheduledReminders(): Promise<ScheduledReminderLike[]> {
  const requests = await Notifications.getAllScheduledNotificationsAsync();

  return requests
    .filter((request) => request.identifier.startsWith(REMINDER_IDENTIFIER_PREFIX))
    .map((request) => ({ identifier: request.identifier, signature: readLocalNotificationData(request.content.data)?.signature ?? null }));
}

async function schedule(reminder: LocalReminder): Promise<void> {
  const spec = LOCAL_NOTIFICATION_KINDS.reminder;

  await Notifications.scheduleNotificationAsync({
    identifier: reminderIdentifier(reminder.id),
    content: {
      title: reminder.title,
      body: reminder.body,
      data: reminderData(reminder),
      sound: `${spec.sound}.wav`,
      categoryIdentifier: spec.categoryId,
      interruptionLevel: spec.interruptionLevel,
      priority: Notifications.AndroidNotificationPriority.HIGH,
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminder.at, channelId: spec.channelId },
  });
}

/** Removes delivered reminders under `prefix` that are no longer wanted (a closed watch's "round due" leaves the tray). */
async function dismissDelivered(prefix: string, keep: ReadonlySet<string>): Promise<void> {
  const full = reminderIdentifier(prefix);

  for (const notification of await Notifications.getPresentedNotificationsAsync()) {
    const identifier = notification.request.identifier;

    if (identifier.startsWith(full) && !keep.has(identifier)) await Notifications.dismissNotificationAsync(identifier);
  }
}

async function reconcileNow(prefix: string, reminders: readonly LocalReminder[]): Promise<void> {
  const now = Date.now();
  const allowed = await notificationsAllowed();
  const plan = planReminderSync(await scheduledReminders(), allowed ? reminders : [], { prefix, now });

  for (const identifier of plan.cancel) await Notifications.cancelScheduledNotificationAsync(identifier);

  for (const reminder of plan.schedule) await schedule(reminder);
  await dismissDelivered(prefix, new Set(wantedReminders(allowed ? reminders : [], now).map((reminder) => reminderIdentifier(reminder.id))));
  logger.debug({ message: 'Local reminders reconciled', context: { scheduled: plan.schedule.length, cancelled: plan.cancel.length, allowed } });
}

/** Makes the reminders under `prefix` exactly `reminders` (the caller's whole wanted set); '' covers every reminder. */
export function reconcileLocalReminders(prefix: string, reminders: readonly LocalReminder[]): Promise<void> {
  return enqueue('reconcile', () => reconcileNow(prefix, reminders));
}

/** Schedules one reminder; the same id, time, text and target already scheduled is left alone. */
export function scheduleLocalReminder(reminder: LocalReminder): Promise<void> {
  return enqueue('schedule', async () => {
    const now = Date.now();

    if (!(await notificationsAllowed())) return;

    const plan = planReminderSync(
      (await scheduledReminders()).filter((request) => request.identifier === reminderIdentifier(reminder.id)),
      [reminder],
      { prefix: reminder.id, now }
    );

    for (const identifier of plan.cancel) if (identifier === reminderIdentifier(reminder.id)) await Notifications.cancelScheduledNotificationAsync(identifier);

    for (const next of plan.schedule) await schedule(next);
  });
}

/** Cancels one reminder (and removes it from the tray once delivered). */
export function cancelLocalReminder(id: string): Promise<void> {
  return enqueue('cancel', async () => {
    const identifier = reminderIdentifier(id);

    await Notifications.cancelScheduledNotificationAsync(identifier);

    for (const notification of await Notifications.getPresentedNotificationsAsync()) {
      if (notification.request.identifier === identifier) await Notifications.dismissNotificationAsync(identifier);
    }
  });
}

/** Cancels every reminder whose id starts with `prefix` (a watch's, a feature's). */
export function cancelLocalRemindersByPrefix(prefix: string): Promise<void> {
  return reconcileLocalReminders(prefix, []);
}
