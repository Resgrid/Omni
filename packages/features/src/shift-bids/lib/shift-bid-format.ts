import { addLocalDays, localDaysBetween } from '@resgrid/core/utils/dates';
import { type ShiftBidErrorCode, toBidLocalDay } from '@resgrid/data';
import { type BidOptionView, type BidPickView, type BidTurnView, ShiftBidderState, ShiftBidPickKind, ShiftBidReason, ShiftBidRoundKind, ShiftBidRoundStatus, type WorkforceBidRound } from '@resgrid/models';

// Workforce Pro SM8 bids, the member's side: labels for a round's kind, status and the member's state, the turn's days and options, and
// the checks a vacation pick must pass (mirroring Core's ShiftBidRules.CheckVacation, so the member hears why before sending it; the
// server still decides). Local days are "yyyy-MM-dd" department days and are never moved through a time zone.

type Translate = (key: string, options?: Record<string, string | number>) => string;

const KIND_KEYS = new Map<number, string>([
  [ShiftBidRoundKind.Vacation, 'shift_bids.kind.vacation'],
  [ShiftBidRoundKind.ShiftAssignment, 'shift_bids.kind.shift_assignment'],
  [ShiftBidRoundKind.ReliefDay, 'shift_bids.kind.relief_day'],
  [ShiftBidRoundKind.Position, 'shift_bids.kind.position'],
]);

const STATUS_KEYS = new Map<number, string>([
  [ShiftBidRoundStatus.Draft, 'shift_bids.status.draft'],
  [ShiftBidRoundStatus.Scheduled, 'shift_bids.status.scheduled'],
  [ShiftBidRoundStatus.Running, 'shift_bids.status.running'],
  [ShiftBidRoundStatus.Paused, 'shift_bids.status.paused'],
  [ShiftBidRoundStatus.Closed, 'shift_bids.status.closed'],
  [ShiftBidRoundStatus.Cancelled, 'shift_bids.status.cancelled'],
]);

const STATE_KEYS = new Map<number, string>([
  [ShiftBidderState.Waiting, 'shift_bids.state.waiting'],
  [ShiftBidderState.OnTurn, 'shift_bids.state.on_turn'],
  [ShiftBidderState.Done, 'shift_bids.state.done'],
  [ShiftBidderState.Skipped, 'shift_bids.state.skipped'],
]);

const REASON_KEYS = new Map<number, string>([
  [ShiftBidReason.MemberFinished, 'shift_bids.reason.member_finished'],
  [ShiftBidReason.PicksUsed, 'shift_bids.reason.picks_used'],
  [ShiftBidReason.TimedOut, 'shift_bids.reason.timed_out'],
  [ShiftBidReason.SkippedByManager, 'shift_bids.reason.skipped_by_manager'],
  [ShiftBidReason.RoundClosed, 'shift_bids.reason.round_closed'],
  [ShiftBidReason.NotAMember, 'shift_bids.reason.not_a_member'],
  [ShiftBidReason.VoidedByManager, 'shift_bids.reason.voided_by_manager'],
  [ShiftBidReason.MovedToEnd, 'shift_bids.reason.moved_to_end'],
  [ShiftBidReason.RoundCancelled, 'shift_bids.reason.round_cancelled'],
  [ShiftBidReason.FinishedByManager, 'shift_bids.reason.finished_by_manager'],
]);

/** The round's kind ("Vacation", "Shift assignment" …); a kind this app does not know yet reads generically. */
export const bidRoundKindKey = (kind: number): string => KIND_KEYS.get(kind) ?? 'shift_bids.kind.other';

/** The round's status; an unknown status reads generically. */
export const bidRoundStatusKey = (status: number): string => STATUS_KEYS.get(status) ?? 'shift_bids.status.other';

/** The badge colour of a round's status: running green, paused amber, scheduled blue, finished grey. */
export const bidRoundStatusAction = (status: number): 'success' | 'warning' | 'info' | 'muted' => {
  if (status === ShiftBidRoundStatus.Running) return 'success';

  if (status === ShiftBidRoundStatus.Paused) return 'warning';

  return status === ShiftBidRoundStatus.Scheduled ? 'info' : 'muted';
};

/** The member's state in a round (waiting, on turn, done, skipped). */
export const bidderStateKey = (state: number | null | undefined): string => STATE_KEYS.get(state ?? -1) ?? 'shift_bids.state.other';

/** Why a turn ended or a pick was voided; null for "no reason" (or one this app does not know yet). */
export const bidReasonKey = (reason: number | null | undefined): string | null => REASON_KEYS.get(reason ?? ShiftBidReason.None) ?? null;

/** A vacation round (days are picked) rather than a shift, position or relief round (an option is picked). */
export const isVacationRound = (round: Pick<WorkforceBidRound, 'Kind'> | null | undefined): boolean => round?.Kind === ShiftBidRoundKind.Vacation;

