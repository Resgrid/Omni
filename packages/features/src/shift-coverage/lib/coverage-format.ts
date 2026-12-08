import { type CoverageAlertResultData, CoverageNeedKind, type CoverageNeedResultData } from '@resgrid/models';

// Pure helpers for the coverage look-ahead (Shifts SM4). Days are department-local "yyyy-MM-dd" strings and compare as text; moments are
// UTC, shown in the department's zone.

/** The look-ahead lengths offered, in days (Core takes 1–31). */
export const COVERAGE_DAY_CHOICES = [7, 14, 31] as const;

type Translate = (key: string, options?: Record<string, string | number>) => string;

type CoverageNeedNames = Pick<CoverageNeedResultData, 'Kind' | 'GroupName' | 'RoleName' | 'PositionName'>;

/** What a need counts: a role in a group, a seat, or the minimum on the day. */
export const coverageNeedLabel = (t: Translate, need: CoverageNeedNames): string => {
  switch (need.Kind) {
    case CoverageNeedKind.Position:
      return t('coverage.need.position', { position: need.PositionName || t('coverage.need.unnamed') });
    case CoverageNeedKind.MinimumComplement:
      return t('coverage.need.minimum');
    default: {
      const role = need.RoleName || t('coverage.need.unnamed');

      return need.GroupName ? t('coverage.need.group_role', { role, group: need.GroupName }) : role;
    }
  }
};

export interface CoverageDay {
  /** Department-local "yyyy-MM-dd". */
  day: string;
  needs: CoverageNeedResultData[];
  /** People short across the day's needs. */
  shortfall: number;
}

/** The needs by day (soonest first), each day's needs by shift start, shift and largest shortfall. */
export const groupNeedsByDay = (needs: readonly CoverageNeedResultData[]): CoverageDay[] => {
  const days = new Map<string, CoverageNeedResultData[]>();

  for (const need of needs) {
    const list = days.get(need.Day);

    if (list) list.push(need);
    else days.set(need.Day, [need]);
  }

  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, list]) => ({
      day,
      needs: [...list].sort((a, b) => a.StartsOn.localeCompare(b.StartsOn) || (a.ShiftName ?? '').localeCompare(b.ShiftName ?? '') || b.Shortfall - a.Shortfall),
      shortfall: list.reduce((sum, need) => sum + Math.max(0, need.Shortfall), 0),
    }));
};

/** The open alerts soonest day first, then the largest shortfall. */
export const sortAlerts = (alerts: readonly CoverageAlertResultData[]): CoverageAlertResultData[] =>
  [...alerts].sort((a, b) => a.Day.localeCompare(b.Day) || a.StartsOn.localeCompare(b.StartsOn) || b.Shortfall - a.Shortfall);
