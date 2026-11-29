// The local reminder service (Industrial ERT G5 M5): a reconcile makes the reminders under a prefix exactly the wanted list —
// new ones scheduled, changed ones rescheduled, unchanged ones left alone, the rest cancelled (delivered ones leave the tray)
// — never outside its prefix, never in the past, and nothing while the member has not allowed notifications. A tap opens the
// reminder's target.
import { LOCAL_NOTIFICATION_KINDS, openLocalNotification, readLocalNotificationData } from '../local-notification-data';
import { cancelAllLocalNotifications, ensureLocalNotificationsCancelled, LocalNotificationsRemainError } from '../local-notifications';
import { LOCAL_REMINDERS_MAX, type LocalReminder, planReminderSync, reminderData, reminderIdentifier, reminderSignature, wantedReminders } from '../local-reminder-plan';
import { cancelLocalReminder, cancelLocalRemindersByPrefix, reconcileLocalReminders, scheduleLocalReminder } from '../local-reminders';
import { logger } from './mocks/core';
import { cancelScheduledNotificationAsync, getAllScheduledNotificationsAsync, getPermissionsAsync, mockFireScheduled, mockNotificationState, mockResetNotifications } from './mocks/expo-notifications';

const T0 = Date.parse('2026-11-28T12:00:00Z');

const reminder = (id: string, minutes: number, overrides: Partial<LocalReminder> = {}): LocalReminder => ({
  id,
  at: T0 + minutes * 60_000,
  title: 'Fire watch round due: Bay 3',
  body: 'Your next round is due at 12:15.',
  data: { targetKind: 'fireWatch', targetId: 'w1' },
  ...overrides,
});

const scheduledIds = (): string[] => [...mockNotificationState.scheduled.keys()].sort();

