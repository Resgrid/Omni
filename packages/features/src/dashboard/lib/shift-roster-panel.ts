import { parseApiUtcDate } from '@resgrid/core/utils/dates';
import { shownRosterSegments } from '@resgrid/features/shift-roster';
import type { RosterRangeDayData, RosterRangeShiftDayData, RosterSegmentResultData } from '@resgrid/models';

// BigBoard's shift roster panel (Shifts SM2 §5.4): from a GetRosterRange read (yesterday to tomorrow, department-local) the shift days
// running now and the next one to start, each with its roster. Pure, so the widget and the tests share it.

export interface ShiftRosterPanelData {
  /** Shift days running at `now` (start inclusive, end exclusive), earliest start first. */
  current: RosterRangeShiftDayData[];
  /** The shift days that start next after `now` (every one starting at that same moment). */
  next: RosterRangeShiftDayData[];
}

const startMs = (shiftDay: RosterRangeShiftDayData): number | undefined => parseApiUtcDate(shiftDay.StartsOnUtc)?.getTime();
const endMs = (shiftDay: RosterRangeShiftDayData): number | undefined => parseApiUtcDate(shiftDay.EndsOnUtc)?.getTime();

/** The running and next shift days of a range at `nowMs` (inactive days and unreadable instants left out). */
export const shiftRosterPanel = (days: readonly RosterRangeDayData[], nowMs: number): ShiftRosterPanelData => {
  const shiftDays: { shiftDay: RosterRangeShiftDayData; start: number; end: number }[] = [];

  for (const day of days) {
    for (const shiftDay of day.ShiftDays) {
      const start = startMs(shiftDay);
      const end = endMs(shiftDay);

      if (shiftDay.IsActive !== false && start !== undefined && end !== undefined) shiftDays.push({ shiftDay, start, end });
    }
  }

  shiftDays.sort((a, b) => a.start - b.start || (a.shiftDay.ShiftName ?? '').localeCompare(b.shiftDay.ShiftName ?? ''));
  const current: RosterRangeShiftDayData[] = [];
  const next: RosterRangeShiftDayData[] = [];
  // The first upcoming start: every shift day starting at that same moment is "next".
  let nextStart: number | null = null;

  for (const entry of shiftDays) {
    if (entry.start <= nowMs && nowMs < entry.end) {
      current.push(entry.shiftDay);
    } else if (entry.start > nowMs && (nextStart === null || entry.start === nextStart)) {
      nextStart = entry.start;
      next.push(entry.shiftDay);
    }
  }

  return { current, next };
};

/** A shift day's members, each once (the resolver can list a member for more than one window), in name order; hidden members stay off. */
export const shiftDayMembers = (segments: readonly RosterSegmentResultData[]): RosterSegmentResultData[] => {
  const seen = new Set<string>();

  return shownRosterSegments(segments)
    .sort((a, b) => (a.Name ?? '').localeCompare(b.Name ?? '') || a.StartsOnUtc.localeCompare(b.StartsOnUtc))
    .filter((segment) => {
      if (seen.has(segment.UserId)) return false;
      seen.add(segment.UserId);

      return true;
    });
};
