import '../../status/__tests__/test-setup';

import { useDepartmentConfigStore } from '@resgrid/features/department-config';
import { type GetConfigResultData, type RosterRangeDayData, type RosterRangeShiftDayData, ShiftDayMyStatus } from '@resgrid/models';

import { agendaByDate, firstDayOfWeek, rotateWeek, summarizeCarryOver, wallClockCarryDates, weekDates, weekdayOf, weekStartOf } from '../lib/calendar-week';
import { resolveShiftCalendarStart } from '../lib/shift-loaders';
import { departmentToday, departmentTodayDate, monthGrid, toDateParam } from '../lib/shift-time';
import { makeDay } from './fixtures';

const shiftDay = (ShiftDayId: string, StartsOnUtc: string, EndsOnUtc: string, extra: Partial<RosterRangeShiftDayData> = {}): RosterRangeShiftDayData => ({
  ShiftDayId,
  ShiftId: '3',
  ShiftName: `Shift ${ShiftDayId}`,
  ShiftCode: null,
  Color: null,
  AssignmentType: 0,
  RequireApproval: false,
  StartsOnUtc,
  EndsOnUtc,
  Hours: 12,
  IsActive: true,
  Filled: false,
  OpenSlots: 1,
  CanManage: false,
  Needs: [],
  Seats: [],
  RequiredShortfall: 0,
  Segments: [],
  ...extra,
});

const rangeDay = (Date: string, ShiftDays: RosterRangeShiftDayData[]): RosterRangeDayData => ({ Date, ShiftDays, StaticSegments: [] });

afterEach(() => useDepartmentConfigStore.setState({ config: null }));

describe('week start by locale (SF-32)', () => {
  it('starts US English on Sunday, European languages on Monday and Egyptian Arabic on Saturday', () => {
    expect(firstDayOfWeek('en')).toBe(0);
    expect(firstDayOfWeek('en-US')).toBe(0);
    expect(firstDayOfWeek('en-GB')).toBe(1);
    expect(firstDayOfWeek('de')).toBe(1);
    expect(firstDayOfWeek('pl-PL')).toBe(1);
    expect(firstDayOfWeek('uk')).toBe(1);
    expect(firstDayOfWeek('ar-EG')).toBe(6);
    expect(firstDayOfWeek(null)).toBe(0);
  });

  it('rotates the weekday labels and lays the month out from that day', () => {
    expect(rotateWeek(['S', 'M', 'T', 'W', 'T', 'F', 'S'], 1)).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
    // February 2026 starts on a Sunday: no blank on a Sunday week, six on a Monday week, one on a Saturday week.
    expect(monthGrid(new Date(2026, 1, 1)).leadingBlanks).toBe(0);
    expect(monthGrid(new Date(2026, 1, 1), 1).leadingBlanks).toBe(6);
    expect(monthGrid(new Date(2026, 1, 1), 6).leadingBlanks).toBe(1);
  });

  it('finds the week of a date as calendar dates, never shifted by a DST change', () => {
    // Sunday 8 March 2026 is the US spring-forward day; Sunday 25 October 2026 the EU fall-back day.
    expect(weekdayOf('2026-03-08')).toBe(0);
    expect(weekStartOf('2026-03-08', 1)).toBe('2026-03-02');
    expect(weekStartOf('2026-03-08', 0)).toBe('2026-03-08');
    expect(weekDates(weekStartOf('2026-10-25', 1))).toEqual(['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25']);
    expect(weekStartOf('not-a-date', 1)).toBe('not-a-date');
  });
});

describe('department today (SF-17)', () => {
  // 21:30 on 7 December in Chicago is already 8 December in UTC and in Auckland.
  const now = new Date('2026-12-08T03:30:00Z');

  it('is the department zone date, not the device date', () => {
    expect(departmentToday(now, 'America/Chicago')).toBe('2026-12-07');
    expect(departmentToday(now, 'Pacific/Auckland')).toBe('2026-12-08');
    expect(toDateParam(departmentTodayDate(now, 'America/Chicago'))).toBe('2026-12-07');
  });

  it('reads the zone from the department config by default and opens the calendar on that month and day', () => {
    // 23:30 on 30 November in Chicago: still November there, December in UTC.
    const lateNovember = new Date('2026-12-01T05:30:00Z');
    // SAFETY: the zone helpers read only TimeZoneId from the department config.
    useDepartmentConfigStore.setState({ config: { TimeZoneId: 'America/Chicago' } as GetConfigResultData });

    expect(departmentToday(lateNovember)).toBe('2026-11-30');
    expect(resolveShiftCalendarStart({}, null, lateNovember)).toEqual({ calendar: { range: { start: '2026-11-01', end: '2026-11-30' }, shiftId: null }, selectedDate: '2026-11-30' });
  });
});