beforeEach(() => {
  jest.useFakeTimers({ now: T0, doNotFake: ['setImmediate', 'nextTick'] });
  mockResetNotifications();
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('planReminderSync (pure)', () => {
  it('schedules what is new, keeps what is unchanged, reschedules what changed and cancels the rest, inside its prefix only', () => {
    const kept = reminder('fw:w1:a', 15);
    const moved = reminder('fw:w1:b', 30);

    const scheduled = [
      { identifier: reminderIdentifier(kept.id), signature: reminderSignature(kept) },
      { identifier: reminderIdentifier(moved.id), signature: reminderSignature(moved) },
      { identifier: reminderIdentifier('fw:w1:gone'), signature: 'x' },
      { identifier: reminderIdentifier('task:t1:1'), signature: 'other feature' },
    ];

    const plan = planReminderSync(scheduled, [kept, { ...moved, at: moved.at + 60_000 }, reminder('fw:w1:c', 45), reminder('task:t9:1', 5)], { prefix: 'fw:', now: T0 });

    expect(plan.cancel.sort()).toEqual([reminderIdentifier('fw:w1:b'), reminderIdentifier('fw:w1:gone')].sort());
    expect(plan.schedule.map((entry) => entry.id)).toEqual(['fw:w1:b', 'fw:w1:c']);
  });

  it('is idempotent: the same list against what it scheduled changes nothing', () => {
    const wanted = [reminder('fw:w1:a', 15), reminder('fw:w1:b', 30)];
    const scheduled = wanted.map((entry) => ({ identifier: reminderIdentifier(entry.id), signature: reminderSignature(entry) }));

    expect(planReminderSync(scheduled, wanted, { prefix: 'fw:', now: T0 })).toEqual({ cancel: [], schedule: [] });
  });

  it('reschedules a reminder whose text moved across a separator, which a joined signature would read as unchanged', () => {
    const before = reminder('fw:w1:a', 15, { title: 'Round|East', body: 'Due' });
    const after = reminder('fw:w1:a', 15, { title: 'Round', body: 'East|Due' });

    expect(reminderSignature(after)).not.toBe(reminderSignature(before));
    expect(planReminderSync([{ identifier: reminderIdentifier(before.id), signature: reminderSignature(before) }], [after], { prefix: 'fw:', now: T0 }).schedule).toEqual([after]);
  });

  it('drops past times and duplicate ids, orders by time and caps the count', () => {
    const many = Array.from({ length: LOCAL_REMINDERS_MAX + 5 }, (_, index) => reminder(`fw:w1:${index}`, index + 1));

    expect(wantedReminders([reminder('past', -1), reminder('a', 10), reminder('a', 20), reminder('b', 5)], T0).map((entry) => [entry.id, entry.at])).toEqual([
      ['b', T0 + 5 * 60_000],
      ['a', T0 + 20 * 60_000],
    ]);
    expect(wantedReminders(many, T0)).toHaveLength(LOCAL_REMINDERS_MAX);
  });

  it('carries its target in the notification data, which the push service reads back', () => {
    expect(readLocalNotificationData(reminderData(reminder('fw:w1:a', 15)))).toMatchObject({ localKind: 'reminder', scope: 'w1', targetKind: 'fireWatch' });
    expect(LOCAL_NOTIFICATION_KINDS.reminder.target('w1', { localKind: 'reminder', scope: 'w1', episode: '', signature: '', targetKind: 'fireWatch' })).toEqual({ kind: 'fireWatch', id: 'w1' });
    expect(LOCAL_NOTIFICATION_KINDS.reminder.target('reminder', { localKind: 'reminder', scope: 'reminder', episode: '', signature: '' })).toBeNull();
  });
});

describe('local reminder service (expo-notifications)', () => {
  it('schedules each reminder at its time on the general channel, with the modern sound, and reconciles idempotently', async () => {
    await reconcileLocalReminders('fw:w1:', [reminder('fw:w1:a', 15), reminder('fw:w1:b', 30)]);
    expect(scheduledIds()).toEqual(['reminder:fw:w1:a', 'reminder:fw:w1:b']);
    const first = mockNotificationState.scheduled.get('reminder:fw:w1:a');
    expect(first?.trigger).toEqual({ type: 'date', date: T0 + 15 * 60_000, channelId: 'notif' });
    expect(first?.content).toMatchObject({ title: 'Fire watch round due: Bay 3', sound: 'modernnotification.wav', categoryIdentifier: 'notifications' });

    mockNotificationState.scheduling = [];
    await reconcileLocalReminders('fw:w1:', [reminder('fw:w1:a', 15), reminder('fw:w1:b', 30)]);
    expect(mockNotificationState.scheduling).toEqual([]);
  });

  it('cancels a watch’s reminders by prefix (closed or handed over) and removes delivered ones, leaving other prefixes alone', async () => {
    await reconcileLocalReminders('fw:', [reminder('fw:w1:a', 15), reminder('fw:w2:a', 20, { data: { targetKind: 'fireWatch', targetId: 'w2' } })]);
    await scheduleLocalReminder(reminder('task:t1:a', 25, { data: undefined }));
    mockFireScheduled('reminder:fw:w1:a');

    await cancelLocalRemindersByPrefix('fw:w1:');
    expect(scheduledIds()).toEqual(['reminder:fw:w2:a', 'reminder:task:t1:a']);
    expect(mockNotificationState.presented.size).toBe(0);

    await cancelLocalReminder('task:t1:a');
    expect(scheduledIds()).toEqual(['reminder:fw:w2:a']);
  });

  it('schedules one reminder once, and again only when it changed', async () => {
    await scheduleLocalReminder(reminder('fw:w1:a', 15));
    mockNotificationState.scheduling = [];
    await scheduleLocalReminder(reminder('fw:w1:a', 15));
    expect(mockNotificationState.scheduling).toEqual([]);

    await scheduleLocalReminder(reminder('fw:w1:a', 16));
    expect(mockNotificationState.scheduling).toEqual(['cancel:reminder:fw:w1:a', 'schedule:reminder:fw:w1:a']);
  });

  it('schedules nothing without notification permission, but still cancels', async () => {
    await reconcileLocalReminders('fw:', [reminder('fw:w1:a', 15)]);
    mockNotificationState.permission = 'denied';

    await reconcileLocalReminders('fw:', [reminder('fw:w1:a', 15), reminder('fw:w1:b', 30)]);
    expect(scheduledIds()).toEqual([]);
    await scheduleLocalReminder(reminder('fw:w1:c', 45));
    expect(scheduledIds()).toEqual([]);
  });

  it('goes with every other local notification at sign-out', async () => {
    await reconcileLocalReminders('fw:', [reminder('fw:w1:a', 15)]);
    await cancelAllLocalNotifications();
    expect(scheduledIds()).toEqual([]);
  });

  it('leaves nothing scheduled by reminder work that was still running when sign-out cancelled everything', async () => {
    let allow = (): void => undefined;
    getPermissionsAsync.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          allow = () => resolve({ status: 'granted' });
        })
    );
    const running = reconcileLocalReminders('fw:', [reminder('fw:w1:a', 15), reminder('fw:w1:b', 30)]);
    const signingOut = cancelAllLocalNotifications();

    await new Promise((resolve) => setImmediate(resolve));
    allow();
    await signingOut;
    await running;
    expect(scheduledIds()).toEqual([]);
  });

  it('tells the sign-out wipe when a reminder is still scheduled after a cancel failed, and nothing once all are gone', async () => {
    await reconcileLocalReminders('fw:', [reminder('fw:w1:a', 15)]);
    // Both sign-out cancels of it fail (its kind's sync, then the reminder queue); each only logs.
    cancelScheduledNotificationAsync.mockRejectedValueOnce(new TypeError('native module gone')).mockRejectedValueOnce(new TypeError('native module gone'));

    await expect(cancelAllLocalNotifications()).resolves.toBeUndefined();
    expect(scheduledIds()).toEqual(['reminder:fw:w1:a']);
    await expect(ensureLocalNotificationsCancelled()).rejects.toEqual(expect.objectContaining({ name: 'LocalNotificationsRemainError', remaining: 1 }));

    await cancelAllLocalNotifications();
    await expect(ensureLocalNotificationsCancelled()).resolves.toBeUndefined();
    expect(new LocalNotificationsRemainError(2).message).not.toContain('fw:');
  });

  it('logs which reminder operation failed, without its content, and keeps the queue going', async () => {
    getAllScheduledNotificationsAsync.mockRejectedValueOnce(new TypeError('native module gone'));

    await expect(scheduleLocalReminder(reminder('fw:w1:a', 15))).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith({ message: 'Local reminders could not be updated', context: { operation: 'schedule', errorName: 'TypeError' } });

    await reconcileLocalReminders('fw:', [reminder('fw:w1:b', 30)]);
    expect(scheduledIds()).toEqual(['reminder:fw:w1:b']);
  });

  it('opens nothing for a reminder without a target', async () => {
    expect(await openLocalNotification({ localKind: 'reminder', scope: 'reminder', episode: '', signature: '' })).toBe(false);
  });
});
