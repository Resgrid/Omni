import { toZonedWallClock } from '@resgrid/core/utils/dates';
import type { RotationFailureCode } from '@resgrid/data';
import {
  type PositionFillData,
  type PositionSeatData,
  type ReliefDayData,
  type RotationCrewData,
  type SeatSuggestionData,
  SeatSuggestionKind,
  type ShiftDayPositionsData,
  type ShiftRotationDetailData,
} from '@resgrid/models';

// Pure helpers for the rotation screens. Dates are department-local "yyyy-MM-dd" strings and compare as text; they are shown as written
// (never moved through UTC).

type BadgeAction = 'error' | 'warning' | 'success' | 'info' | 'muted';

/** How far ahead "My relief days" looks (Core answers at most 400 days). */
export const RELIEF_DAYS_AHEAD = 180;

/** Where a crew stands now: on duty, working later today, or off today. */
export type CrewDuty = 'on_duty' | 'works_today' | 'off';

export const crewDuty = (crew: Pick<RotationCrewData, 'OnDutyNow' | 'WorksToday'>): CrewDuty => (crew.OnDutyNow ? 'on_duty' : crew.WorksToday ? 'works_today' : 'off');

/** `rotations.duty.on_duty`… */
export const crewDutyKey = (duty: CrewDuty): string => `rotations.duty.${duty}`;

export const crewDutyAction = (duty: CrewDuty): BadgeAction => (duty === 'on_duty' ? 'success' : duty === 'works_today' ? 'info' : 'muted');

/** The crew's next work day to show: none while it works today (that day is today), or when the cycle has none ahead. */
export const crewNextWorkDay = (crew: Pick<RotationCrewData, 'WorksToday' | 'OnDutyNow' | 'NextWorkDay'>): string | null => (crew.WorksToday || crew.OnDutyNow ? null : (crew.NextWorkDay ?? null));

/** The shift and pattern a crew works, as one line ("Station 1 · 24/48"). */
export const crewSubtitle = (crew: Pick<RotationCrewData, 'ShiftName' | 'PatternName'>): string => [crew.ShiftName, crew.PatternName].filter((part): part is string => !!part?.trim()).join(' · ');

/** Today's date in the department's zone (yyyy-MM-dd). */
export const rotationToday = (zoneId: string | null | undefined, now: Date = new Date()): string => {
  const wall = toZonedWallClock(now, zoneId);

  return `${String(wall.year).padStart(4, '0')}-${String(wall.month).padStart(2, '0')}-${String(wall.day).padStart(2, '0')}`;
};

/** A local date (yyyy-MM-dd) as a device-local Date holding the same calendar day (noon, so no zone moves it), or null. */
const parseRotationDate = (value: string | null | undefined): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value?.trim() ?? '');

  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);

  return Number.isNaN(date.getTime()) ? null : date;
};

