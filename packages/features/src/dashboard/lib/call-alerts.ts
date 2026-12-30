/**
 * Station call alerts (BigBoard): when a call comes in, the board shows it full screen with what the crew needs while it
 * gets ready — the call, who is dispatched from this station, and the drive from the station. Several calls rotate, each
 * shown for the configured pause with a countdown to the next, and every call leaves the overlay after the configured
 * display time (or when it closes). Pure: the host hook supplies the clock, the calls and their dispatches.
 */
import { parseUtcMs } from '@resgrid/core/utils/dates';
import { dispatchKind } from '@resgrid/features/calls/lib/call-dispatch';
import { callPoint as callLocationPoint, isUsablePoint } from '@resgrid/features/calls/lib/call-location';
import { CallState, isScheduledCall } from '@resgrid/features/calls/lib/call-time';
import type { CallResultData, DispatchedEventResultData, GroupResultData } from '@resgrid/models';
import { z } from 'zod';

import { AUTO_SCROLL_SPEEDS, type AutoScrollSpeed } from './auto-scroll';

// ---- Settings ----------------------------------------------------------------------------------------------------

export const ROTATION_SECONDS_MIN = 5;
export const ROTATION_SECONDS_MAX = 300;
export const ROTATION_SECONDS_STEP = 5;
export const DISPLAY_MINUTES_MIN = 1;
export const DISPLAY_MINUTES_MAX = 60;

export interface CallAlertSettings {
  /** Show new calls over the board. Off until the board is set up for it. */
  enabled: boolean;
  /** The station (group id) this board hangs in; '' for none (every new call, no directions). */
  stationGroupId: string;
  /** With a station: only calls that dispatch the station (its units, its people, or the station itself). */
  stationCallsOnly: boolean;
  /** Seconds each call stays up before the next one is shown, when several are up. */
  rotationSeconds: number;
  /** Minutes a call stays in the overlay after it came in. */
  displayMinutes: number;
  /** The route map and driving directions from the station. */
  showDirections: boolean;
  /** Text too long for the screen scrolls by itself. */
  autoScroll: boolean;
  /** How fast it scrolls (faster when the text would not fit in the call's time). */
  autoScrollSpeed: AutoScrollSpeed;
}

export const defaultCallAlertSettings = (): CallAlertSettings => ({
  enabled: false,
  stationGroupId: '',
  stationCallsOnly: true,
  rotationSeconds: 20,
  displayMinutes: 5,
  showDirections: true,
  autoScroll: true,
  autoScrollSpeed: 'slow',
});

const clampedInteger = (min: number, max: number, fallback: number) =>
  z
    .number()
    .refine((value) => Number.isFinite(value))
    .transform((value) => Math.min(max, Math.max(min, Math.round(value))))
    .catch(fallback);

const DEFAULTS = defaultCallAlertSettings();

/**
 * Settings as stored: every field checked, numbers clamped to their range, anything unreadable (a field a later build
 * dropped, a value of the wrong kind, no stored value at all) back to its default.
 */
export const callAlertSettingsSchema = z
  .object({
    enabled: z.boolean().catch(DEFAULTS.enabled),
    stationGroupId: z.string().trim().catch(DEFAULTS.stationGroupId),
    stationCallsOnly: z.boolean().catch(DEFAULTS.stationCallsOnly),
    rotationSeconds: clampedInteger(ROTATION_SECONDS_MIN, ROTATION_SECONDS_MAX, DEFAULTS.rotationSeconds),
    displayMinutes: clampedInteger(DISPLAY_MINUTES_MIN, DISPLAY_MINUTES_MAX, DEFAULTS.displayMinutes),
    showDirections: z.boolean().catch(DEFAULTS.showDirections),
    autoScroll: z.boolean().catch(DEFAULTS.autoScroll),
    autoScrollSpeed: z.enum(AUTO_SCROLL_SPEEDS).catch(DEFAULTS.autoScrollSpeed),
  })
  .catch(defaultCallAlertSettings);

/** Settings after a change: numbers clamped to their range (a stepper or a stored value can never put the board out of range). */
export const normalizeCallAlertSettings = (settings: CallAlertSettings): CallAlertSettings => callAlertSettingsSchema.parse(settings);

export const rotationMs = (settings: Pick<CallAlertSettings, 'rotationSeconds'>): number => settings.rotationSeconds * 1000;

export const displayMs = (settings: Pick<CallAlertSettings, 'displayMinutes'>): number => settings.displayMinutes * 60 * 1000;

