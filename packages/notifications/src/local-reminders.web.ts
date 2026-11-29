/** Web and Electron schedule no local reminders yet (same exported surface as local-reminders.ts). */
import type { LocalReminder } from './local-reminder-plan';

export const reconcileLocalReminders = (_prefix: string, _reminders: readonly LocalReminder[]): Promise<void> => Promise.resolve();

export const scheduleLocalReminder = (_reminder: LocalReminder): Promise<void> => Promise.resolve();

export const cancelLocalReminder = (_id: string): Promise<void> => Promise.resolve();

export const cancelLocalRemindersByPrefix = (_prefix: string): Promise<void> => Promise.resolve();
