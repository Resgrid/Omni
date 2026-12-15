import { formatUtcInDepartmentTime, parseUtcMs, sortByUtcTime, toZonedWallClock } from '@resgrid/core/utils/dates';
import {
  AccrualBankKind,
  AccrualEntryKind,
  type PayFinding,
  PayLineKind,
  PayRuleKind,
  PayRuleSeverity,
  TIME_ENTRY_MANUAL_SOURCES,
  TimecardApproveBlockedReason,
  TimecardEventKind,
  TimecardState,
  TimeEntrySource,
  TimePunchGeofenceMode,
  type WorkforcePayModuleAccess,
  type WorkforcePunchStatus,
  type WorkforceTimecard,
  type WorkforceTimeEntry,
  type WorkforceTimePunch,
} from '@resgrid/models';

// Pure helpers for the time and pay screens. Pay periods, work dates and line times arrive as department-local wall clock values
// ("yyyy-MM-ddTHH:mm:ss", no zone) and are shown as written, never moved through UTC; punches and history are UTC instants shown in the
// department's zone. Every figure is Resgrid's calculation for the department to confirm.

type BadgeAction = 'error' | 'warning' | 'success' | 'info' | 'muted';

type Translate = (key: string, options?: Record<string, string | number>) => string;

/** The time and pay screen's tabs (`?tab=`). */
export type TimecardTab = 'mine' | 'clock' | 'balances' | 'approvals';

/** `NotAMember` → `not_a_member`, `CallResponse` → `call_response`. */
const snake = (name: string): string =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();

const namesOf = (values: Record<string, number>): Record<number, string> => Object.fromEntries(Object.entries(values).map(([name, value]) => [value, snake(name)]));

const STATE_NAMES = namesOf(TimecardState);
const SOURCE_NAMES = namesOf(TimeEntrySource);
const EVENT_NAMES = namesOf(TimecardEventKind);
const SEVERITY_NAMES = namesOf(PayRuleSeverity);
const RULE_NAMES = namesOf(PayRuleKind);
const BANK_NAMES = namesOf(AccrualBankKind);
const LINE_NAMES = namesOf(PayLineKind);
const LEDGER_NAMES = namesOf(AccrualEntryKind);

/** The calculation notes and checks this app names (Core `PayFinding.Code`); another code reads as a general note. */
const NOTE_CODES = new Set(['sleep_excluded', 'comp_cap', 'unknown_pay_code', 'missing_punch', 'no_rule_set', 'trade_excluded', 'outside_geofence', 'nominal_fee_ceiling', 'status_guard', 'balance_short']);

/** Which tabs the member sees: their card and balances with a seat, the clock when it is on, approvals with Approve timecards. */
export const timecardTabs = (access: WorkforcePayModuleAccess | null | undefined): TimecardTab[] => {
  const seated = access?.HoldsSeat === true;
  const approver = access?.CanApproveTimecards === true;
  const tabs: TimecardTab[] = [];

  // A member without a seat still opens My timecard (it says why there is none, or shows the cards from before a lapse), unless the
  // only thing they do here is approve.
  if (seated || !approver) tabs.push('mine');

  if (seated && access?.TimeClockEnabled === true) tabs.push('clock');

  if (seated && access?.AccrualsEnabled === true) tabs.push('balances');

  if (approver) tabs.push('approvals');

  return tabs;
};

/** `timecards.state.open`…; an unknown state reads as open. */
export const timecardStateKey = (state: number | null | undefined): string => `timecards.state.${STATE_NAMES[state ?? TimecardState.Open] ?? 'open'}`;

export const timecardStateAction = (state: number | null | undefined): BadgeAction => {
  switch (state) {
    case TimecardState.Submitted:
      return 'warning';
    case TimecardState.Approved:
      return 'success';
    case TimecardState.Locked:
    case TimecardState.Exported:
      return 'muted';
    default:
      return 'info';
  }
};

/** `timecards.source.callback`…; a source this app does not know reads as "other". */
export const timeEntrySourceKey = (source: number): string => `timecards.source.${SOURCE_NAMES[source] ?? 'other'}`;

/** `timecards.event.submitted`…; an unknown kind reads as "changed". */
export const timecardEventKey = (kind: number): string => `timecards.event.${EVENT_NAMES[kind] ?? 'entry_changed'}`;

export const findingSeverityKey = (severity: number): string => `timecards.severity.${SEVERITY_NAMES[severity] ?? 'info'}`;

