import './test-setup';

import { ProtectedFieldIds } from '@resgrid/auth';
import { CallResultData, DispatchedEventResultData, GroupResultData } from '@resgrid/models';

import {
  ALERT_AGE_GRACE_MS,
  baselineSeenCalls,
  type CallAlertQueue,
  type CallAlertSettings,
  callAlertSettingsSchema,
  callDispatchedAt,
  callPoint,
  currentCallAlert,
  defaultCallAlertSettings,
  dismissCallAlert,
  EMPTY_CALL_ALERT_QUEUE,
  enqueueCallAlert,
  formatCountdown,
  nextCallAlertChangeAt,
  normalizeCallAlertSettings,
  pruneCallAlerts,
  rotateCallAlerts,
  rotationRemainingMs,
  selectCallAlerts,
  splitStationDispatches,
  stationGroupIds,
  stationPoint,
  stepCallAlert,
  toggleCallAlertPause,
} from '../lib/call-alerts';

const NOW = Date.UTC(2026, 11, 21, 12, 0, 0);
const ROTATION = 20_000;
const DISPLAY = 5 * 60_000;
const wire = (ms: number): string => new Date(ms).toISOString().replace('Z', '');

const call = (CallId: string, extra: Partial<CallResultData> = {}): CallResultData => Object.assign(new CallResultData(), { CallId, Name: `Call ${CallId}`, State: 0, DispatchedOnUtc: wire(NOW - 30_000), ...extra });
const dispatch = (Type: string, Id: string, GroupId = '', Name = `${Type} ${Id}`): DispatchedEventResultData => Object.assign(new DispatchedEventResultData(), { Type, Id, GroupId, Name });
const group = (GroupId: string, extra: Partial<GroupResultData> = {}): GroupResultData => Object.assign(new GroupResultData(), { GroupId, Name: `Group ${GroupId}`, ...extra });
const settings = (extra: Partial<CallAlertSettings> = {}): CallAlertSettings => ({ ...defaultCallAlertSettings(), enabled: true, ...extra });

const queueOf = (...ids: string[]): CallAlertQueue => {
  let queue = EMPTY_CALL_ALERT_QUEUE;

  // Oldest first, so the last id is in front and on screen.
  ids.forEach((id, index) => (queue = enqueueCallAlert(queue, id, NOW + index, DISPLAY)));

  return queue;
};

describe('call alert settings', () => {
  it('defaults to off, no station, 20 s per call and 5 minutes up', () => {
    expect(defaultCallAlertSettings()).toEqual({ enabled: false, stationGroupId: '', stationCallsOnly: true, rotationSeconds: 20, displayMinutes: 5, showDirections: true, autoScroll: true, autoScrollSpeed: 'slow' });
  });

  it('clamps the times to their range and rounds them', () => {
    expect(normalizeCallAlertSettings(settings({ rotationSeconds: 1, displayMinutes: 600 }))).toMatchObject({ rotationSeconds: 5, displayMinutes: 60 });
    expect(normalizeCallAlertSettings(settings({ rotationSeconds: 999, displayMinutes: 0 }))).toMatchObject({ rotationSeconds: 300, displayMinutes: 1 });
    expect(normalizeCallAlertSettings(settings({ rotationSeconds: 12.4 }))).toMatchObject({ rotationSeconds: 12 });
  });

  it('reads stored values field by field, falling back to the default for anything unreadable', () => {
    expect(callAlertSettingsSchema.parse({ enabled: true, stationGroupId: ' 7 ', rotationSeconds: 'fast', displayMinutes: Number.NaN })).toEqual({ ...defaultCallAlertSettings(), enabled: true, stationGroupId: '7' });
    expect(callAlertSettingsSchema.parse({ autoScroll: false, autoScrollSpeed: 'warp' })).toMatchObject({ autoScroll: false, autoScrollSpeed: 'slow' });
    expect(callAlertSettingsSchema.parse(null)).toEqual(defaultCallAlertSettings());
    expect(callAlertSettingsSchema.parse(undefined)).toEqual(defaultCallAlertSettings());
  });
});

