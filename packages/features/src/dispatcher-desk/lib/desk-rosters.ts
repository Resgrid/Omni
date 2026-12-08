import { parseApiUtcDate } from '@resgrid/core/utils/dates';
import { type DispatcherDeskMemberData, type DispatcherDutyData, type RosterRangeResultData, type RosterRangeShiftDayData, ShiftDispatcherSource, type ShiftDispatchersResultData } from '@resgrid/models';

// The desk's day rosters (Shifts SM2 §5.4 Dispatch "desk day rosters"): the shift days of a department-local date that carry a dispatcher
// roster, who is on each, and who a supervisor can still assign. Pure helpers for the screen and its tests.

/** A shift day of the range with its ids as the desk's numbers; null when an id is not a whole number (never asked for). */
export interface DeskRosterDay {
  shiftDay: RosterRangeShiftDayData;
  shiftId: number;
  shiftDayId: number;
}

const WHOLE = /^[1-9]\d{0,9}$/;

/** The active shift days of a one-date range in start order, with numeric ids (the desk's roster reads take numbers). */
export const deskRosterDays = (range: RosterRangeResultData | null | undefined): DeskRosterDay[] =>
  (range?.Days ?? [])
    .flatMap((day) => day.ShiftDays)
    .filter((shiftDay) => shiftDay.IsActive && WHOLE.test(shiftDay.ShiftId) && WHOLE.test(shiftDay.ShiftDayId))
    .sort((a, b) => a.StartsOnUtc.localeCompare(b.StartsOnUtc) || (a.ShiftName ?? '').localeCompare(b.ShiftName ?? ''))
    .map((shiftDay) => ({ shiftDay, shiftId: Number(shiftDay.ShiftId), shiftDayId: Number(shiftDay.ShiftDayId) }));

/** A dispatcher's name on a roster: the roster's own names, then the desk's, else empty (the screen shows a placeholder). */
export const deskRosterName = (userId: string, roster: Pick<ShiftDispatchersResultData, 'Names'> | null, members: readonly Pick<DispatcherDeskMemberData, 'UserId' | 'Name'>[]): string =>
  roster?.Names?.[userId]?.trim() || members.find((member) => member.UserId === userId)?.Name?.trim() || '';

/** Dispatchers on a roster: supervisors first, then by name. */
export const sortRosterDispatchers = (dispatchers: readonly DispatcherDutyData[], nameOf: (userId: string) => string): DispatcherDutyData[] =>
  [...dispatchers].sort((a, b) => Number(b.IsSupervisor) - Number(a.IsSupervisor) || nameOf(a.UserId).localeCompare(nameOf(b.UserId)));

/** Dispatchers counted toward the roster's requirement: confirmed and not on leave. */
export const countedDispatchers = (dispatchers: readonly DispatcherDutyData[]): number => dispatchers.filter((entry) => !entry.IsPending && entry.OnLeave !== true).length;

/** Who a supervisor can still put on the roster: the desk's dispatchers (the caller included) not on it yet, by name. */
export const assignableDispatchers = (members: readonly DispatcherDeskMemberData[], me: DispatcherDeskMemberData | null, roster: Pick<ShiftDispatchersResultData, 'Dispatchers'> | null): DispatcherDeskMemberData[] => {
  const onRoster = new Set((roster?.Dispatchers ?? []).map((entry) => entry.UserId));
  const everyone = new Map<string, DispatcherDeskMemberData>();

  for (const member of [...(me ? [me] : []), ...members]) if (!onRoster.has(member.UserId) && !everyone.has(member.UserId)) everyone.set(member.UserId, member);

  return [...everyone.values()].sort((a, b) => (a.Name ?? '').localeCompare(b.Name ?? ''));
};

/** Translation key of how a dispatcher came onto the roster. */
export const deskRosterSourceKey = (source: number): string => (source === ShiftDispatcherSource.Signup ? 'shift_roster.source.signup' : 'shift_roster.source.assigned');

/** The shift day has ended: its roster is shown, never changed. */
export const isShiftDayOver = (shiftDay: Pick<RosterRangeShiftDayData, 'EndsOnUtc'>, nowMs: number): boolean => {
  const end = parseApiUtcDate(shiftDay.EndsOnUtc)?.getTime();

  return end !== undefined && end <= nowMs;
};