export const findingSeverityAction = (finding: Pick<PayFinding, 'Severity' | 'Overridden'>): BadgeAction => {
  if (finding.Overridden) return 'muted';

  switch (finding.Severity) {
    case PayRuleSeverity.Block:
    case PayRuleSeverity.RequireReason:
      return 'error';
    case PayRuleSeverity.Warn:
      return 'warning';
    default:
      return 'info';
  }
};

/** Stops approval until a supervisor overrides it (Core `PayFinding.Blocks`). */
export const findingBlocks = (finding: Pick<PayFinding, 'Severity' | 'Overridden'>): boolean => !finding.Overridden && (finding.Severity === PayRuleSeverity.Block || finding.Severity === PayRuleSeverity.RequireReason);

/** What a finding says: the department's own label, else the rule's or the note's name. */
export const findingTitle = (t: Translate, finding: Pick<PayFinding, 'Label' | 'RuleKind' | 'Code'>): string => {
  const label = finding.Label?.trim() ?? '';

  if (label !== '') return label;

  if (finding.RuleKind === 0 || !RULE_NAMES[finding.RuleKind]) return t(`timecards.note.${finding.Code && NOTE_CODES.has(finding.Code) ? finding.Code : 'other'}`);

  return t(`timecards.rule.${RULE_NAMES[finding.RuleKind]}`);
};

/** `timecards.line_kind.overtime`…; an unknown split reads as worked time. */
export const payLineKindKey = (kind: number): string => `timecards.line_kind.${LINE_NAMES[kind] ?? 'worked'}`;

export const accrualBankKindKey = (kind: number): string => `timecards.bank_kind.${BANK_NAMES[kind] ?? 'custom'}`;

export const accrualEntryKindKey = (kind: number): string => `timecards.ledger_kind.${LEDGER_NAMES[kind] ?? 'adjustment'}`;

/** The refusals this app explains (Core `WorkforcePayException` codes); any other code reads as `unknown`. */
const ERROR_CODES = new Set([
  'network',
  'PayUnavailable',
  'PayNotConfigured',
  'WorkforceProRequired',
  'SeatRequired',
  'PermissionRequired',
  'MembershipRequired',
  'ProtectedDataRequired',
  'Conflict',
  'TimecardChanged',
  'TimecardNotOpen',
  'TimecardNotSubmitted',
  'TimecardNotFound',
  'EntryNotFound',
  'FindingNotFound',
  'FindingsBlockApproval',
  'InsufficientBalance',
  'CompTimeUnavailable',
  'PayCodeNotFound',
  'InvalidInput',
  'InvalidTimes',
  'HoursRequired',
  'UnitsRequired',
  'TextTooLong',
  'TimeClockUnavailable',
  'AccrualsUnavailable',
  'BankNotFound',
  'AlreadyClockedIn',
  'NotClockedIn',
  'PunchNotFound',
  'PunchAlreadyCorrected',
  'PunchInFuture',
  'InvalidRange',
  'RosterUnavailable',
  'TimeOffUnavailable',
  'ApproverHasLines',
  'StepUpRequired',
  'LocationRequired',
  'OutsideGeofence',
]);

/** `timecards.errors.<Code>` for a refusal code from `timePayErrorCode`. */
export const timecardErrorKey = (code: string | null | undefined): string => `timecards.errors.${code && ERROR_CODES.has(code) ? code : 'unknown'}`;

/** Why the server holds Approve back on a card (`ApproveBlockedReason`), as a translation key; null when it gives no reason. */
export const approveBlockedKey = (reason: string | null | undefined): string | null => {
  const value = reason?.trim() ?? '';

  if (value === '') return null;

  return value === TimecardApproveBlockedReason.ApproverHasLines ? 'timecards.errors.ApproverHasLines' : 'timecards.approve_blocked_other';
};

/** The punch-location check as the clock reports it: Off, Warn or Require (an unknown mode above Off reads as Warn: the location is sent). */
export const punchGeofenceMode = (status: Pick<WorkforcePunchStatus, 'GeofenceMode'> | null | undefined): number => {
  const mode = status?.GeofenceMode ?? TimePunchGeofenceMode.Off;

  if (!Number.isFinite(mode) || mode <= TimePunchGeofenceMode.Off) return TimePunchGeofenceMode.Off;

  return mode === TimePunchGeofenceMode.Require ? TimePunchGeofenceMode.Require : TimePunchGeofenceMode.Warn;
};

/** Hours as the member reads them (at most two decimals). */
export const formatHours = (hours: number | null | undefined, locale?: string): string => {
  const value = Number.isFinite(hours) ? Number(hours) : 0;

  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
  } catch {
    return String(Math.round(value * 100) / 100);
  }
};

