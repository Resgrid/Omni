import { addLocalDays } from '@resgrid/core/utils/dates';
import { rosterDatesCovered } from '@resgrid/features/shift-roster';
import { type RosterRangeDayData, type RosterRangeShiftDayData, ShiftDayMyStatus, type ShiftDayResultData } from '@resgrid/models';

import { getDateKey } from './shift-time';

// The Shifts calendar's week and agenda (shifts plan §5.4 "multi-day calendar", SF-20, SF-32): weeks start on the locale's first day,
// and a shift that runs past midnight (a night shift, a 24 or 48 h tour) shows on every department-local day it covers, not only the
// day it starts on.

/** Regions whose week starts on Sunday or Saturday (CLDR); every other region starts on Monday. */
const SUNDAY_REGIONS = new Set(['AG', 'AS', 'BR', 'BS', 'BZ', 'CA', 'CN', 'CO', 'DO', 'GT', 'HK', 'HN', 'IL', 'IN', 'JM', 'JP', 'KR', 'MX', 'NI', 'PA', 'PE', 'PH', 'PR', 'PT', 'SA', 'SV', 'TH', 'TW', 'US', 'VE', 'ZA']);

const SATURDAY_REGIONS = new Set(['AE', 'AF', 'BH', 'DJ', 'DZ', 'EG', 'IQ', 'IR', 'JO', 'KW', 'LY', 'OM', 'QA', 'SD', 'SY']);

/** The region a bare language means here: English is US English, Arabic starts its week on Saturday. */
const LANGUAGE_REGIONS = new Map([
  ['en', 'US'],
  ['ar', 'EG'],
]);

interface WeekInfoLocale {
  getWeekInfo?: () => { firstDay: number };
  weekInfo?: { firstDay: number };
}

/** The first day of the week for a locale (0 = Sunday … 6 = Saturday): the engine's week data when it has it, else the CLDR regions. */
export const firstDayOfWeek = (locale?: string | null): number => {
  if (!locale) return 0;

  try {
    // SAFETY: getWeekInfo / weekInfo are optional members of Intl.Locale (missing on older engines); both are checked before use.
    const info = new Intl.Locale(locale) as Intl.Locale & WeekInfoLocale;
    const firstDay = info.getWeekInfo?.().firstDay ?? info.weekInfo?.firstDay;

    if (firstDay && firstDay >= 1 && firstDay <= 7) return firstDay % 7;
  } catch {
    // An unknown tag falls through to the region table.
  }

  const [language, region] = locale.replace('_', '-').split('-');
  const country = (region ?? LANGUAGE_REGIONS.get(language.toLowerCase()) ?? '').toUpperCase();

  if (SUNDAY_REGIONS.has(country)) return 0;

  return SATURDAY_REGIONS.has(country) ? 6 : 1;
};

/** Weekday of a "yyyy-MM-dd" calendar date (0 = Sunday); -1 when it is not a date. */
export const weekdayOf = (day: string): number => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);

  return match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay() : -1;
};

/** The first date of the week holding `day`, for weeks starting on `weekStart`. */
export const weekStartOf = (day: string, weekStart: number): string => {
  const weekday = weekdayOf(day);

  return weekday < 0 ? day : addLocalDays(day, -((weekday - weekStart + 7) % 7));
};

/** The seven dates of the week starting on `start`. */
export const weekDates = (start: string): string[] => Array.from({ length: 7 }, (_, index) => addLocalDays(start, index));

/** Items rotated so the list starts at `first` (weekday labels for a week starting on Monday or Saturday). */
export const rotateWeek = <T>(items: readonly T[], first: number): T[] => [...items.slice(first), ...items.slice(0, first)];

/** How many days before a week a shift can start and still run into it (a 48 h tour started two days before). */
export const AGENDA_LOOKBACK_DAYS = 2;

/** One shift day on one agenda date: where it starts, or a day it continues into. */
export interface AgendaEntry {
  shiftDay: RosterRangeShiftDayData;
  /** Started on an earlier date (a night shift's morning, a tour's second day). */
  continued: boolean;
}

/**
 * Each of `dates` with the shift days on it, in the department's zone: a range lists a shift day only on its start date, so a night shift
 * also lands on the next morning (continued) and a 48 h tour on the two days after. Continued days first, then by start.
 */
export const agendaByDate = (days: readonly RosterRangeDayData[], zoneId: string | null | undefined, dates: readonly string[]): Map<string, AgendaEntry[]> => {
  const agenda = new Map<string, AgendaEntry[]>(dates.map((date) => [date, []]));

  for (const day of days) {
    for (const shiftDay of day.ShiftDays) {
      const covered = rosterDatesCovered(shiftDay.StartsOnUtc, shiftDay.EndsOnUtc, zoneId);
      // A shift day the zone math cannot place stays on the date the range listed it under.
      const placed = covered.length > 0 ? covered : [day.Date];

      placed.forEach((date, index) => agenda.get(date)?.push({ shiftDay, continued: index > 0 }));
    }
  }

  for (const entries of agenda.values()) {
    entries.sort((a, b) => Number(b.continued) - Number(a.continued) || a.shiftDay.StartsOnUtc.localeCompare(b.shiftDay.StartsOnUtc) || (a.shiftDay.ShiftName ?? '').localeCompare(b.shiftDay.ShiftName ?? ''));
  }

  return agenda;
};

/** Department-local dates a wall-clock shift covers after its start date: a 19:00–07:00 shift covers the next day; ending at 00:00 does not. */
export const wallClockCarryDates = (start: string | null | undefined, end: string | null | undefined): string[] => {
  const startKey = getDateKey(start);
  const endKey = getDateKey(end);

  if (!startKey || !endKey || endKey <= startKey) return [];
  // The end is exclusive: a shift ending exactly at midnight ends on the day before.
  const endsAtMidnight = /[T ]00:00(?::00)?/.test(end ?? '');
  const lastKey = endsAtMidnight ? addLocalDays(endKey, -1) : endKey;
  const dates: string[] = [];

  for (let date = addLocalDays(startKey, 1); date <= lastKey && dates.length < 14; date = addLocalDays(date, 1)) dates.push(date);

  return dates;
};

/**
 * What follows a wall-clock shift's times when it ends on a later day (SF-20): "(next day)" for a night shift, "(+2 days)" for a 48 h tour,
 * nothing when it ends the same day or exactly at midnight.
 */
export const endsLaterLabel = (start: string | null | undefined, end: string | null | undefined, t: (key: string, options?: Record<string, string | number>) => string): string => {
  const days = wallClockCarryDates(start, end).length;

  if (days === 0) return '';

  return days === 1 ? t('shifts.overnight') : t('shift_roster.ends_days_later', { count: days });
};

/** What a month cell shows for shifts that started on an earlier day and run into it. */
export interface CarryOverSummary {
  /** I am on (or waiting on) one of them. */
  mine: boolean;
}

/** The dates shifts run into after their start date (SF-20), so the month grid marks a night shift's morning too. */
export const summarizeCarryOver = (days: readonly ShiftDayResultData[]): Map<string, CarryOverSummary> => {
  const map = new Map<string, CarryOverSummary>();

  for (const day of days) {
    const mine = day.MyStatus === ShiftDayMyStatus.OnRoster || day.MyStatus === ShiftDayMyStatus.PendingApproval;

    for (const date of wallClockCarryDates(day.Start || day.ShiftDay, day.End)) map.set(date, { mine: (map.get(date)?.mine ?? false) || mine });
  }

  return map;
};
