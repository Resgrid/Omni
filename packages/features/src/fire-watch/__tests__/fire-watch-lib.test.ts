import { type FireWatch, FireWatchState, type FireWatchSummary, type FireWatchView } from '@resgrid/models';

import { fireWatchReminderPrefix, fireWatchReminders, holdsWatch, plannedRoundTimes, ROUND_REMINDER_HORIZON_MS, ROUND_REMINDERS_PER_WATCH } from '../lib/round-reminders';
import { fireWatchVisibility, formatCountdown, handoverCandidates, myWatcherRow, precautionKeys, roundClock, sortMyWatches } from '../lib/watch-format';
import { fireWatchRoutes, readFireWatchParam } from '../routes';

const NOW = Date.parse('2026-11-28T12:00:00Z');
const minutes = (count: number) => count * 60_000;

const watch = (overrides: Partial<FireWatch> = {}): FireWatch => ({
  Id: 'w1',
  Title: 'Hot work, bay 3',
  Kind: 1,
  Source: 1,
  State: FireWatchState.Active,
  StartedOn: '2026-11-28T11:00:00',
  MinimumEndOn: '2026-11-28T12:00:00',
  // Zone-less like Core sends: read as UTC.
  MonitoringEndOn: '2026-11-28T13:00:00',
  RoundIntervalMinutes: 15,
  GraceMinutes: 5,
  StepMinutes: 5,
  NextRoundDueOn: '2026-11-28T12:10:00',
  EscalationStep: 0,
  Rounds: 4,
  MissedRounds: 0,
  RequireScan: false,
  Revision: 2,
  ...overrides,
});

const summary = (overrides: Partial<FireWatchSummary> = {}, watchOverrides: Partial<FireWatch> = {}): FireWatchSummary => ({
  Watch: watch(watchOverrides),
  Watchers: ['Alex Crew'],
  Overdue: false,
  Mine: true,
  PendingForMe: false,
  ...overrides,
});

describe('plannedRoundTimes (round reminder schedule)', () => {
  it('reminds at the next round, then every interval until the monitoring period ends (inclusive)', () => {
    expect(plannedRoundTimes(watch(), NOW)).toEqual([NOW + minutes(10), NOW + minutes(25), NOW + minutes(40), NOW + minutes(55)]);
  });

  it('keeps an open-ended watch going until the cap or the horizon', () => {
    const open = watch({ MinimumEndOn: null, MonitoringEndOn: null, RoundIntervalMinutes: 60 });
    const times = plannedRoundTimes(open, NOW);

    expect(times).toHaveLength(Math.min(ROUND_REMINDERS_PER_WATCH, Math.floor((ROUND_REMINDER_HORIZON_MS - minutes(10)) / minutes(60)) + 1));
    expect(times[0]).toBe(NOW + minutes(10));
    expect(times.every((at) => at <= NOW + ROUND_REMINDER_HORIZON_MS)).toBe(true);
    expect(plannedRoundTimes(watch({ MonitoringEndOn: null, RoundIntervalMinutes: 5 }), NOW, { max: 3 })).toEqual([NOW + minutes(10), NOW + minutes(15), NOW + minutes(20)]);
  });

  it('skips what is already past in whole intervals when the round is overdue', () => {
    expect(plannedRoundTimes(watch({ NextRoundDueOn: '2026-11-28T11:50:00' }), NOW)).toEqual([NOW + minutes(5), NOW + minutes(20), NOW + minutes(35), NOW + minutes(50)]);
    expect(plannedRoundTimes(watch({ NextRoundDueOn: '2026-11-28T11:45:00' }), NOW)[0]).toBe(NOW + minutes(15));
  });

  it('reminds nothing for a closed watch, one with no round due, or past the monitoring end', () => {
    expect(plannedRoundTimes(watch({ State: FireWatchState.Closed }), NOW)).toEqual([]);
    expect(plannedRoundTimes(watch({ NextRoundDueOn: null }), NOW)).toEqual([]);
    expect(plannedRoundTimes(watch({ NextRoundDueOn: '2026-11-28T13:10:00' }), NOW)).toEqual([]);
    expect(plannedRoundTimes(watch({ RoundIntervalMinutes: 0 }), NOW)).toEqual([NOW + minutes(10)]);
  });
});