/** An option's name: the shift, group or position; a relief group by its number; never blank. */
export const bidOptionLabel = (t: Translate, option: Pick<BidOptionView, 'Label' | 'ReliefGroup'>): string => {
  const label = option.Label?.trim() ?? '';

  if (label !== '') return label;

  return option.ReliefGroup !== null && option.ReliefGroup !== undefined ? t('shift_bids.relief_group', { number: option.ReliefGroup }) : t('shift_bids.option');
};

/** The round's vacation period as local days, or null when it has none (a round not set up for days). */
export const bidPeriod = (round: Pick<WorkforceBidRound, 'PeriodStart' | 'PeriodEnd'>): { start: string; end: string } | null => {
  const start = toBidLocalDay(round.PeriodStart);
  const end = toBidLocalDay(round.PeriodEnd);

  return start && end && start <= end ? { start, end } : null;
};

/** Places left per local day (Core keys them as date-times with no zone). Days without a limit are absent. */
export const placesByDay = (turn: Pick<BidTurnView, 'PlacesLeft'>): ReadonlyMap<string, number> => {
  const places = new Map<string, number>();

  for (const [key, left] of Object.entries(turn.PlacesLeft ?? {})) {
    const day = toBidLocalDay(key);

    if (day && Number.isFinite(left)) places.set(day, Math.max(0, left));
  }

  return places;
};

/** The local days with no place left: the turn's full days and any day whose places reached zero. */
export const fullDaySet = (turn: Pick<BidTurnView, 'PlacesLeft' | 'FullDays'>): ReadonlySet<string> => {
  const full = new Set<string>();

  for (const value of turn.FullDays ?? []) {
    const day = toBidLocalDay(value);

    if (day) full.add(day);
  }

  for (const [day, left] of placesByDay(turn)) if (left <= 0) full.add(day);

  return full;
};

/** The fewest and most days one vacation pick may take. */
export interface BidDaysPerPick {
  min: number;
  max: number;
}

/** The fewest and most days one pick may take, as Core counts them (at least one; the most never below the fewest). */
export const daysPerPick = (round: Pick<WorkforceBidRound, 'MinDaysPerPick' | 'MaxDaysPerPick'>): BidDaysPerPick => {
  const min = Math.max(1, round.MinDaysPerPick ?? 1);

  return { min, max: Math.max(min, round.MaxDaysPerPick ?? min) };
};

/** A chosen range of days: the first day, and the last (null while only the first is chosen: a one-day pick). */
export interface BidDaySelection {
  start: string | null;
  end: string | null;
}

export const EMPTY_DAY_SELECTION: BidDaySelection = { start: null, end: null };

/**
 * A tap on a day: the first tap picks the first day, a tap on it or a later day picks the last day, a tap on an earlier day starts again
 * from that day, and a tap once both are chosen starts a new range.
 */
export const nextDaySelection = (current: BidDaySelection, day: string): BidDaySelection => {
  if (!current.start || current.end) return { start: day, end: null };

  return day >= current.start ? { start: current.start, end: day } : { start: day, end: null };
};

/** The days a selection covers, first to last (a selection with only the first day covers that day). */
export const selectionDays = (selection: BidDaySelection): string[] => {
  if (!selection.start) return [];
  const last = selection.end ?? selection.start;
  const count = localDaysBetween(selection.start, last) + 1;

  if (!Number.isFinite(count) || count < 1) return [];

  return Array.from({ length: count }, (_, index) => addLocalDays(selection.start ?? '', index));
};

export type VacationCheck = { ok: true; days: number } | { ok: false; code: 'Empty' | 'OutsidePeriod' | 'TooShort' | 'TooLong' | 'MemberLimitReached' | 'SlotsFull'; fullDays: string[] };

/**
 * The checks Core makes before it records a vacation pick (period, days per pick, days per member, full days). Passing them is no promise:
 * another member may take the last place first, and the server's answer is the one shown.
 */
export const checkVacationPick = (selection: BidDaySelection, turn: Pick<BidTurnView, 'Round' | 'DaysPicked' | 'PlacesLeft' | 'FullDays'>): VacationCheck => {
  const days = selectionDays(selection);

  if (days.length === 0) return { ok: false, code: 'Empty', fullDays: [] };
  const period = bidPeriod(turn.Round);
  const first = days[0] ?? '';
  const last = days[days.length - 1] ?? '';

  if (!period || first < period.start || last > period.end) return { ok: false, code: 'OutsidePeriod', fullDays: [] };
  const limits = daysPerPick(turn.Round);

  if (days.length < limits.min) return { ok: false, code: 'TooShort', fullDays: [] };

  if (days.length > limits.max) return { ok: false, code: 'TooLong', fullDays: [] };
  const memberLimit = turn.Round.MaxDaysPerMember;

  if (memberLimit !== null && memberLimit !== undefined && (turn.DaysPicked ?? 0) + days.length > memberLimit) return { ok: false, code: 'MemberLimitReached', fullDays: [] };
  const full = fullDaySet(turn);
  const blocked = days.filter((day) => full.has(day));

  return blocked.length > 0 ? { ok: false, code: 'SlotsFull', fullDays: blocked } : { ok: true, days: days.length };
};