/** A money figure in its currency (USD when none or invalid). */
export const formatMoney = (amount: number | null | undefined, currency: string | null | undefined, locale?: string): string => {
  const value = Number.isFinite(amount) ? Number(amount) : 0;
  const code = currency && /^[A-Z]{3}$/.test(currency.trim().toUpperCase()) ? currency.trim().toUpperCase() : 'USD';

  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code }).format(value);
  } catch {
    return `${code} ${value.toFixed(2)}`;
  }
};

/** Hours typed by the member ("1.5" or "1,5"), or null when it is not a number. */
export const parseHoursText = (text: string): number | null => {
  const normalized = text.trim().replace(',', '.');

  if (!/^\d{1,3}(\.\d{1,2})?$/.test(normalized)) return null;

  return Number(normalized);
};

const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

const LOCAL_TIME = /T(\d{2}):(\d{2})/;

/** The date part of a wall clock value ("2026-12-01T00:00:00" → "2026-12-01"), or null. */
export const localDateOf = (value: string | null | undefined): string | null => {
  const match = LOCAL_DATE.exec(value?.trim() ?? '');

  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
};

/** The clock part of a wall clock value ("2026-12-01T07:30:00" → "07:30"), or null. */
export const localTimeOf = (value: string | null | undefined): string | null => {
  const match = LOCAL_TIME.exec(value?.trim() ?? '');

  return match ? `${match[1]}:${match[2]}` : null;
};

/** A wall clock value as a device-local Date holding the same reading (so no zone moves it), or null. */
const wallClockDate = (value: string | null | undefined): Date | null => {
  const date = localDateOf(value);

  if (!date) return null;
  const [year, month, day] = date.split('-').map(Number);
  const time = localTimeOf(value);
  const [hour, minute] = time ? time.split(':').map(Number) : [12, 0];
  const parsed = new Date(year ?? 0, (month ?? 1) - 1, day ?? 1, hour ?? 12, minute ?? 0);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/** A local date as the member reads it ("Tue, Dec 1"); the text itself when it is not a date. */
export const formatLocalDate = (value: string | null | undefined, locale?: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }): string => {
  const date = wallClockDate(localDateOf(value));

  if (!date) return value ?? '';

  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    return localDateOf(value) ?? '';
  }
};

/** A wall clock time as the member reads it ("7:30 AM"), or empty when the value has none. */
export const formatLocalTime = (value: string | null | undefined, locale?: string): string => {
  if (!localTimeOf(value)) return '';
  const date = wallClockDate(value);

  if (!date) return '';

  try {
    return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(date);
  } catch {
    return localTimeOf(value) ?? '';
  }
};

/** A pay period ("Dec 1 – Dec 14, 2026"). */
export const formatPeriod = (start: string | null | undefined, end: string | null | undefined, locale?: string): string => {
  const from = formatLocalDate(start, locale, { month: 'short', day: 'numeric' });
  const to = formatLocalDate(end, locale, { month: 'short', day: 'numeric', year: 'numeric' });

  return from && to ? `${from} – ${to}` : from || to;
};

/** Today's date in the department's zone (yyyy-MM-dd). */
export const departmentToday = (zoneId: string | null | undefined, now: Date = new Date()): string => {
  const wall = toZonedWallClock(now, zoneId);

  return `${String(wall.year).padStart(4, '0')}-${String(wall.month).padStart(2, '0')}-${String(wall.day).padStart(2, '0')}`;
};

/** A local date moved by whole days (calendar arithmetic, no zone); the value itself when it is not a date. */
export const addLocalDays = (value: string, days: number): string => {
  const date = wallClockDate(localDateOf(value));

  if (!date) return value;
  date.setDate(date.getDate() + days);

  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** The dates My timecard moves to (department local yyyy-MM-dd). */
export interface AdjacentPeriodDates {
  /** A day before the card's period. */
  previous: string | null;
  /** A day after the card's period. */
  next: string | null;
}

/** The dates My timecard moves to: a day before the card's period and a day after it. */
export const adjacentPeriodDates = (card: Pick<WorkforceTimecard, 'PeriodStart' | 'PeriodEnd'>): AdjacentPeriodDates => {
  const start = localDateOf(card.PeriodStart);
  const end = localDateOf(card.PeriodEnd);

  return { previous: start ? addLocalDays(start, -1) : null, next: end ? addLocalDays(end, 1) : null };
};

/** Whether a local date falls in the card's period (inclusive). */
export const isInPeriod = (date: string, card: Pick<WorkforceTimecard, 'PeriodStart' | 'PeriodEnd'>): boolean => {
  const start = localDateOf(card.PeriodStart);
  const end = localDateOf(card.PeriodEnd);

  return start !== null && end !== null && date >= start && date <= end;
};

/** A wall clock value for the wire ("2026-12-01" + "07:30" → "2026-12-01T07:30:00"). */
export const toLocalDateTime = (date: string, time: string): string => `${date}T${time}:00`;

const minutesOf = (time: string): number | null => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);

  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

