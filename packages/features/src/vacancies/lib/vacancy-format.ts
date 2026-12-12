import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import type { OfferAnswerCode, VacancyFailureCode } from '@resgrid/data';
import { type MyOfferData, VacancyCampaignMode, VacancyCampaignStatus, VacancyCause, VacancyOfferStatus, VacancyReasonCode, VacancySkipReason, VacancySource, VacancyStatus } from '@resgrid/models';

type BadgeAction = 'success' | 'info' | 'warning' | 'error' | 'muted';

type Translate = (key: string, options?: Record<string, string | number>) => string;

const STATUS = {
  [VacancyStatus.Open]: 'open',
  [VacancyStatus.Offering]: 'offering',
  [VacancyStatus.Filled]: 'filled',
  [VacancyStatus.Cancelled]: 'cancelled',
  [VacancyStatus.Expired]: 'expired',
} satisfies Readonly<Record<number, string>>;

const CAUSE = {
  [VacancyCause.Absence]: 'absence',
  [VacancyCause.Understaffed]: 'understaffed',
  [VacancyCause.Deployment]: 'deployment',
  [VacancyCause.Upstaff]: 'upstaff',
  [VacancyCause.Event]: 'event',
} satisfies Readonly<Record<number, string>>;

const SOURCE = {
  [VacancySource.Manual]: 'manual',
  [VacancySource.Analyzer]: 'analyzer',
  [VacancySource.TimeOff]: 'time_off',
  [VacancySource.Deployment]: 'deployment',
} satisfies Readonly<Record<number, string>>;

const CAMPAIGN_STATUS = {
  [VacancyCampaignStatus.Running]: 'running',
  [VacancyCampaignStatus.Filled]: 'filled',
  [VacancyCampaignStatus.Stopped]: 'stopped',
  [VacancyCampaignStatus.Exhausted]: 'exhausted',
  [VacancyCampaignStatus.CapReached]: 'cap_reached',
  [VacancyCampaignStatus.Expired]: 'expired',
} satisfies Readonly<Record<number, string>>;

const OFFER_STATUS = {
  [VacancyOfferStatus.Queued]: 'queued',
  [VacancyOfferStatus.Sent]: 'sent',
  [VacancyOfferStatus.Accepted]: 'accepted',
  [VacancyOfferStatus.Declined]: 'declined',
  [VacancyOfferStatus.NoAnswer]: 'no_answer',
  [VacancyOfferStatus.Bounced]: 'bounced',
  [VacancyOfferStatus.Skipped]: 'skipped',
  [VacancyOfferStatus.Withdrawn]: 'withdrawn',
  [VacancyOfferStatus.TooLate]: 'too_late',
  [VacancyOfferStatus.Bid]: 'bid',
  [VacancyOfferStatus.NotAwarded]: 'not_awarded',
} satisfies Readonly<Record<number, string>>;

const SKIP = {
  [VacancySkipReason.NotQualified]: 'not_qualified',
  [VacancySkipReason.NotRested]: 'not_rested',
  [VacancySkipReason.OnLeave]: 'on_leave',
  [VacancySkipReason.Conflict]: 'conflict',
  [VacancySkipReason.Excluded]: 'excluded',
  [VacancySkipReason.Unavailable]: 'unavailable',
  [VacancySkipReason.NoChannel]: 'no_channel',
  [VacancySkipReason.Exempt]: 'exempt',
  [VacancySkipReason.OutrankedBid]: 'outranked_bid',
} satisfies Readonly<Record<number, string>>;

const REASON = {
  [VacancyReasonCode.NoLongerNeeded]: 'no_longer_needed',
  [VacancyReasonCode.CoveredAnotherWay]: 'covered_another_way',
  [VacancyReasonCode.CreatedInError]: 'created_in_error',
  [VacancyReasonCode.MemberReturned]: 'member_returned',
  [VacancyReasonCode.ShiftChanged]: 'shift_changed',
  [VacancyReasonCode.SupervisorAssigned]: 'supervisor_assigned',
  [VacancyReasonCode.Other]: 'other',
} satisfies Readonly<Record<number, string>>;

const keyFor = (prefix: string, names: Readonly<Record<number, string>>, value: number | null | undefined): string | null => {
  const name = value === null || value === undefined ? undefined : names[value];

  return name ? `vacancies.${prefix}.${name}` : null;
};