/** The member-facing refusals this app explains; a manager-only code (or one it does not know yet) reads generically. */
const MEMBER_ERROR_CODES: ReadonlySet<string> = new Set<ShiftBidErrorCode>([
  'BidsUnavailable',
  'WorkforceProRequired',
  'SeatRequired',
  'MembershipRequired',
  'NotFound',
  'InvalidInput',
  'Conflict',
  'NotRunning',
  'NotYourTurn',
  'NoPicksLeft',
  'OutsidePeriod',
  'TooShort',
  'TooLong',
  'MemberLimitReached',
  'SlotsFull',
  'OptionFull',
  'OptionNotFound',
  'Overlaps',
  'InsufficientBalance',
  'TimeOffRefused',
  'NotEligible',
  'LaborRuleBlocked',
  'RosterRefused',
  'ReliefRefused',
  'network',
]);

/** The message for a refused pick or finish (`shift_bids.errors.<Code>`). */
export const bidErrorKey = (code: ShiftBidErrorCode | 'Empty' | null | undefined): string => (code && (code === 'Empty' || MEMBER_ERROR_CODES.has(code)) ? `shift_bids.errors.${code}` : 'shift_bids.errors.unknown');

/** Refusals that mean the turn moved on (not your turn any more, the round paused or closed, picks used): the turn is read again. */
export const isStaleTurnError = (code: ShiftBidErrorCode): boolean => code === 'NotYourTurn' || code === 'NotRunning' || code === 'NoPicksLeft' || code === 'Conflict' || code === 'NotFound';

/** A local day as the member reads it ("Tue, Jan 5, 2027"); the text itself when it is not a day. */
export const formatBidDay = (value: string | null | undefined, locale?: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }): string => {
  const day = toBidLocalDay(value);
  const match = day ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) : null;

  if (!match) return value ?? '';

  try {
    // The calendar day at noon UTC, shown in UTC: no zone can move it to another day.
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)));
  } catch {
    return day ?? '';
  }
};

/** A range of local days ("Jan 5 – Jan 9, 2027"); one day when first and last are the same. */
export const formatBidDayRange = (start: string | null | undefined, end: string | null | undefined, locale?: string): string => {
  const first = toBidLocalDay(start);
  const last = toBidLocalDay(end) ?? first;

  if (!first) return '';

  return !last || last === first ? formatBidDay(first, locale) : `${formatBidDay(first, locale)} – ${formatBidDay(last, locale)}`;
};

/** The months ("yyyy-MM") a period spans, first to last. */
export const periodMonths = (period: { start: string; end: string }): string[] => {
  const months: string[] = [];
  let year = Number(period.start.slice(0, 4));
  let month = Number(period.start.slice(5, 7));
  const lastYear = Number(period.end.slice(0, 4));
  const lastMonth = Number(period.end.slice(5, 7));

  // A period is at most a few years long (Core caps it); the bound only stops a malformed one.
  while ((year < lastYear || (year === lastYear && month <= lastMonth)) && months.length < 60) {
    months.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;

    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  return months;
};

/** A month ("yyyy-MM") as weeks of seven local days, Sunday first; null fills the days of the weeks outside the month. */
export const monthWeeks = (month: string): (string | null)[][] => {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1;
  const first = new Date(Date.UTC(year, index, 1));
  const length = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: first.getUTCDay() }, () => null);

  for (let day = 1; day <= length; day += 1) cells.push(`${month}-${String(day).padStart(2, '0')}`);

  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];

  for (let start = 0; start < cells.length; start += 7) weeks.push(cells.slice(start, start + 7));

  return weeks;
};

/** The month a picker opens on: the first chosen day's month when it is in the period, else the period's first month. */
export const initialPickerMonth = (months: readonly string[], selected: string | null): number => {
  const found = selected ? months.indexOf(selected.slice(0, 7)) : -1;

  return found >= 0 ? found : 0;
};

/** The member's own picks to list: every pick (voided ones marked), finishing early, and being skipped; never a void row itself. */
export const myBidLedger = (picks: readonly BidPickView[]): BidPickView[] => {
  const rows: BidPickView[] = [];

  for (const pick of picks) if (pick.Kind !== ShiftBidPickKind.Void) rows.push(pick);

  return rows.sort((a, b) => a.Sequence - b.Sequence);
};

/** Picks that still count (not voided). */
export const livePickCount = (picks: readonly BidPickView[]): number => picks.reduce((count, pick) => (pick.Kind === ShiftBidPickKind.Pick && !pick.Voided ? count + 1 : count), 0);
