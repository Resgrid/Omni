import { addLocalDays, parseApiUtcDate, zonedDateKey } from '@resgrid/core/utils/dates';
import { segmentsRunningAt, type ShiftRosterWindow } from '@resgrid/data';
import { type RosterSegmentResultData, RosterSegmentSource } from '@resgrid/models';

import { sortSegmentsByName } from './roster-format';

// Dispatch's "On duty" (Shifts SM2 §5.4 Dispatch): who is on now from the resolved roster, every source (standing roster, sign-ups, trades,
// static crews, holdovers…), grouped by the shift or crew they are on, and who still starts later today. Department-local dates (SF-17).

/**
 * The GetRoster window the screen reads: yesterday and today in the department's zone. Core picks segments by overlap (a night shift that
 * started yesterday evening is in today's window too), so yesterday only adds the day's earlier windows, which `groupOnDutyNow` and
 * `startingLaterToday` leave out.
 */
export const onDutyWindow = (today: string): ShiftRosterWindow => ({ start: addLocalDays(today, -1), end: today });

/** One shift's (or one static crew's) members on now. `label` null = name it by its kind. */
export interface OnDutyGroup {
  key: string;
  kind: 'shift' | 'crew' | 'other';
  label: string | null;
  segments: RosterSegmentResultData[];
}

/** Hidden members stay off the lists (as on the personnel list). */
const shown = (segments: readonly RosterSegmentResultData[]): RosterSegmentResultData[] => segments.filter((segment) => !segment.IsHiddenMember);

const groupOf = (segment: RosterSegmentResultData): Pick<OnDutyGroup, 'key' | 'kind' | 'label'> => {
  if (segment.ShiftId) return { key: `shift:${segment.ShiftId}`, kind: 'shift', label: segment.ShiftName?.trim() || null };

  if (segment.WorkshiftId || segment.Source === RosterSegmentSource.StaticCrew) return { key: `crew:${segment.WorkshiftId ?? ''}`, kind: 'crew', label: segment.ShiftName?.trim() || null };

  return { key: 'other', kind: 'other', label: null };
};

/** Shifts first, then static crews, then anything else. */
const KIND_ORDER: Record<OnDutyGroup['kind'], number> = { shift: 0, crew: 1, other: 2 };

/** The members on now (start inclusive, end exclusive), each shift or crew together (shifts, then crews, each by name), members by name. */
export const groupOnDutyNow = (segments: readonly RosterSegmentResultData[], nowMs: number): OnDutyGroup[] => {
  const groups = new Map<string, OnDutyGroup>();

  for (const segment of segmentsRunningAt(shown(segments), nowMs)) {
    const group = groupOf(segment);
    const entry = groups.get(group.key) ?? { ...group, segments: [] };

    entry.segments.push(segment);
    groups.set(group.key, entry);
  }

  return [...groups.values()]
    .map((group) => ({ ...group, segments: sortSegmentsByName(group.segments) }))
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (a.label ?? '').localeCompare(b.label ?? '') || a.key.localeCompare(b.key));
};

/** Who starts later today (department-local date), not yet on: by start time, then name. */
export const startingLaterToday = (segments: readonly RosterSegmentResultData[], nowMs: number, today: string, zoneId: string | null | undefined): RosterSegmentResultData[] =>
  shown(segments)
    .filter((segment) => {
      const start = parseApiUtcDate(segment.StartsOnUtc)?.getTime();

      return start !== undefined && start > nowMs && zonedDateKey(segment.StartsOnUtc, zoneId) === today;
    })
    .sort((a, b) => (parseApiUtcDate(a.StartsOnUtc)?.getTime() ?? 0) - (parseApiUtcDate(b.StartsOnUtc)?.getTime() ?? 0) || (a.Name ?? '').localeCompare(b.Name ?? ''));
