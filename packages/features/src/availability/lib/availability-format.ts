import { toZonedWallClock } from '@resgrid/core/utils/dates';
import type { AvailabilityWriteError } from '@resgrid/data';
import { addRotationDays } from '@resgrid/features/rotations';
import { AvailabilityKind, AvailabilitySource, type AvailabilityWindowData } from '@resgrid/models';

// Pure helpers for the availability screens (Shifts SM4). Weekly windows are department-local: day bits (Sunday = 1 … Saturday = 64), a
// start minute and a length that may cross midnight; one-off windows are UTC moments shown in the department's zone. Dates are
// "yyyy-MM-dd" department-local strings and compare as text.

/** A window kind as a badge: its translation key and colour. */
export interface AvailabilityKindBadge {
  key: string;
  action: 'success' | 'error' | 'info' | 'warning';
}

/** My windows as the screen lists them. */
export interface AvailabilitySections {
  weekly: AvailabilityWindowData[];
  once: AvailabilityWindowData[];
}

const MINUTES_PER_DAY = 1440;

const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;

/** Every day (Sunday … Saturday). */
export const ALL_DAYS = 127;

/** Monday to Friday. */
export const WEEKDAYS = 62;

/** Saturday and Sunday. */
export const WEEKEND_DAYS = 65;

/** The longest one-off window Core takes (14 days). */
export const ONE_OFF_MAX_MINUTES = 14 * MINUTES_PER_DAY;

/** The stand-by lengths offered, in hours, and the response times, in minutes. */
export const STANDBY_HOURS = [1, 2, 4, 8, 12, 24] as const;

export const STANDBY_RESPONSE_MINUTES = [5, 10, 15, 30, 60] as const;

export const DEFAULT_STANDBY_HOURS = 8;

export const DEFAULT_RESPONSE_MINUTES = 10;

/** The weekdays as the screens list them, Monday first (0 = Sunday … 6 = Saturday). */
export const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0] as const;

/** A weekday's bit (0 = Sunday … 6 = Saturday). */
export const dayBit = (weekday: number): number => 1 << weekday;

export const hasDay = (bits: number, weekday: number): boolean => (bits & dayBit(weekday)) !== 0;

export const toggleDay = (bits: number, weekday: number): number => bits ^ dayBit(weekday);

/** A weekday's short name in the member's language (0 = Sunday). */
export const weekdayName = (weekday: number, locale?: string): string => {
  // 4 January 2026 is a Sunday.
  const date = new Date(2026, 0, 4 + weekday, 12);

  try {
    return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date);
  } catch {
    return String(weekday);
  }
};

/** The days a weekly window repeats on: every day, weekdays, weekends, or the days' short names Monday first. */
export const daysOfWeekLabel = (bits: number, t: (key: string) => string, locale?: string): string => {
  const days = bits & ALL_DAYS;

  if (days === ALL_DAYS) return t('availability.days.every_day');

  if (days === WEEKDAYS) return t('availability.days.weekdays');

  if (days === WEEKEND_DAYS) return t('availability.days.weekends');

  return MONDAY_FIRST.flatMap((weekday) => (hasDay(days, weekday) ? [weekdayName(weekday, locale)] : [])).join(', ');
};

/** "HH:mm" for a minute of the day (the time field's value). */
export const minuteToClock = (minute: number | null | undefined): string => {
  if (minute === null || minute === undefined || !Number.isInteger(minute) || minute < 0 || minute >= MINUTES_PER_DAY) return '';

  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
};

/** The minute of the day of an "HH:mm" (or "24:00" as midnight) time, or null. */
export const clockToMinute = (value: string): number | null => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());

  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);

  if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) return null;

  return (hours * 60 + minutes) % MINUTES_PER_DAY;
};

/** A weekly window's length from its start and end times: an end at or before the start ends the next day (equal = 24 hours). */
export const durationBetween = (startMinute: number, endMinute: number): number => {
  const span = (endMinute - startMinute + MINUTES_PER_DAY) % MINUTES_PER_DAY;

  return span === 0 ? MINUTES_PER_DAY : span;
};