// ---- Stations ----------------------------------------------------------------------------------------------------

/**
 * The station and every group under it (a station's shifts or companies set up as child groups): a person in one of them
 * is from this station.
 */
export const stationGroupIds = (stationId: string, groups: readonly Pick<GroupResultData, 'GroupId' | 'ParentGroupId'>[]): Set<string> => {
  const ids = new Set<string>();

  if (!stationId) return ids;
  ids.add(stationId);
  let added = true;

  // Breadth by passes: a group whose parent is already in joins; stops when a pass adds nothing (cycles end too).
  while (added) {
    added = false;

    for (const group of groups) {
      const id = String(group.GroupId);
      const parent = group.ParentGroupId ? String(group.ParentGroupId) : '';

      if (parent && ids.has(parent) && !ids.has(id)) {
        ids.add(id);
        added = true;
      }
    }
  }

  return ids;
};

/** A dispatch row from the station: a unit housed there, a person in it, or the station (group) dispatched itself. */
export const isStationDispatch = (dispatch: Pick<DispatchedEventResultData, 'Type' | 'Id' | 'GroupId'>, stationIds: ReadonlySet<string>): boolean => {
  if (stationIds.size === 0) return false;

  if (dispatch.GroupId && stationIds.has(String(dispatch.GroupId))) return true;

  return dispatchKind(dispatch.Type) === 'group' && !!dispatch.Id && stationIds.has(String(dispatch.Id));
};

export interface StationDispatchSplit {
  /** Units housed at the station. */
  units: DispatchedEventResultData[];
  /** People in the station (or one of its groups). */
  personnel: DispatchedEventResultData[];
  /** The station itself, and its groups, dispatched as a whole. */
  groups: DispatchedEventResultData[];
  /** Everything else on the call: other stations' units and people, roles. */
  others: DispatchedEventResultData[];
}

/** Who the call sent from this station, by kind, and everyone else on it. Without a station everything is "others". */
export const splitStationDispatches = (dispatches: readonly DispatchedEventResultData[], stationIds: ReadonlySet<string>): StationDispatchSplit => {
  const split: StationDispatchSplit = { units: [], personnel: [], groups: [], others: [] };

  for (const dispatch of dispatches) {
    if (!isStationDispatch(dispatch, stationIds)) {
      split.others.push(dispatch);
      continue;
    }

    const kind = dispatchKind(dispatch.Type);

    if (kind === 'unit') split.units.push(dispatch);
    else if (kind === 'personnel') split.personnel.push(dispatch);
    else if (kind === 'group') split.groups.push(dispatch);
    else split.others.push(dispatch);
  }

  return split;
};

/** A point as `[longitude, latitude]`. */
export type LonLat = [number, number];

/** The station's map point from its stored coordinates; null when it has none (directions then cannot start there). */
export const stationPoint = (group: Pick<GroupResultData, 'Latitude' | 'Longitude'> | null | undefined): LonLat | null => {
  if (!group || !isUsablePoint(group.Latitude, group.Longitude)) return null;

  return [Number(group.Longitude), Number(group.Latitude)];
};

/** The call's map point (its coordinates, else its "lat,lon" geolocation); null when it has none or it is withheld. */
export const callPoint = (call: CallResultData): LonLat | null => {
  const point = callLocationPoint(call);

  return point ? [point.longitude, point.latitude] : null;
};

// ---- Which calls alert --------------------------------------------------------------------------------------------

/** A call older than the display time by more than this (clock differences between board and server) never alerts. */
export const ALERT_AGE_GRACE_MS = 2 * 60 * 1000;

/**
 * When the call went out: the latest of its scheduled time, dispatch time and logged time (a scheduled call goes out at
 * its scheduled time, long after it was logged); null when none reads.
 */
export const callDispatchedAt = (call: Pick<CallResultData, 'DispatchedOnUtc' | 'LoggedOnUtc' | 'ScheduledOnUtc'>): number | null => {
  let latest: number | null = null;

  for (const value of [call.ScheduledOnUtc, call.DispatchedOnUtc, call.LoggedOnUtc]) {
    const at = parseUtcMs(value);

    if (at !== null && (latest === null || at > latest)) latest = at;
  }

  return latest;
};