describe('stations', () => {
  const groups = [group('1'), group('2', { ParentGroupId: '1' }), group('3', { ParentGroupId: '2' }), group('4'), group('5', { ParentGroupId: '4' })];

  it('takes the station and every group under it', () => {
    expect([...stationGroupIds('1', groups)].sort()).toEqual(['1', '2', '3']);
    expect([...stationGroupIds('4', groups)].sort()).toEqual(['4', '5']);
    expect(stationGroupIds('', groups).size).toBe(0);
  });

  it('ends on a parent cycle', () => {
    expect([...stationGroupIds('a', [group('a', { ParentGroupId: 'b' }), group('b', { ParentGroupId: 'a' })])].sort()).toEqual(['a', 'b']);
  });

  it('splits who the call sent from the station from everyone else', () => {
    const ids = stationGroupIds('1', groups);
    const split = splitStationDispatches([dispatch('Unit', 'e1', '1'), dispatch('User', 'u1', '3'), dispatch('Group', '2'), dispatch('Unit', 'e9', '4'), dispatch('Role', 'r1'), dispatch('User', 'u9', '5')], ids);

    expect(split.units.map((row) => row.Id)).toEqual(['e1']);
    expect(split.personnel.map((row) => row.Id)).toEqual(['u1']);
    expect(split.groups.map((row) => row.Id)).toEqual(['2']);
    expect(split.others.map((row) => row.Id)).toEqual(['e9', 'r1', 'u9']);
  });

  it('puts everything under "others" without a station', () => {
    expect(splitStationDispatches([dispatch('Unit', 'e1', '1')], new Set()).others).toHaveLength(1);
  });

  it('reads map points as [lon, lat], or null without coordinates', () => {
    expect(stationPoint(group('1', { Latitude: '39.5', Longitude: '-119.8' }))).toEqual([-119.8, 39.5]);
    expect(stationPoint(group('1'))).toBeNull();
    expect(stationPoint(null)).toBeNull();
    expect(callPoint(call('1', { Latitude: '39.1', Longitude: '-119.7' }))).toEqual([-119.7, 39.1]);
    expect(callPoint(call('1', { Geolocation: '39.2,-119.6' }))).toEqual([-119.6, 39.2]);
    expect(callPoint(call('1'))).toBeNull();
  });

  it('has no map point for a call whose location is withheld', () => {
    expect(callPoint(call('1', { Latitude: '39.1', Longitude: '-119.7', Geolocation: '39.1,-119.7', RedactedFields: [ProtectedFieldIds.callGeolocation] }))).toBeNull();
    expect(callPoint(call('1', { Latitude: '39.1', Longitude: '-119.7', RedactedFields: [ProtectedFieldIds.callNotes] }))).toEqual([-119.7, 39.1]);
  });
});