/** A line's start and end as department wall clock values, and the hours between them. */
export interface LineWindow {
  startsOnLocal: string;
  endsOnLocal: string;
  hours: number;
}

/** A line's start and end on its work date: an end at or before the start ends the next morning (a night shift). Null when a time is missing. */
export const lineWindow = (workDate: string, start: string, end: string): LineWindow | null => {
  const from = minutesOf(start);
  const to = minutesOf(end);

  if (from === null || to === null) return null;
  const overnight = to <= from;
  const minutes = (overnight ? to + 24 * 60 : to) - from;

  return { startsOnLocal: toLocalDateTime(workDate, start), endsOnLocal: toLocalDateTime(overnight ? addLocalDays(workDate, 1) : workDate, end), hours: Math.round((minutes / 60) * 100) / 100 };
};

/** A line the member or supervisor may change: a manual source, not built by the server and not a payout. */
export const isManualEntry = (entry: Pick<WorkforceTimeEntry, 'IsSystem' | 'Source'>): boolean => !entry.IsSystem && entry.Source !== TimeEntrySource.Payout && TIME_ENTRY_MANUAL_SOURCES.includes(entry.Source);

/** The sources whose built lines `timecards.entry.system_hint` names (the roster, the time clock and approved time off). */
const ROSTER_CLOCK_LEAVE: readonly number[] = [TimeEntrySource.Roster, TimeEntrySource.TimeClock, TimeEntrySource.TimeOff];

/**
 * What the line sheet says about a line the server built (only its sleep mark and note change): the roster, clock and time off hint,
 * or the general one for every other built line (callbacks, holdovers, training, call responses, trades, payouts, unknown sources).
 */
export const builtEntryHintKey = (source: number): string => (ROSTER_CLOCK_LEAVE.includes(source) ? 'timecards.entry.system_hint' : 'timecards.entry.built_hint');

/** The most overtime the member can take as comp time on this card. */
export const compElectionMax = (card: Pick<WorkforceTimecard, 'OvertimeHours' | 'DoubleTimeHours' | 'CompEarnedHours'>): number =>
  Math.round(((card.OvertimeHours ?? 0) + (card.DoubleTimeHours ?? 0) + (card.CompEarnedHours ?? 0)) * 100) / 100;

/** The punches that count: not voided and not replaced by a correction, oldest first (Core `EffectivePunches`). */
export const effectivePunches = <T extends Pick<WorkforceTimePunch, 'Id' | 'IsVoid' | 'ReplacesPunchId' | 'PunchedOn'>>(punches: readonly T[]): T[] => {
  const replaced = new Set(punches.flatMap((punch) => (punch.ReplacesPunchId ? [punch.ReplacesPunchId.toLowerCase()] : [])));

  return sortByUtcTime(
    punches.filter((punch) => !punch.IsVoid && !replaced.has(punch.Id.toLowerCase())),
    (punch) => punch.PunchedOn
  );
};

/** A punch's moment in the department's time ("Dec 1, 7:02 AM"). */
export const formatPunchTime = (utc: string | null | undefined, zoneId: string | null | undefined, locale?: string, withDate = false): string =>
  formatUtcInDepartmentTime(utc, zoneId, withDate ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } : { hour: 'numeric', minute: '2-digit' }, locale);

/** A punch's moment as department wall clock parts (date yyyy-MM-dd and time HH:mm), for the correction form. */
/** A department wall clock reading split for the date and time fields. */
export interface WallClockParts {
  /** yyyy-MM-dd */
  date: string;
  /** HH:mm */
  time: string;
}

export const punchWallClock = (utc: string | null | undefined, zoneId: string | null | undefined): WallClockParts | null => {
  const ms = parseUtcMs(utc);

  if (ms === null) return null;
  const wall = toZonedWallClock(new Date(ms), zoneId);
  const pad = (value: number) => String(value).padStart(2, '0');

  return { date: `${String(wall.year).padStart(4, '0')}-${pad(wall.month)}-${pad(wall.day)}`, time: `${pad(wall.hour)}:${pad(wall.minute)}` };
};