describe('agenda across midnight and DST (SF-20)', () => {
  it('shows a Chicago night shift on the spring-forward morning too, continued', () => {
    // 19:00 CST Saturday 7 March → 07:00 CDT Sunday 8 March 2026 (11 hours across the clock change).
    const night = shiftDay('41', '2026-03-08T01:00:00Z', '2026-03-08T12:00:00Z');
    const agenda = agendaByDate([rangeDay('2026-03-07', [night])], 'America/Chicago', ['2026-03-07', '2026-03-08', '2026-03-09']);

    expect(agenda.get('2026-03-07')).toEqual([{ shiftDay: night, continued: false }]);
    expect(agenda.get('2026-03-08')).toEqual([{ shiftDay: night, continued: true }]);
    expect(agenda.get('2026-03-09')).toEqual([]);
  });

  it('spreads a Berlin 48 h tour over three days across the fall-back change, and keeps a midnight end on its own day', () => {
    // 07:00 CEST Saturday 24 October → 07:00 CET Monday 26 October 2026.
    const tour = shiftDay('50', '2026-10-24T05:00:00Z', '2026-10-26T06:00:00Z', { Hours: 49 });
    // 08:00 → 24:00 CET Monday 26 October: ends at the department's midnight.
    const day = shiftDay('51', '2026-10-26T07:00:00Z', '2026-10-26T23:00:00Z', { Hours: 16 });
    const dates = ['2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27'];
    const agenda = agendaByDate([rangeDay('2026-10-24', [tour]), rangeDay('2026-10-26', [day])], 'Europe/Berlin', dates);

    expect(agenda.get('2026-10-24')?.map((entry) => [entry.shiftDay.ShiftDayId, entry.continued])).toEqual([['50', false]]);
    expect(agenda.get('2026-10-25')?.map((entry) => [entry.shiftDay.ShiftDayId, entry.continued])).toEqual([['50', true]]);
    // Continued days first, then by start.
    expect(agenda.get('2026-10-26')?.map((entry) => [entry.shiftDay.ShiftDayId, entry.continued])).toEqual([
      ['50', true],
      ['51', false],
    ]);
    expect(agenda.get('2026-10-27')).toEqual([]);
  });

  it('keeps a shift day the zone cannot place on the date the range listed it under', () => {
    const odd = shiftDay('60', 'not-a-date', 'not-a-date');

    expect(agendaByDate([rangeDay('2026-12-07', [odd])], 'America/Chicago', ['2026-12-07']).get('2026-12-07')).toEqual([{ shiftDay: odd, continued: false }]);
  });
});

describe('month carry-over marks (SF-20)', () => {
  it('marks the days a wall-clock shift runs into after its start date', () => {
    expect(wallClockCarryDates('2030-05-10T19:00:00', '2030-05-11T07:00:00')).toEqual(['2030-05-11']);
    expect(wallClockCarryDates('2030-05-10T08:00:00', '2030-05-11T00:00:00')).toEqual([]);
    expect(wallClockCarryDates('2030-05-10T07:00:00', '2030-05-12T07:00:00')).toEqual(['2030-05-11', '2030-05-12']);
    expect(wallClockCarryDates('2030-05-10T07:00:00', '2030-05-10T19:00:00')).toEqual([]);
    expect(wallClockCarryDates(null, '2030-05-10T19:00:00')).toEqual([]);
  });

  it('notes when I am on the shift that carries over', () => {
    const night = makeDay('1', { Start: '2030-05-10T19:00:00', End: '2030-05-11T07:00:00', MyStatus: ShiftDayMyStatus.OnRoster });
    const other = makeDay('2', { Start: '2030-05-11T19:00:00', End: '2030-05-12T07:00:00' });
    const summary = summarizeCarryOver([night, other]);

    expect(summary.get('2030-05-11')).toEqual({ mine: true });
    expect(summary.get('2030-05-12')).toEqual({ mine: false });
    expect(summary.has('2030-05-10')).toBe(false);
  });
});