export interface CallAlertSelectionInput {
  calls: readonly CallResultData[];
  /** Calls this board has already dealt with (alerted, too old, or open when it started watching). */
  seen: ReadonlySet<string>;
  now: number;
  settings: CallAlertSettings;
  /** The station and its groups (`stationGroupIds`); empty without a station. */
  stationIds: ReadonlySet<string>;
  /** Dispatches by call id, for the calls read so far. */
  dispatches: Readonly<Partial<Record<string, readonly DispatchedEventResultData[]>>>;
}

export interface CallAlertSelection {
  /** New calls to show, oldest first (so the newest ends up in front). */
  alert: string[];
  /** Calls to mark seen without showing (went out longer ago than the display time). */
  skip: string[];
  /** New calls that may still alert: waiting for their dispatches, or not dispatching the station (yet). */
  waiting: string[];
  /** Waiting calls whose dispatches have not been read at all. */
  needsDispatches: string[];
}

/** The station filter is on: a station is chosen and only its calls count. */
export const filtersByStation = (settings: Pick<CallAlertSettings, 'stationGroupId' | 'stationCallsOnly'>): boolean => settings.stationCallsOnly && settings.stationGroupId !== '';

/**
 * The open calls new to this board and what to do with each. A call alerts once: when it is active, not scheduled for
 * later, went out within the display time and — with the station filter on — dispatches the station. A call that does not
 * dispatch the station yet keeps waiting until it is too old, since a dispatcher may add the station after saving it.
 */
export const selectCallAlerts = ({ calls, seen, now, settings, stationIds, dispatches }: CallAlertSelectionInput): CallAlertSelection => {
  const result: CallAlertSelection = { alert: [], skip: [], waiting: [], needsDispatches: [] };
  const maxAge = displayMs(settings) + ALERT_AGE_GRACE_MS;
  const byStation = filtersByStation(settings);
  const alerting: { id: string; at: number }[] = [];

  for (const call of calls) {
    const id = call.CallId;

    if (!id || seen.has(id) || call.State !== CallState.Active || isScheduledCall(call, now)) continue;
    const at = callDispatchedAt(call);

    if (at !== null && now - at > maxAge) {
      result.skip.push(id);
      continue;
    }

    if (!byStation) {
      alerting.push({ id, at: at ?? now });
      continue;
    }

    const callDispatches = dispatches[id];

    if (!callDispatches) {
      result.waiting.push(id);
      result.needsDispatches.push(id);
    } else if (callDispatches.some((dispatch) => isStationDispatch(dispatch, stationIds))) {
      alerting.push({ id, at: at ?? now });
    } else {
      result.waiting.push(id);
    }
  }

  alerting.sort((a, b) => a.at - b.at);
  result.alert = alerting.map((entry) => entry.id);

  return result;
};

/**
 * The calls out when the board starts watching: never alerted (only calls that come in afterwards are new). Scheduled
 * and pending calls stay unseen, so they alert when they go out.
 */
export const baselineSeenCalls = (calls: readonly CallResultData[], now: number): Set<string> => {
  const seen = new Set<string>();

  for (const call of calls) if (call.CallId && call.State === CallState.Active && !isScheduledCall(call, now)) seen.add(call.CallId);

  return seen;
};

// ---- The rotation ------------------------------------------------------------------------------------------------

export interface CallAlertEntry {
  callId: string;
  /** When it came in on this board. */
  shownAt: number;
  /** When it leaves the overlay (the display time after it came in). */
  expiresAt: number;
}

export interface CallAlertQueue {
  /** Newest first. */
  entries: CallAlertEntry[];
  currentCallId: string | null;
  /** When the call on screen came up (or the rotation resumed, less the time it had already run). */
  rotationStartedAt: number;
  /** Rotation time left while paused; null while rotating. */
  pausedRemainingMs: number | null;
}

export const EMPTY_CALL_ALERT_QUEUE: CallAlertQueue = { entries: [], currentCallId: null, rotationStartedAt: 0, pausedRemainingMs: null };

/** A new call comes in: it goes in front and on screen at once (the newest call is the one the crew is turning out for). */
export const enqueueCallAlert = (queue: CallAlertQueue, callId: string, now: number, displayTimeMs: number): CallAlertQueue => {
  if (queue.entries.some((entry) => entry.callId === callId)) return queue;

  return { entries: [{ callId, shownAt: now, expiresAt: now + displayTimeMs }, ...queue.entries], currentCallId: callId, rotationStartedAt: now, pausedRemainingMs: null };
};

/**
 * Keeps the entries `keep` accepts; when the call on screen goes, the one after it comes up (else the first). A paused
 * rotation stays paused with the time it had left.
 */
