import { formatUtcInDepartmentTime, toZonedWallClock } from '@resgrid/core/utils/dates';
import type { TimeOffActionOutcome, TimeOffRefusalCode } from '@resgrid/data';
import { TimeOffDecisionOutcome, type TimeOffEmployeeOffResultData, type TimeOffRequestResultData, TimeOffRequestState } from '@resgrid/models';

// Pure helpers for the time-off screens. Dates are department-local "yyyy-MM-dd" strings and compare as text; they are shown
// as written (never moved through UTC). Partial-day hours come from the UTC moments, shown in the department's zone.

type BadgeAction = 'error' | 'warning' | 'success' | 'info' | 'muted';

const STATE_NAMES: Record<number, string> = Object.fromEntries(Object.entries(TimeOffRequestState).map(([name, value]) => [value, name.toLowerCase()]));

/** The translation key of a request's state (`time_off.state.pending`…); an unknown state reads as pending. */
export const timeOffStateKey = (state: number): string => `time_off.state.${STATE_NAMES[state] ?? 'pending'}`;

/** The badge colour of a request's state. */
export const timeOffStateAction = (state: number): BadgeAction => {
  switch (state) {
    case TimeOffRequestState.Approved:
      return 'success';
    case TimeOffRequestState.Denied:
      return 'error';
    case TimeOffRequestState.Cancelled:
    case TimeOffRequestState.Withdrawn:
      return 'muted';
    case TimeOffRequestState.Draft:
      return 'info';
    default:
      return 'warning';
  }
};

/** `NotAMember` → `not_a_member`, `SentToChain` → `sent_to_chain`. */
const snake = (name: string): string =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();

const OUTCOME_NAMES: Record<number, string> = Object.fromEntries(Object.entries(TimeOffDecisionOutcome).map(([name, value]) => [value, snake(name)]));

/** The translation key of a history step (`time_off.history.auto_approved`…). */
export const timeOffHistoryKey = (outcome: number): string => `time_off.history.${OUTCOME_NAMES[outcome] ?? 'submitted'}`;

/** The translation key of a refusal (every `TimeOffRefusals` value, plus no answer, the feature off and anything else). */
export const timeOffRefusalKey = (code: TimeOffRefusalCode | null | undefined): string => {
  if (!code || code === 'None') return 'time_off.refusal.unknown';

  return `time_off.refusal.${snake(code)}`;
};

type Translate = (key: string, options?: Record<string, string | number>) => string;

/** A local date (yyyy-MM-dd) as a device-local Date holding the same calendar day (noon, so no zone moves it), or null. */
export const parseLocalDate = (value: string | null | undefined): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value?.trim() ?? '');

  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);

  return Number.isNaN(date.getTime()) ? null : date;
};

/** A local date as the member reads it ("Thu, Dec 24, 2026"); the text itself when it is not a date. */
export const formatLocalDate = (value: string | null | undefined, locale?: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }): string => {
  const date = parseLocalDate(value);

  if (!date) return value ?? '';

  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    return value ?? '';
  }
};

/** The refusal as a sentence: SlotsFull names the full dates, everything else has its own message. */
export const timeOffRefusalMessage = (t: Translate, outcome: Pick<TimeOffActionOutcome, 'refusal' | 'fullDates'>, locale?: string): string => {
  if (outcome.refusal === 'SlotsFull') {
    const dates = outcome.fullDates.map((date) => formatLocalDate(date, locale)).filter(Boolean);

    return dates.length > 0 ? t('time_off.refusal.slots_full', { dates: dates.join(', ') }) : t('time_off.refusal.slots_full_generic');
  }

  return t(timeOffRefusalKey(outcome.refusal));
};