/** A local date moved by whole days (calendar arithmetic, no zone). */
export const addRotationDays = (value: string, days: number): string => {
  const date = parseRotationDate(value);

  if (!date) return value;
  date.setDate(date.getDate() + days);

  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** A local date as the member reads it ("Mon, Dec 7, 2026"); empty when it is not a date. */
export const formatRotationDate = (value: string | null | undefined, locale?: string): string => {
  const date = parseRotationDate(value);

  if (!date) return '';

  try {
    return new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(date);
  } catch {
    return value ?? '';
  }
};

/** A minute of the shift day (0–1439) as a wall-clock time ("7:00 AM"); empty when out of range. */
export const formatMinuteOfDay = (minute: number | null | undefined, locale?: string): string => {
  if (minute === null || minute === undefined || !Number.isInteger(minute) || minute < 0 || minute > 1439) return '';
  const date = new Date(2000, 0, 1, Math.floor(minute / 60), minute % 60);

  try {
    return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(date);
  } catch {
    return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  }
};

/** The hours a seat counts, when it has a window ({ from, to }); null for the whole day. */
export const positionHours = (position: Pick<PositionFillData['Position'], 'ActiveFromMinute' | 'ActiveToMinute'>, locale?: string): { from: string; to: string } | null => {
  const from = formatMinuteOfDay(position.ActiveFromMinute, locale);
  const to = formatMinuteOfDay(position.ActiveToMinute, locale);

  return from && to ? { from, to } : null;
};

/** The day's positions in the department's order. */
export const orderPositions = (positions: readonly PositionFillData[]): PositionFillData[] =>
  [...positions].sort((a, b) => (a.Position?.SortOrder ?? 0) - (b.Position?.SortOrder ?? 0) || (a.Position?.ShiftPositionId ?? 0) - (b.Position?.ShiftPositionId ?? 0));

/** How a member sits: acting up (the acting badge), covering the seat in another role ("as Lieutenant") without acting, or in the seat's own role. */
export type SeatKind = 'acting' | 'covering' | 'holder';

const sameText = (a: string, b: string): boolean => a.trim().localeCompare(b.trim(), undefined, { sensitivity: 'accent' }) === 0;

export const seatKind = (seat: Pick<PositionSeatData, 'Acting' | 'ViaRoleName'>, fill: Pick<PositionFillData, 'RoleName'>): SeatKind => {
  if (seat.Acting) return 'acting';

  // A seat with no required role takes anyone: the member's own role is not "covering".
  const via = seat.ViaRoleName?.trim() ?? '';
  const role = fill.RoleName?.trim() ?? '';

  return via !== '' && role !== '' && !sameText(via, role) ? 'covering' : 'holder';
};

const sameUser = (a: string | null | undefined, b: string | null | undefined): boolean => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** The signed-in member's relief days from today on, soonest first (cancelled ones stay, marked). */
export const myReliefDays = (days: readonly ReliefDayData[] | null | undefined, userId: string | null | undefined, today: string): ReliefDayData[] =>
  (days ?? []).filter((day) => sameUser(day.UserId, userId) && day.Day >= today).sort((a, b) => a.Day.localeCompare(b.Day) || a.ShiftReliefDayId - b.ShiftReliefDayId);

/** The crew a shift works (`GetCrews`): a shift on a rotation is bound to one pattern crew. Null when it is not on one (or crews are unread). */
export const crewForShift = (crews: readonly RotationCrewData[] | null | undefined, shiftId: number | string | null | undefined): RotationCrewData | null => {
  const id = Number(shiftId);

  if (!Number.isSafeInteger(id) || id <= 0) return null;

  return crews?.find((crew) => crew.ShiftId === id) ?? null;
};

/** A seat that counts now and still has empty places: the seats move-up and backfill suggestions are for. */
export const isShortSeat = (fill: Pick<PositionFillData, 'Active' | 'Shortfall'>): boolean => fill.Active && fill.Shortfall > 0;

export interface SeatSuggestionGroups {
  moveUps: SeatSuggestionData[];
  backfills: SeatSuggestionData[];
}

/** A seat's suggestions from the suggestions read, by position, in the server's order (stand-by backfills first): move-ups, then backfills. */
export const seatSuggestions = (suggested: ShiftDayPositionsData | null | undefined, shiftPositionId: number): SeatSuggestionGroups => {
  const list = suggested?.Positions?.find((fill) => fill.Position?.ShiftPositionId === shiftPositionId)?.Suggestions ?? [];

  return { moveUps: list.filter((item) => item.Kind === SeatSuggestionKind.MoveUp), backfills: list.filter((item) => item.Kind === SeatSuggestionKind.Backfill) };
};

/** The shifts the given relief days are on (each read once for its relief rules' time-off type). */
export const reliefShiftIds = (days: readonly ReliefDayData[]): number[] => {
  const ids = new Set<number>();

  for (const day of days) {
    if (Number.isSafeInteger(day.ShiftId) && day.ShiftId > 0) ids.add(day.ShiftId);
  }

  return [...ids];
};

/** Relief rule id → the time-off type its days are granted as, from the shifts' rotations read so far (rules without a type are left out). */
export const reliefTimeOffTypeNames = (rotations: Readonly<Record<string, ShiftRotationDetailData>>): Map<number, string> => {
  const names = new Map<number, string>();

  for (const rotation of Object.values(rotations)) {
    for (const rule of rotation?.ReliefRules ?? []) {
      const name = rule.TimeOffTypeName?.trim();

      if (name) names.set(rule.ReliefRuleId, name);
    }
  }

  return names;
};

/** What a seat override refusal says: Core's seat codes and why no answer came; anything else is the generic message. */
const SEAT_ERROR_KEYS: Partial<Record<RotationFailureCode, string>> = {
  not_allowed: 'rotations.errors.not_allowed',
  not_found: 'rotations.errors.not_found',
  not_blocked: 'rotations.errors.not_blocked',
  network: 'rotations.errors.network',
  unavailable: 'rotations.errors.unavailable',
  disabled: 'rotations.errors.unavailable',
};

/** `rotations.errors.*` for a failed seat override or removal. */
export const rotationErrorKey = (code: RotationFailureCode | null | undefined): string => (code ? (SEAT_ERROR_KEYS[code] ?? 'rotations.errors.unknown') : 'rotations.errors.unknown');