const keepEntries = (queue: CallAlertQueue, keep: (entry: CallAlertEntry) => boolean, now: number): CallAlertQueue => {
  const entries = queue.entries.filter(keep);

  if (entries.length === queue.entries.length) return queue;

  if (entries.length === 0) return EMPTY_CALL_ALERT_QUEUE;

  if (queue.currentCallId !== null && entries.some((entry) => entry.callId === queue.currentCallId)) return { ...queue, entries };
  const oldIndex = queue.entries.findIndex((entry) => entry.callId === queue.currentCallId);
  // The first kept entry that stood after the one on screen, else wrap to the first.
  const next = queue.entries.slice(oldIndex + 1).find(keep) ?? entries[0];

  return { entries, currentCallId: next.callId, rotationStartedAt: now, pausedRemainingMs: queue.pausedRemainingMs };
};

/** Drops calls past their display time and, when `openCallIds` is given, calls no longer open (closed or cancelled). */
export const pruneCallAlerts = (queue: CallAlertQueue, now: number, openCallIds?: ReadonlySet<string>): CallAlertQueue =>
  keepEntries(queue, (entry) => entry.expiresAt > now && (!openCallIds || openCallIds.has(entry.callId)), now);

/** The crew dismissed a call: it leaves the overlay (it does not come back). */
export const dismissCallAlert = (queue: CallAlertQueue, callId: string, now: number): CallAlertQueue => keepEntries(queue, (entry) => entry.callId !== callId, now);

const indexOfCurrent = (queue: CallAlertQueue): number =>
  Math.max(
    0,
    queue.entries.findIndex((entry) => entry.callId === queue.currentCallId)
  );

/** Shows the next (1) or previous (-1) call; the rotation starts over (a paused rotation stays paused, with its full time). */
export const stepCallAlert = (queue: CallAlertQueue, direction: 1 | -1, now: number, rotationTimeMs: number): CallAlertQueue => {
  const count = queue.entries.length;

  if (count < 2) return queue;
  const next = queue.entries[(indexOfCurrent(queue) + direction + count) % count];

  return { ...queue, currentCallId: next.callId, rotationStartedAt: now, pausedRemainingMs: queue.pausedRemainingMs === null ? null : rotationTimeMs };
};

/** Rotation time left for the call on screen; null when nothing rotates (one call or none). */
export const rotationRemainingMs = (queue: CallAlertQueue, now: number, rotationTimeMs: number): number | null => {
  if (queue.entries.length < 2) return null;

  if (queue.pausedRemainingMs !== null) return queue.pausedRemainingMs;

  return Math.max(0, rotationTimeMs - (now - queue.rotationStartedAt));
};

/** Moves on to the next call once the one on screen has had its time; one step per call (a board that slept does not skip ahead). */
export const rotateCallAlerts = (queue: CallAlertQueue, now: number, rotationTimeMs: number): CallAlertQueue => {
  const remaining = rotationRemainingMs(queue, now, rotationTimeMs);

  if (remaining === null || remaining > 0 || queue.pausedRemainingMs !== null) return queue;

  return stepCallAlert(queue, 1, now, rotationTimeMs);
};

/** Pauses the rotation where it is, or resumes it with the time it had left. The display time keeps running either way. */
export const toggleCallAlertPause = (queue: CallAlertQueue, now: number, rotationTimeMs: number): CallAlertQueue => {
  if (queue.pausedRemainingMs !== null) return { ...queue, rotationStartedAt: now - (rotationTimeMs - queue.pausedRemainingMs), pausedRemainingMs: null };

  return { ...queue, pausedRemainingMs: Math.max(0, rotationTimeMs - (now - queue.rotationStartedAt)) };
};

/** When something next changes on its own (a rotation or a call leaving); null when nothing will. */
export const nextCallAlertChangeAt = (queue: CallAlertQueue, now: number, rotationTimeMs: number): number | null => {
  if (queue.entries.length === 0) return null;
  let next = Math.min(...queue.entries.map((entry) => entry.expiresAt));
  const remaining = rotationRemainingMs(queue, now, rotationTimeMs);

  if (remaining !== null && queue.pausedRemainingMs === null) next = Math.min(next, now + remaining);

  return next;
};

export const currentCallAlert = (queue: CallAlertQueue): CallAlertEntry | null => queue.entries.find((entry) => entry.callId === queue.currentCallId) ?? null;

/** "m:ss" for a countdown (never negative). */
export const formatCountdown = (ms: number): string => {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${String(seconds).padStart(2, '0')}`;
};