/** The type to show: the name the server sent, or "Off" when the caller may not see it (D14: never a guessed type). */
export const timeOffTypeLabel = (t: Translate, typeName: string | null | undefined): string => {
  const name = typeName?.trim() ?? '';

  return name === '' ? t('time_off.off') : name;
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** The type's colour when it is a valid #rrggbb, else null (the default colour). */
export const timeOffTypeColor = (color: string | null | undefined): string | null => (color && HEX_COLOR.test(color.trim()) ? color.trim() : null);

/** Today's date in the department's zone (yyyy-MM-dd). */
export const departmentToday = (zoneId: string | null | undefined, now: Date = new Date()): string => {
  const wall = toZonedWallClock(now, zoneId);

  return `${String(wall.year).padStart(4, '0')}-${String(wall.month).padStart(2, '0')}-${String(wall.day).padStart(2, '0')}`;
};

/** A local date moved by whole days (calendar arithmetic, no zone). */
export const addLocalDays = (value: string, days: number): string => {
  const date = parseLocalDate(value);

  if (!date) return value;
  date.setDate(date.getDate() + days);

  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** Days from `from` to `to`, both counted (0 when `to` is before `from` or either is not a date). */
export const localDaySpan = (from: string, to: string): number => {
  const start = parseLocalDate(from);
  const end = parseLocalDate(to);

  if (!start || !end || end < start) return 0;

  return Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
};

/** My requests split by date: upcoming (not yet over, soonest first) and past (latest first). */
export const sectionMyTimeOff = <T extends Pick<TimeOffRequestResultData, 'FirstLocalDate' | 'LastLocalDate' | 'TimeOffRequestId'>>(rows: readonly T[], today: string) => {
  const upcoming = rows.filter((row) => row.LastLocalDate >= today).sort((a, b) => a.FirstLocalDate.localeCompare(b.FirstLocalDate) || a.TimeOffRequestId - b.TimeOffRequestId);
  const past = rows.filter((row) => row.LastLocalDate < today).sort((a, b) => b.LastLocalDate.localeCompare(a.LastLocalDate) || b.TimeOffRequestId - a.TimeOffRequestId);

  return { upcoming, past };
};

export interface TimeOffDay {
  date: string;
  entries: TimeOffEmployeeOffResultData[];
}

/** Who is off, one group per day in [from, to] that has anyone off (each member once per day, by name). */
export const groupEmployeesOffByDay = (rows: readonly TimeOffEmployeeOffResultData[], from: string, to: string): TimeOffDay[] => {
  const span = localDaySpan(from, to);
  const days: TimeOffDay[] = [];

  for (let index = 0; index < span; index++) {
    const date = addLocalDays(from, index);
    const entries = rows.filter((row) => row.FirstLocalDate <= date && row.LastLocalDate >= date).sort((a, b) => (a.MemberName ?? '').localeCompare(b.MemberName ?? '') || a.TimeOffRequestId - b.TimeOffRequestId);

    if (entries.length > 0) days.push({ date, entries });
  }

  return days;
};

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Minutes after midnight of an "HH:mm" end time; "00:00" is the end of the day (24:00), which the clock picker cannot show. */
const endMinutes = (value: string): number | null => {
  const match = TIME.exec(value);

  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);

  return minutes === 0 ? 24 * 60 : minutes;
};

const startMinutes = (value: string): number | null => {
  const match = TIME.exec(value);

  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

/** The end time as the server reads it: "00:00" picked as an end is "24:00" (the end of the day). */
export const toWireEndTime = (value: string): string => (value === '00:00' ? '24:00' : value);

/** A partial day's hours are a real window: both times set and the end after the start ("00:00" ends the day). */
export const isPartialWindowValid = (from: string, to: string): boolean => {
  const start = startMinutes(from);
  const end = endMinutes(to);

  return start !== null && end !== null && end > start;
};

const TIME_OPTIONS: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };

/** A request's dates: one day, a range of days, or one day with its hours (department time). */
export const formatTimeOffDates = (row: Pick<TimeOffRequestResultData, 'FirstLocalDate' | 'LastLocalDate' | 'IsPartial' | 'StartsOnUtc' | 'EndsOnUtc'>, zoneId: string | null | undefined, locale?: string): string => {
  const first = formatLocalDate(row.FirstLocalDate, locale);

  if (row.IsPartial) {
    const from = formatUtcInDepartmentTime(row.StartsOnUtc, zoneId, TIME_OPTIONS, locale);
    const to = formatUtcInDepartmentTime(row.EndsOnUtc, zoneId, TIME_OPTIONS, locale);

    return from && to ? `${first}, ${from} – ${to}` : first;
  }

  return row.LastLocalDate && row.LastLocalDate !== row.FirstLocalDate ? `${first} – ${formatLocalDate(row.LastLocalDate, locale)}` : first;
};

/** Hours as the member reads them (at most two decimals). */
export const formatTimeOffHours = (hours: number | null | undefined, locale?: string): string => {
  const value = Number.isFinite(hours) ? Number(hours) : 0;

  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
  } catch {
    return String(Math.round(value * 100) / 100);
  }
};

/** The toast after a successful submission: approved at once, or sent for approval. */
export const submittedMessageKey = (state: number | null): string => (state === TimeOffRequestState.Approved ? 'time_off.done.submitted_approved' : 'time_off.done.submitted_pending');
