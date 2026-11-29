import { FeatureFlagKeys, type FeatureFlagStatus } from '@resgrid/auth';
import { parseUtcMs } from '@resgrid/core/utils/dates';
import type { FireProtectionAvailability } from '@resgrid/data';
import { FireImpairmentState, type FireWatch, FireWatchObservation, FireWatchRoundMethod, FireWatchState, type FireWatchSummary, type FireWatchView } from '@resgrid/models';

/** Department flag the module needs (besides the Readiness Pro add-on the server checks). */
export const FIRE_WATCH_FLAG = FeatureFlagKeys.FireWatch;

/** What the fire watch screens show: nothing yet (flags or the board still loading), nothing at all, or the module. */
export type FireWatchVisibility = 'loading' | 'hidden' | 'visible';

/**
 * The module shows only while the department has it: the `Readiness.FireWatch` flag on (unknown flags are off) and the board
 * not refused (404 without the flag, 402 without Readiness Pro). A board that never answered yet (offline first launch) waits.
 */
export function fireWatchVisibility(flag: FeatureFlagStatus, availability: FireProtectionAvailability): FireWatchVisibility {
  if (flag === 'disabled' || availability === 'unavailable') return 'hidden';

  if (flag === 'unknown' || availability === 'unknown') return 'loading';

  return 'visible';
}

/** Where the next round stands at `now`. */
export type RoundClock = { kind: 'none' } | { kind: 'due_in'; ms: number } | { kind: 'overdue'; ms: number };

export function roundClock(watch: Pick<FireWatch, 'State' | 'NextRoundDueOn'>, now: number): RoundClock {
  const due = parseUtcMs(watch.NextRoundDueOn);

  if (watch.State !== FireWatchState.Active || due === null) return { kind: 'none' };

  return due > now ? { kind: 'due_in', ms: due - now } : { kind: 'overdue', ms: now - due };
}

/** "12:05" / "1:02:09" for a countdown (whole seconds, never negative). */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');

  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

/** Translation keys (`fire_watch.*`) for the wire enums; unknown values fall back to a generic label. */
export function watchStateKey(state: number): string {
  switch (state) {
    case FireWatchState.Active:
      return 'fire_watch.state.active';
    case FireWatchState.Closed:
      return 'fire_watch.state.closed';
    case FireWatchState.Cancelled:
      return 'fire_watch.state.cancelled';
    default:
      return 'fire_watch.state.unknown';
  }
}

export const watchKindKey = (kind: number): string => `fire_watch.kind.${[1, 2, 3].includes(kind) ? kind : 0}`;

export function roundMethodKey(method: number): string {
  switch (method) {
    case FireWatchRoundMethod.Scan:
      return 'fire_watch.method.scan';
    case FireWatchRoundMethod.Gps:
      return 'fire_watch.method.gps';
    default:
      return 'fire_watch.method.attestation';
  }
}

export const observationKey = (observation: number): string => (observation === FireWatchObservation.IssueFound ? 'fire_watch.observation.issue' : 'fire_watch.observation.clear');

export const impairmentStateKey = (state: number): string => `fire_watch.impairment.state.${[1, 2, 3, 4, 5].includes(state) ? state : 0}`;

export const impairmentKindKey = (kind: number): string => `fire_watch.impairment.kind.${kind === 2 ? 2 : 1}`;

export const systemTypeKey = (type: number): string => `fire_watch.impairment.system.${[1, 2, 3, 4, 5, 6, 7, 8, 9].includes(type) ? type : 99}`;

export const measureKey = (measure: number): string => `fire_watch.impairment.measure.${[1, 2, 3].includes(measure) ? measure : 0}`;

export const notificationPartyKey = (party: number): string => `fire_watch.impairment.party.${[1, 2, 3, 4, 5].includes(party) ? party : 4}`;

/** Precaution flags as translation keys, in bit order. */
export function precautionKeys(precautions: number): string[] {
  return [1, 2, 4, 8, 16, 32, 64].flatMap((bit) => ((precautions & bit) === bit ? [`fire_watch.impairment.precaution.${bit}`] : []));
}

export interface HoursMinutes {
  hours: number;
  minutes: number;
}

/** "3 h 20 min" style parts of a minute total (rounded down). */
export const hoursAndMinutes = (minutes: number): HoursMinutes => {
  const whole = Math.max(0, Math.floor(minutes));

  return { hours: Math.floor(whole / 60), minutes: whole % 60 };
};

/** Out of service now: an active impairment (planned ones have not started; suspended ones are back in service for now). */
export const isImpairmentOutOfService = (state: number): boolean => state === FireImpairmentState.Active;

/** My watches first by need: waiting for my acceptance, overdue, then soonest next round. */
export function sortMyWatches(watches: readonly FireWatchSummary[]): FireWatchSummary[] {
  const rank = (summary: FireWatchSummary): number => (summary.PendingForMe ? 0 : summary.Overdue ? 1 : 2);
  const next = (summary: FireWatchSummary): number => parseUtcMs(summary.Watch.NextRoundDueOn) ?? Number.POSITIVE_INFINITY;

  return [...watches].sort((a, b) => rank(a) - rank(b) || next(a) - next(b) || (a.Watch.Title ?? '').localeCompare(b.Watch.Title ?? ''));
}

/** The member's active watcher row on a watch (accepted or offered), if any. */
export const myWatcherRow = (view: Pick<FireWatchView, 'Watchers'>, userId: string | null | undefined) =>
  userId ? view.Watchers.find((watcher) => !watcher.EndedOn && watcher.UserId.toLowerCase() === userId.toLowerCase()) : undefined;

/** Members a handover may go to: active members other than the current watchers and the hot-work operator. */
export function handoverCandidates<T extends { UserId: string }>(people: readonly T[], view: Pick<FireWatchView, 'Watchers' | 'Watch'>, userId: string | null | undefined): T[] {
  const excluded = new Set([...view.Watchers.filter((watcher) => !watcher.EndedOn).map((watcher) => watcher.UserId.toLowerCase()), (view.Watch.OperatorUserId ?? '').toLowerCase(), (userId ?? '').toLowerCase()]);

  return people.filter((person) => !!person.UserId && !excluded.has(person.UserId.toLowerCase()));
}