describe('fireWatchReminders', () => {
  it('schedules only the watches the member holds now, under a per-watch prefix, opening the watch', () => {
    const reminders = fireWatchReminders(
      [summary(), summary({ PendingForMe: true }, { Id: 'w2' }), summary({ Mine: false }, { Id: 'w3' }), summary({}, { Id: 'w4', State: FireWatchState.Cancelled })],
      NOW,
      (item, at) => ({ title: `due ${item.Title}`, body: String(at) })
    );

    expect(new Set(reminders.map((reminder) => reminder.data?.targetId))).toEqual(new Set(['w1']));
    expect(reminders[0]).toEqual({
      id: `${fireWatchReminderPrefix('w1')}${NOW + minutes(10)}`,
      at: NOW + minutes(10),
      title: 'due Hot work, bay 3',
      body: String(NOW + minutes(10)),
      data: { targetKind: 'fireWatch', targetId: 'w1' },
    });
    expect(holdsWatch(summary({ PendingForMe: true }))).toBe(false);
  });

  it('is stable: the same watches give the same reminders, so a reconcile changes nothing', () => {
    const text = () => ({ title: 't', body: 'b' });

    expect(fireWatchReminders([summary()], NOW, text)).toEqual(fireWatchReminders([summary()], NOW + 1000, text));
  });
});

describe('feature-unavailable gating', () => {
  it('hides the module when the flag is off or the board answered 404 / 402, waits while either is unknown', () => {
    expect(fireWatchVisibility('disabled', 'available')).toBe('hidden');
    expect(fireWatchVisibility('enabled', 'unavailable')).toBe('hidden');
    expect(fireWatchVisibility('unknown', 'unavailable')).toBe('hidden');
    expect(fireWatchVisibility('unknown', 'available')).toBe('loading');
    expect(fireWatchVisibility('enabled', 'unknown')).toBe('loading');
    expect(fireWatchVisibility('enabled', 'available')).toBe('visible');
  });
});

describe('watch format', () => {
  it('counts down to the next round and up once it is overdue', () => {
    expect(roundClock(watch(), NOW)).toEqual({ kind: 'due_in', ms: minutes(10) });
    expect(roundClock(watch({ NextRoundDueOn: '2026-11-28T11:58:30' }), NOW)).toEqual({ kind: 'overdue', ms: 90_000 });
    expect(roundClock(watch({ State: FireWatchState.Closed }), NOW)).toEqual({ kind: 'none' });
    expect(formatCountdown(minutes(10) + 5_000)).toBe('10:05');
    expect(formatCountdown(minutes(62) + 9_000)).toBe('1:02:09');
    expect(formatCountdown(-1)).toBe('0:00');
  });

  it('lists my watches by need: waiting for me, overdue, then soonest round', () => {
    const order = sortMyWatches([
      summary({}, { Id: 'late-round', NextRoundDueOn: '2026-11-28T12:40:00' }),
      summary({ Overdue: true }, { Id: 'overdue' }),
      summary({}, { Id: 'soon', NextRoundDueOn: '2026-11-28T12:05:00' }),
      summary({ PendingForMe: true }, { Id: 'pending' }),
    ]).map((item) => item.Watch.Id);

    expect(order).toEqual(['pending', 'overdue', 'soon', 'late-round']);
  });

  it('offers a handover to members other than the watchers and the hot-work operator', () => {
    const view: Pick<FireWatchView, 'Watch' | 'Watchers'> = {
      Watch: watch({ OperatorUserId: 'op' }),
      Watchers: [
        { Id: 'x', UserId: 'USER-A', AcceptedOn: 'z' },
        { Id: 'y', UserId: 'old', EndedOn: 'z' },
      ],
    };

    const people = [{ UserId: 'user-a' }, { UserId: 'op' }, { UserId: 'old' }, { UserId: 'b' }, { UserId: '' }];

    expect(handoverCandidates(people, view, 'me').map((person) => person.UserId)).toEqual(['old', 'b']);
    expect(myWatcherRow(view, 'user-a')?.Id).toBe('x');
    expect(myWatcherRow(view, 'old')).toBeUndefined();
  });

  it('names the precautions in bit order', () => {
    expect(precautionKeys(1 | 8 | 64)).toEqual(['fire_watch.impairment.precaution.1', 'fire_watch.impairment.precaution.8', 'fire_watch.impairment.precaution.64']);
  });

  it('builds safe routes', () => {
    expect(fireWatchRoutes.watch('0b6c7e1a-6f0c-4a54-9f1e-2c3a4b5c6d7e')).toBe('/fire-watches/0b6c7e1a-6f0c-4a54-9f1e-2c3a4b5c6d7e');
    expect(fireWatchRoutes.impairment('imp-1')).toBe('/fire-watches/impairments/imp-1');
    expect(fireWatchRoutes.watch('../x')).toBeNull();
    expect(readFireWatchParam(['w1'])).toBe('w1');
    expect(readFireWatchParam('a/b')).toBeNull();
  });
});
