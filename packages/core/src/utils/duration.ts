/** The numbers the span texts take. A type, not an interface: i18next's options need its implicit index signature. */
export type SpanValues = {
  days?: number;
  hours?: number;
  minutes?: number;
};

/** The part of i18next's `t` these helpers use. */
export type SpanTranslate = (key: string, options?: SpanValues) => string;

const MINUTE_MS = 60_000;
const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;

/**
 * A length of time in words, in its two largest units: "12 min", "5 h 3 min", "15 d 23 h" (rounded down, never negative).
 * For ages and waits, which have no upper end: a call can wait two weeks, and "22968 min" says nothing. A running clock
 * that people watch by the second keeps its own `m:ss`.
 */
export function formatSpan(ms: number, t: SpanTranslate): string {
  const total = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / MINUTE_MS)) : 0;

  if (total >= MINUTES_PER_DAY) {
    return t('common.duration_days_hours', { days: Math.floor(total / MINUTES_PER_DAY), hours: Math.floor((total % MINUTES_PER_DAY) / MINUTES_PER_HOUR) });
  }

  return total >= MINUTES_PER_HOUR ? t('common.duration_hours_minutes', { hours: Math.floor(total / MINUTES_PER_HOUR), minutes: total % MINUTES_PER_HOUR }) : t('common.duration_minutes', { minutes: total });
}

/** `formatSpan` for a duration already in whole minutes. */
export const formatMinutesSpan = (minutes: number, t: SpanTranslate): string => formatSpan(minutes * MINUTE_MS, t);

/** The span once a duration passes a day, else null: a clock reads well up to then ("-383:37:07" does not). */
export const spanPastOneDay = (ms: number, t: SpanTranslate): string | null => (Math.abs(ms) >= MINUTES_PER_DAY * MINUTE_MS ? formatSpan(Math.abs(ms), t) : null);