describe('which calls alert', () => {
  const stationIds = new Set(['1']);

  const select = (calls: CallResultData[], extra: Partial<Parameters<typeof selectCallAlerts>[0]> = {}) =>
    selectCallAlerts({ calls, seen: new Set(), now: NOW, settings: settings(), stationIds: new Set(), dispatches: {}, ...extra });

  it('takes the time the call went out: the latest of scheduled, dispatched and logged', () => {
    expect(callDispatchedAt(call('1', { LoggedOnUtc: wire(NOW - 600_000), DispatchedOnUtc: wire(NOW - 60_000) }))).toBe(NOW - 60_000);
    expect(callDispatchedAt(call('1', { LoggedOnUtc: wire(NOW - 86_400_000), DispatchedOnUtc: '', ScheduledOnUtc: wire(NOW - 10_000) }))).toBe(NOW - 10_000);
    expect(callDispatchedAt(call('1', { DispatchedOnUtc: '', LoggedOnUtc: '' }))).toBeNull();
  });

  it('alerts every new active call without a station filter, oldest first', () => {
    const result = select([call('b', { DispatchedOnUtc: wire(NOW - 10_000) }), call('a', { DispatchedOnUtc: wire(NOW - 50_000) })]);

    expect(result.alert).toEqual(['a', 'b']);
    expect(result.waiting).toEqual([]);
  });

  it('skips calls already seen, closed, pending or scheduled for later', () => {
    const calls = [call('seen'), call('closed', { State: 1 }), call('pending', { State: 8 }), call('later', { ScheduledOnUtc: wire(NOW + 3_600_000) })];

    expect(select(calls, { seen: new Set(['seen']) })).toEqual({ alert: [], skip: [], waiting: [], needsDispatches: [] });
  });

  it('marks calls that went out longer ago than the display time (plus grace) seen without showing them', () => {
    const old = call('old', { DispatchedOnUtc: wire(NOW - DISPLAY - ALERT_AGE_GRACE_MS - 1) });
    const recent = call('recent', { DispatchedOnUtc: wire(NOW - DISPLAY - ALERT_AGE_GRACE_MS + 1_000) });

    expect(select([old, recent])).toMatchObject({ alert: ['recent'], skip: ['old'] });
  });

  it('with the station filter, waits for dispatches, then alerts only calls that send the station', () => {
    const filtered = settings({ stationGroupId: '1', stationCallsOnly: true });
    const calls = [call('mine'), call('theirs'), call('unread')];
    const dispatches = { mine: [dispatch('Unit', 'e1', '1')], theirs: [dispatch('Unit', 'e9', '4')] };

    expect(select(calls, { settings: filtered, stationIds, dispatches })).toEqual({ alert: ['mine'], skip: [], waiting: ['theirs', 'unread'], needsDispatches: ['unread'] });
  });

  it('alerts every new call when the station is chosen but the filter is off', () => {
    expect(select([call('theirs')], { settings: settings({ stationGroupId: '1', stationCallsOnly: false }), stationIds }).alert).toEqual(['theirs']);
  });

  it('takes the active calls out at start as the baseline, leaving scheduled and pending calls to alert when they go out', () => {
    const seen = baselineSeenCalls([call('open'), call('later', { ScheduledOnUtc: wire(NOW + 60_000) }), call('pending', { State: 8 })], NOW);

    expect([...seen]).toEqual(['open']);
  });
});

