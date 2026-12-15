import { parseApiUtcDate } from '@resgrid/core/utils/dates';
import type { RosterSegmentResultData } from '@resgrid/models';

import { shownRosterSegments, sortSegmentsByName } from './roster-format';

// The Unit crew view (Shifts SM2 §5.4): a unit's crew today from the resolved roster (static crews, and SM3 seats once the resolver gives
// them a unit). Pure, so the screen and the tests share it.

/** A unit's crew today, split at `nowMs`: on now (start inclusive, end exclusive) and starting later; windows that already ended drop. */
export interface UnitCrewSplit {
  onNow: RosterSegmentResultData[];
  later: RosterSegmentResultData[];
}

/** The segments of one unit (a segment without a unit is never a unit's crew; hidden members stay off it). */
export const unitCrewSegments = (segments: readonly RosterSegmentResultData[], unitId: string | null | undefined): RosterSegmentResultData[] =>
  unitId ? shownRosterSegments(segments).filter((segment) => !!segment.UnitId && String(segment.UnitId) === String(unitId)) : [];

/** The unit's segments on now (name order) and later today (start order); a window with an unreadable instant is left out. */
export const splitUnitCrew = (segments: readonly RosterSegmentResultData[], nowMs: number): UnitCrewSplit => {
  const onNow: RosterSegmentResultData[] = [];
  const later: { segment: RosterSegmentResultData; start: number }[] = [];

  for (const segment of segments) {
    const start = parseApiUtcDate(segment.StartsOnUtc)?.getTime();
    const end = parseApiUtcDate(segment.EndsOnUtc)?.getTime();

    if (start === undefined || end === undefined || end <= nowMs) continue;

    if (start <= nowMs) onNow.push(segment);
    else later.push({ segment, start });
  }

  return {
    onNow: sortSegmentsByName(onNow),
    later: later.sort((a, b) => a.start - b.start || (a.segment.Name ?? '').localeCompare(b.segment.Name ?? '')).map((entry) => entry.segment),
  };
};