/** A minute of the day as the member reads it ("7:00 AM"). */
export const formatClock = (minute: number, locale?: string): string => {
  const normalized = ((minute % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const date = new Date(2000, 0, 1, Math.floor(normalized / 60), normalized % 60);

  try {
    return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(date);
  } catch {
    return minuteToClock(normalized);
  }
};

type Translate = (key: string, options?: Record<string, string | number>) => string;

/** A weekly window's hours: "7:00 AM – 5:00 PM", "(next day)" when it crosses midnight, or its start and length past a day. */
export const weeklyHoursLabel = (t: Translate, startMinute: number, durationMinutes: number, locale?: string): string => {
  const from = formatClock(startMinute, locale);

  if (durationMinutes > MINUTES_PER_DAY) return t('availability.hours_long', { from, hours: Math.round((durationMinutes / 60) * 10) / 10 });
  const to = formatClock(startMinute + durationMinutes, locale);

  return startMinute + durationMinutes > MINUTES_PER_DAY ? t('availability.hours_next_day', { from, to }) : `${from} – ${to}`;
};

/** A window's kind: its translation key and badge colour. An unknown kind reads as available. */
export const availabilityKindLabel = (kind: number): AvailabilityKindBadge => {
  switch (kind) {
    case AvailabilityKind.Unavailable:
      return { key: 'availability.kind.unavailable', action: 'error' };
    case AvailabilityKind.Preferred:
      return { key: 'availability.kind.preferred', action: 'info' };
    case AvailabilityKind.Standby:
      return { key: 'availability.kind.standby', action: 'warning' };
    default:
      return { key: 'availability.kind.available', action: 'success' };
  }
};

export const AVAILABILITY_KINDS = [AvailabilityKind.Available, AvailabilityKind.Unavailable, AvailabilityKind.Preferred, AvailabilityKind.Standby] as const;

/** Who wrote a window, when it was not the member: a translation key, or null. */
export const availabilitySourceKey = (source: number | null | undefined): string | null => {
  switch (source) {
    case AvailabilitySource.Supervisor:
      return 'availability.source.supervisor';
    case AvailabilitySource.Integration:
      return 'availability.source.integration';
    case AvailabilitySource.Converted:
      return 'availability.source.converted';
    default:
      return null;
  }
};

/** A write's error as a translation key (`availability.errors.invalid_duration`…). */
export const availabilityErrorKey = (error: AvailabilityWriteError | null | undefined): string => `availability.errors.${error ?? 'unknown'}`;

export const isWeekly = (window: Pick<AvailabilityWindowData, 'DaysOfWeek'>): boolean => (window.DaysOfWeek & ALL_DAYS) !== 0;

const instantMs = (value: string | null | undefined): number => {
  if (!value) return Number.NaN;
  const iso = /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`;

  return new Date(iso).getTime();
};

/** A one-off window that has not ended (now or ahead). */
export const isCurrentOneOff = (window: AvailabilityWindowData, now: Date): boolean => !isWeekly(window) && instantMs(window.EndsOnUtc) > now.getTime();

/**
 * The windows as the screen lists them: weekly ones by first day and start, then one-off ones that have not ended, soonest first. One-off
 * windows that are over are left out (they no longer say anything).
 */
export const sectionWindows = (windows: readonly AvailabilityWindowData[], now: Date): AvailabilitySections => {
  const firstDay = (bits: number): number => MONDAY_FIRST.findIndex((weekday) => hasDay(bits, weekday));
  const weekly = windows.filter(isWeekly).sort((a, b) => firstDay(a.DaysOfWeek) - firstDay(b.DaysOfWeek) || (a.StartMinuteOfDay ?? 0) - (b.StartMinuteOfDay ?? 0));
  const once = windows.filter((window) => isCurrentOneOff(window, now)).sort((a, b) => instantMs(a.StartsOnUtc) - instantMs(b.StartsOnUtc));

  return { weekly, once };
};

const localDate = (wall: { year: number; month: number; day: number }): string => `${String(wall.year).padStart(4, '0')}-${String(wall.month).padStart(2, '0')}-${String(wall.day).padStart(2, '0')}`;

/**
 * Whether a weekly window covers `now` in the department's zone: one of its days started it within its length, on a date inside its
 * effective dates (the date it started on, so a night that crosses midnight counts from the evening before).
 */
export const weeklyWindowActive = (window: AvailabilityWindowData, now: Date, zoneId: string | null | undefined): boolean => {
  const start = window.StartMinuteOfDay;
  const duration = window.DurationMinutes;

  if (!isWeekly(window) || start === null || start === undefined || !duration || duration <= 0) return false;
  const wall = toZonedWallClock(now, zoneId);
  const weekday = new Date(wall.year, wall.month - 1, wall.day, 12).getDay();
  const minuteOfDay = wall.hour * 60 + wall.minute;
  const nowOfWeek = weekday * MINUTES_PER_DAY + minuteOfDay;
  const today = localDate(wall);

  for (let day = 0; day < 7; day++) {
    if (!hasDay(window.DaysOfWeek, day)) continue;
    const startOfWeek = day * MINUTES_PER_DAY + start;
    const since = (((nowOfWeek - startOfWeek) % MINUTES_PER_WEEK) + MINUTES_PER_WEEK) % MINUTES_PER_WEEK;

    if (since >= duration) continue;
    const daysBack = since > minuteOfDay ? Math.ceil((since - minuteOfDay) / MINUTES_PER_DAY) : 0;
    const startedOn = addRotationDays(today, -daysBack);

    if (window.EffectiveFrom && startedOn < window.EffectiveFrom) continue;

    if (window.EffectiveTo && startedOn > window.EffectiveTo) continue;

    return true;
  }

  return false;
};

/** The member's stand-by now: a one-off stand-by window running now (it can be ended), else a weekly one covering now, else none. */
export type ActiveStandby = { kind: 'once'; window: AvailabilityWindowData } | { kind: 'weekly'; window: AvailabilityWindowData } | null;

export const activeStandby = (windows: readonly AvailabilityWindowData[] | null, now: Date, zoneId: string | null | undefined): ActiveStandby => {
  const standby = (windows ?? []).filter((window) => window.Kind === AvailabilityKind.Standby);
  const once = standby.find((window) => !isWeekly(window) && instantMs(window.StartsOnUtc) <= now.getTime() && instantMs(window.EndsOnUtc) > now.getTime());

  if (once) return { kind: 'once', window: once };
  const weekly = standby.find((window) => weeklyWindowActive(window, now, zoneId));

  return weekly ? { kind: 'weekly', window: weekly } : null;
};

/** A new one-off stand-by window from now for `hours`, reachable within `responseMinutes`. */
export const standbyWindow = (now: Date, hours: number, responseMinutes: number): AvailabilityWindowData => ({
  MemberAvailabilityId: 0,
  Kind: AvailabilityKind.Standby,
  DaysOfWeek: 0,
  StartsOnUtc: now.toISOString(),
  EndsOnUtc: new Date(now.getTime() + hours * 3_600_000).toISOString(),
  ResponseMinutes: responseMinutes,
});

/** The running one-off stand-by window ended now (null when it has not started: delete it instead). */
export const endedStandby = (window: AvailabilityWindowData, now: Date): AvailabilityWindowData | null => (instantMs(window.StartsOnUtc) < now.getTime() ? { ...window, EndsOnUtc: now.toISOString() } : null);

/** Minutes between two UTC instants (NaN when either is not one). */
export const minutesBetween = (fromUtc: string, toUtc: string): number => (instantMs(toUtc) - instantMs(fromUtc)) / 60_000;
