import { addLocalDays, formatUtcInDepartmentTime, localDaysBetween, parseApiUtcDate, zonedDateKey } from '@resgrid/core/utils/dates';
import { type RosterRangeDayData, type RosterRangeShiftDayData, type RosterSegmentResultData, RosterSegmentSource, RosterSegmentState } from '@resgrid/models';

// Roster presentation shared by every app (Shifts SM1/SM2): the resolver's segments carry UTC instants, shown in the department's zone
// (SF-17) with the end marked when it falls on a later department-local day (a 12 h night "next day", a 48 h tour "+2 days"; SF-20).

type Translate = (key: string, options?: Record<string, string | number>) => string;

const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };

/** A UTC instant's time of day in the department's zone. */
export const formatRosterTime = (utc: string | null | undefined, zoneId: string | null | undefined, locale?: string): string => formatUtcInDepartmentTime(utc, zoneId, TIME, locale);

/** A department-local "yyyy-MM-dd" as a short date ("Tue, Dec 8"), read as a calendar date (no zone, no clock). */
export const formatRosterDay = (day: string, locale?: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);

  if (!match) return day;

  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))));
  } catch {
    return day;
  }
};

/** Whole department-local days from the start's date to the end's date (0 same day, 1 a night shift, 2 a 48 h tour). */
export const rosterSpanDays = (startsOnUtc: string | null | undefined, endsOnUtc: string | null | undefined, zoneId: string | null | undefined): number => {
  const start = zonedDateKey(startsOnUtc, zoneId);
  // The end is exclusive: a window ending exactly at midnight ends on the day before.
  const endDate = parseApiUtcDate(endsOnUtc);
  const end = endDate ? zonedDateKey(new Date(endDate.getTime() - 1), zoneId) : '';
  const days = start && end ? localDaysBetween(start, end) : 0;

  return Number.isFinite(days) && days > 0 ? days : 0;
};

/** "19:00 – 07:00 (next day)" / "07:00 – 07:00 (+2 days)" in the department's zone. */
export const formatRosterWindow = (startsOnUtc: string | null | undefined, endsOnUtc: string | null | undefined, zoneId: string | null | undefined, t: Translate, locale?: string): string => {
  const range = `${formatRosterTime(startsOnUtc, zoneId, locale)} – ${formatRosterTime(endsOnUtc, zoneId, locale)}`;
  const span = rosterSpanDays(startsOnUtc, endsOnUtc, zoneId);

  if (span === 0) return range;

  return `${range} ${span === 1 ? t('shift_roster.ends_next_day') : t('shift_roster.ends_days_later', { count: span })}`;
};

/**
 * The department-local dates an instant window covers (its start date through the date of its last minute), so a night shift shows on
 * both days and a 48 h tour on all three (SF-20). At most `limit` dates.
 */
export const rosterDatesCovered = (startsOnUtc: string | null | undefined, endsOnUtc: string | null | undefined, zoneId: string | null | undefined, limit: number = 15): string[] => {
  const start = zonedDateKey(startsOnUtc, zoneId);

  if (!start) return [];
  const span = Math.min(rosterSpanDays(startsOnUtc, endsOnUtc, zoneId), limit - 1);
  const dates: string[] = [start];

  for (let index = 1; index <= span; index += 1) dates.push(addLocalDays(start, index));

  return dates;
};

/** Translation key of a segment's source ("Standing", "Trade", "Static crew", "Holdover"…). */
export const rosterSourceKey = (source: number): string => {
  switch (source) {
    case RosterSegmentSource.Standing:
      return 'shift_roster.source.standing';
    case RosterSegmentSource.Signup:
      return 'shift_roster.source.signup';
    case RosterSegmentSource.SupervisorAssigned:
      return 'shift_roster.source.assigned';
    case RosterSegmentSource.Trade:
      return 'shift_roster.source.trade';
    case RosterSegmentSource.StaticCrew:
      return 'shift_roster.source.static_crew';
    case RosterSegmentSource.Dispatcher:
      return 'shift_roster.source.dispatcher';
    case RosterSegmentSource.Callback:
      return 'shift_roster.source.callback';
    case RosterSegmentSource.Holdover:
      return 'shift_roster.source.holdover';
    case RosterSegmentSource.EarlyRelief:
      return 'shift_roster.source.early_relief';
    case RosterSegmentSource.Partial:
      return 'shift_roster.source.partial';
    default:
      return 'shift_roster.source.other';
  }
};

/** What a member's standing on a segment reads as: on duty, Off (leave, never its type) or waiting for approval. */
export type RosterMemberState = 'on' | 'off' | 'pending';

export const rosterMemberState = (segment: Pick<RosterSegmentResultData, 'OnLeave' | 'State'>): RosterMemberState => (segment.OnLeave ? 'off' : segment.State === RosterSegmentState.WaitingForApproval ? 'pending' : 'on');

/** A segment's member name; a placeholder when the server could not name them. */
export const rosterMemberName = (segment: Pick<RosterSegmentResultData, 'Name'>, t: Translate): string => segment.Name?.trim() || t('shift_roster.unnamed_member');

/**
 * The segments a roster view shows: hidden members (Core flags them to shift supervisors) stay off every roster list and count, as on
 * the personnel list. Every roster view reads segments through this.
 */
export const shownRosterSegments = (segments: readonly RosterSegmentResultData[]): RosterSegmentResultData[] => segments.filter((segment) => !segment.IsHiddenMember);

/** Segments in name order, one per member and window (the resolver can list a member more than once for partial windows). */
export const sortSegmentsByName = (segments: readonly RosterSegmentResultData[]): RosterSegmentResultData[] =>
  [...segments].sort((a, b) => (a.Name ?? '').localeCompare(b.Name ?? '') || a.StartsOnUtc.localeCompare(b.StartsOnUtc));

/** Members counted on a shift day: confirmed and not on leave, each member once (hidden members are not counted). */
export const onDutyMemberCount = (segments: readonly RosterSegmentResultData[]): number => new Set(shownRosterSegments(segments).flatMap((segment) => (segment.OnDuty ? [segment.UserId] : []))).size;

/** The shift days of a range in start order, each date's days together (a range lists a day only on its own start date). */
export const rangeShiftDays = (days: readonly RosterRangeDayData[]): RosterRangeShiftDayData[] =>
  days.flatMap((day) => day.ShiftDays).sort((a, b) => a.StartsOnUtc.localeCompare(b.StartsOnUtc) || (a.ShiftName ?? '').localeCompare(b.ShiftName ?? ''));

/** A shift day's open role needs (still needed), "Engineer 1, Firefighter 2". */
export const formatShiftDayNeeds = (shiftDay: Pick<RosterRangeShiftDayData, 'Needs'>): { label: string; needed: number }[] =>
  shiftDay.Needs.flatMap((group) => group.Roles.filter((role) => role.Needed > 0).map((role) => ({ label: [group.GroupName, role.RoleName].filter((part) => !!part).join(' · '), needed: role.Needed })));
