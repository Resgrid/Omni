import { formatMinutesSpan, formatSpan, spanPastOneDay, type SpanTranslate } from '../duration';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const t: SpanTranslate = (key, options = {}) => `${key}:${Object.values(options).join(',')}`;

describe('formatSpan', () => {
  it.each([
    [0, 'common.duration_minutes:0'],
    [59 * MINUTE + 59_999, 'common.duration_minutes:59'],
    [HOUR, 'common.duration_hours_minutes:1,0'],
    [5 * HOUR + 3 * MINUTE, 'common.duration_hours_minutes:5,3'],
    [DAY, 'common.duration_days_hours:1,0'],
    // The dispatcher desk read "Waiting 22968 min".
    [22_968 * MINUTE, 'common.duration_days_hours:15,22'],
    [-5 * MINUTE, 'common.duration_minutes:0'],
    [Number.NaN, 'common.duration_minutes:0'],
  ])('%d ms → %s', (ms, text) => {
    expect(formatSpan(ms, t)).toBe(text);
  });

  it('takes whole minutes too', () => {
    expect(formatMinutesSpan(90, t)).toBe('common.duration_hours_minutes:1,30');
  });
});

describe('spanPastOneDay', () => {
  it('leaves a clock alone up to a day and names the days past it, early or late', () => {
    expect(spanPastOneDay(DAY - 1, t)).toBeNull();
    expect(spanPastOneDay(-(DAY - 1), t)).toBeNull();
    expect(spanPastOneDay(DAY, t)).toBe('common.duration_days_hours:1,0');
    expect(spanPastOneDay(-(15 * DAY + 23 * HOUR), t)).toBe('common.duration_days_hours:15,23');
  });
});