export const vacancyStatusKey = (status: number | null | undefined): string | null => keyFor('status', STATUS, status);
export const vacancyCauseKey = (cause: number | null | undefined): string | null => keyFor('cause', CAUSE, cause);
export const vacancySourceKey = (source: number | null | undefined): string | null => keyFor('source', SOURCE, source);
export const campaignStatusKey = (status: number | null | undefined): string | null => keyFor('campaign_status', CAMPAIGN_STATUS, status);
export const offerStatusKey = (status: number | null | undefined): string | null => keyFor('offer_status', OFFER_STATUS, status);
export const skipReasonKey = (reason: number | null | undefined): string | null => keyFor('skip', SKIP, reason);
export const reasonCodeKey = (reason: number | null | undefined): string | null => keyFor('reason', REASON, reason);

/** A label from its key, or the name Core sent for a value this app does not know yet (never a raw number). */
export const labelOr = (t: Translate, key: string | null, fallback?: string | null): string => (key ? t(key) : (fallback?.trim() ?? ''));

/** Causes a manager picks when opening a vacancy, in Core's order. */
export const VACANCY_CAUSES: readonly number[] = [VacancyCause.Absence, VacancyCause.Understaffed, VacancyCause.Deployment, VacancyCause.Upstaff, VacancyCause.Event];

/** Reasons a manager picks when stopping a callback or cancelling a vacancy (Core refuses None). */
export const VACANCY_REASONS: readonly number[] = [
  VacancyReasonCode.NoLongerNeeded,
  VacancyReasonCode.CoveredAnotherWay,
  VacancyReasonCode.CreatedInError,
  VacancyReasonCode.MemberReturned,
  VacancyReasonCode.ShiftChanged,
  VacancyReasonCode.SupervisorAssigned,
  VacancyReasonCode.Other,
];

/** The statuses the board filters by; null is every status. */
export const VACANCY_STATUS_FILTERS: readonly (number | null)[] = [null, VacancyStatus.Open, VacancyStatus.Offering, VacancyStatus.Filled, VacancyStatus.Cancelled, VacancyStatus.Expired];

export const vacancyStatusAction = (status: number): BadgeAction => (status === VacancyStatus.Open ? 'warning' : status === VacancyStatus.Offering ? 'info' : status === VacancyStatus.Filled ? 'success' : 'muted');

/** What a manager can do with a vacancy now. */
export interface VacancyActions {
  start: boolean;
  stop: boolean;
  cancel: boolean;
}

/** A vacancy can start a callback while it is open with none running; stop while one runs; cancel until it is filled, cancelled or expired. */
export const vacancyActions = (status: number): VacancyActions => ({
  start: status === VacancyStatus.Open,
  stop: status === VacancyStatus.Offering,
  cancel: status === VacancyStatus.Open || status === VacancyStatus.Offering,
});

const OUTCOME_KEYS: Readonly<Record<OfferAnswerCode, string>> = {
  filled: 'vacancies.outcome.filled',
  declined: 'vacancies.outcome.declined',
  too_late: 'vacancies.outcome.too_late',
  expired: 'vacancies.outcome.expired',
  already_answered: 'vacancies.outcome.already_answered',
  not_found: 'vacancies.outcome.not_found',
  blocked: 'vacancies.outcome.blocked',
  conflict: 'vacancies.outcome.conflict',
  bid_recorded: 'vacancies.outcome.bid_recorded',
  network: 'vacancies.outcome.network',
  unavailable: 'vacancies.outcome.unavailable',
  unknown: 'vacancies.outcome.unknown',
};

/** What the member reads after answering an offer: Core's outcome (a posting's recorded bid too), no answer, callbacks off, or anything else. */
export const offerOutcomeKey = (code: OfferAnswerCode): string => OUTCOME_KEYS[code];

/**
 * How a member answers an offer now: `answer` (Accept / Decline; the first valid accept, or the list order of a ranked callback, wins),
 * `bid` (a Workforce Pro posting: accepting places a bid that list order awards when bidding closes) or `bid_in` (the bid stands until
 * then; nothing to answer).
 */
export type OfferAnswerMode = 'answer' | 'bid' | 'bid_in';

export const offerAnswerMode = (offer: Pick<MyOfferData, 'Status' | 'Mode'>): OfferAnswerMode => {
  if (offer.Status === VacancyOfferStatus.Bid) return 'bid_in';

  return offer.Mode === VacancyCampaignMode.Posting ? 'bid' : 'answer';
};