describe('the rotation', () => {
  it('puts a new call in front and on screen, once', () => {
    const queue = queueOf('a', 'b');

    expect(queue.entries.map((entry) => entry.callId)).toEqual(['b', 'a']);
    expect(queue.currentCallId).toBe('b');
    expect(currentCallAlert(queue)).toMatchObject({ callId: 'b', expiresAt: NOW + 1 + DISPLAY });
    expect(enqueueCallAlert(queue, 'a', NOW + 5, DISPLAY)).toBe(queue);
  });

  it('counts down only with two or more calls up', () => {
    expect(rotationRemainingMs(queueOf('a'), NOW + 5_000, ROTATION)).toBeNull();
    expect(rotationRemainingMs(queueOf('a', 'b'), NOW + 1 + 5_000, ROTATION)).toBe(15_000);
  });

  it('moves on once the call on screen has had its time, one call per step, wrapping around', () => {
    const queue = queueOf('a', 'b', 'c');
    const start = queue.rotationStartedAt;

    expect(rotateCallAlerts(queue, start + ROTATION - 1, ROTATION)).toBe(queue);
    const second = rotateCallAlerts(queue, start + ROTATION, ROTATION);

    expect(second.currentCallId).toBe('b');
    // A board that slept for minutes still steps one call.
    expect(rotateCallAlerts(second, start + 10 * ROTATION, ROTATION).currentCallId).toBe('a');
    expect(rotateCallAlerts(rotateCallAlerts(second, start + 2 * ROTATION, ROTATION), start + 3 * ROTATION, ROTATION).currentCallId).toBe('c');
  });

  it('steps forward and back by hand and restarts the countdown', () => {
    const queue = queueOf('a', 'b', 'c');
    const back = stepCallAlert(queue, -1, NOW + 7_000, ROTATION);

    expect(back.currentCallId).toBe('a');
    expect(back.rotationStartedAt).toBe(NOW + 7_000);
    expect(stepCallAlert(back, 1, NOW + 8_000, ROTATION).currentCallId).toBe('c');
    expect(stepCallAlert(queueOf('a'), 1, NOW, ROTATION).currentCallId).toBe('a');
  });

  it('pauses where it is and resumes with the time it had left', () => {
    const queue = queueOf('a', 'b');
    const paused = toggleCallAlertPause(queue, queue.rotationStartedAt + 8_000, ROTATION);

    expect(paused.pausedRemainingMs).toBe(12_000);
    expect(rotateCallAlerts(paused, queue.rotationStartedAt + 60_000, ROTATION)).toBe(paused);
    expect(rotationRemainingMs(paused, queue.rotationStartedAt + 60_000, ROTATION)).toBe(12_000);
    const resumed = toggleCallAlertPause(paused, NOW + 100_000, ROTATION);

    expect(resumed.pausedRemainingMs).toBeNull();
    expect(rotationRemainingMs(resumed, NOW + 100_000, ROTATION)).toBe(12_000);
    // Stepping while paused stays paused, with the full time for the new call.
    expect(stepCallAlert(paused, 1, NOW + 50_000, ROTATION).pausedRemainingMs).toBe(ROTATION);
  });

  it('drops calls past their display time or closed, bringing up the next call', () => {
    const queue = queueOf('a', 'b', 'c');

    expect(pruneCallAlerts(queue, NOW + 2, new Set(['a', 'b', 'c']))).toBe(queue);
    const closed = pruneCallAlerts(queue, NOW + 10, new Set(['a', 'b']));

    expect(closed.entries.map((entry) => entry.callId)).toEqual(['b', 'a']);
    expect(closed.currentCallId).toBe('b');
    expect(closed.rotationStartedAt).toBe(NOW + 10);
    expect(pruneCallAlerts(queue, NOW + 1 + DISPLAY).entries.map((entry) => entry.callId)).toEqual(['c']);
    expect(pruneCallAlerts(queue, NOW + 3 + DISPLAY)).toBe(EMPTY_CALL_ALERT_QUEUE);
  });

  it('keeps a paused rotation paused when the call on screen leaves', () => {
    const paused = toggleCallAlertPause(queueOf('a', 'b'), NOW + 5_000, ROTATION);
    const next = dismissCallAlert(paused, 'b', NOW + 6_000);

    expect(next.currentCallId).toBe('a');
    expect(next.pausedRemainingMs).toBe(paused.pausedRemainingMs);
  });

  it('dismisses a call for good, wrapping to the first when the last one goes', () => {
    const queue = stepCallAlert(queueOf('a', 'b'), 1, NOW, ROTATION);

    expect(queue.currentCallId).toBe('a');
    expect(dismissCallAlert(queue, 'a', NOW).currentCallId).toBe('b');
    expect(dismissCallAlert(queue, 'zzz', NOW)).toBe(queue);
  });

  it('wakes for the next rotation or the next call leaving, whichever comes first', () => {
    const queue = queueOf('a', 'b');

    expect(nextCallAlertChangeAt(EMPTY_CALL_ALERT_QUEUE, NOW, ROTATION)).toBeNull();
    expect(nextCallAlertChangeAt(queueOf('a'), NOW, ROTATION)).toBe(NOW + DISPLAY);
    expect(nextCallAlertChangeAt(queue, NOW + 1, ROTATION)).toBe(NOW + 1 + ROTATION);
    expect(nextCallAlertChangeAt(queue, NOW + 1, 10 * DISPLAY)).toBe(NOW + DISPLAY);
    expect(nextCallAlertChangeAt(toggleCallAlertPause(queue, NOW + 1, ROTATION), NOW + 1, ROTATION)).toBe(NOW + DISPLAY);
  });

  it('formats a countdown as m:ss, rounding up and never below zero', () => {
    expect(formatCountdown(65_000)).toBe('1:05');
    expect(formatCountdown(4_001)).toBe('0:05');
    expect(formatCountdown(-5)).toBe('0:00');
  });
});