/** My offers as Core lists them, a Workforce Pro batch's seats together where its first seat stands (one card: pick one seat). */
export type OfferGroup = { kind: 'single'; offer: MyOfferData } | { kind: 'batch'; batchKey: string; offers: MyOfferData[] };

export const groupOffers = (offers: readonly MyOfferData[]): OfferGroup[] => {
  const groups: OfferGroup[] = [];
  const batches = new Map<string, { kind: 'batch'; batchKey: string; offers: MyOfferData[] }>();

  for (const offer of offers) {
    const batchKey = offer.BatchKey?.trim() || null;
    const batch = batchKey ? batches.get(batchKey) : undefined;

    if (batch) {
      batch.offers.push(offer);
    } else if (batchKey) {
      const created = { kind: 'batch' as const, batchKey, offers: [offer] };

      batches.set(batchKey, created);
      groups.push(created);
    } else {
      groups.push({ kind: 'single', offer });
    }
  }

  // A batch the member holds one seat of reads as a single offer (the others were answered or withdrawn).
  return groups.map((group): OfferGroup => {
    if (group.kind !== 'batch') return group;
    const [first, ...rest] = group.offers;

    return first && rest.length === 0 ? { kind: 'single', offer: first } : group;
  });
};

const ERROR_KEYS: Readonly<Record<VacancyFailureCode, string>> = {
  disabled: 'vacancies.error.disabled',
  not_allowed: 'vacancies.error.not_allowed',
  not_found: 'vacancies.error.not_found',
  invalid_window: 'vacancies.error.invalid_window',
  invalid_seat: 'vacancies.error.invalid_seat',
  invalid_cause: 'vacancies.error.invalid_cause',
  invalid_reason: 'vacancies.error.invalid_reason',
  not_open: 'vacancies.error.not_open',
  campaign_running: 'vacancies.error.campaign_running',
  no_campaign: 'vacancies.error.no_campaign',
  no_candidates: 'vacancies.error.no_candidates',
  invalid_member: 'vacancies.error.invalid_member',
  conflict: 'vacancies.error.conflict',
  on_leave: 'vacancies.error.on_leave',
  labor_rule_reason_required: 'vacancies.error.labor_rule_reason_required',
  labor_rule_blocked: 'vacancies.error.labor_rule_blocked',
  roster_unavailable: 'vacancies.error.roster_unavailable',
  already_started: 'vacancies.error.already_started',
  network: 'vacancies.error.network',
  unavailable: 'vacancies.error.disabled',
  unknown: 'vacancies.error.unknown',
};

/** A manager action's refusal in words (Core's snake_case error, no answer, callbacks off, or anything else). */
export const vacancyErrorKey = (code: VacancyFailureCode | null | undefined): string => (code ? ERROR_KEYS[code] : ERROR_KEYS.unknown);

const DATE_TIME: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };

/** A moment in department time ("Tue, Dec 8, 7:00 AM"). */
export const formatVacancyMoment = (value: string | null | undefined, zoneId: string | null | undefined, locale?: string): string => formatUtcInDepartmentTime(value, zoneId, DATE_TIME, locale);

/** A seat's window in department time: the end shows only its time when it ends the same department day. */
export const formatVacancyWindow = (startsOnUtc: string, endsOnUtc: string, zoneId: string | null | undefined, locale?: string): string => {
  const start = formatVacancyMoment(startsOnUtc, zoneId, locale);

  const sameDay =
    formatUtcInDepartmentTime(startsOnUtc, zoneId, { year: 'numeric', month: 'numeric', day: 'numeric' }, 'en-US') ===
    formatUtcInDepartmentTime(endsOnUtc, zoneId, { year: 'numeric', month: 'numeric', day: 'numeric' }, 'en-US');

  const end = sameDay ? formatUtcInDepartmentTime(endsOnUtc, zoneId, TIME, locale) : formatVacancyMoment(endsOnUtc, zoneId, locale);

  return start && end ? `${start} – ${end}` : start || end;
};

/** The seat a vacancy or offer is for: its role and group, or "Any seat". */
export const seatLabel = (t: Translate, seat: { RoleName?: string | null; GroupName?: string | null }): string => {
  const parts = [seat.RoleName, seat.GroupName].filter((part): part is string => !!part?.trim());

  return parts.length > 0 ? parts.join(' · ') : t('vacancies.any_seat');
};
