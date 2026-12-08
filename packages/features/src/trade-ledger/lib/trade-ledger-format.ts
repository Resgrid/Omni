import type { TradeLedgerFailure } from '@resgrid/data';
import { TradeAdjustmentReason, TradeApprovalMode, TradeDebtState, type TradeLedgerAccess, type TradeLedgerDebt, TradeLedgerEntryKind, type TradeRules } from '@resgrid/models';

/** The trade ledger screen's tabs (`?tab=`): the member's own ledger, and the department ledger for ledger managers. */
export type TradeLedgerTab = 'mine' | 'department';

type Translate = (key: string, options?: Record<string, string | number>) => string;

type BadgeAction = 'error' | 'warning' | 'success' | 'info' | 'muted';

const snake = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

const namesOf = (values: Record<string, number>): Record<number, string> => Object.fromEntries(Object.entries(values).map(([name, value]) => [value, snake(name)]));

const STATE_NAMES = namesOf(TradeDebtState);
const KIND_NAMES = namesOf(TradeLedgerEntryKind);
const REASON_NAMES = namesOf(TradeAdjustmentReason);

/** The refusals the screens name; anything else reads as `unknown`. */
const ERROR_CODES: ReadonlySet<string> = new Set(['trade_ledger_disabled', 'not_found', 'not_allowed', 'hours_invalid', 'nothing_owed', 'network']);

/** Which tabs the member sees: their own ledger always, the department ledger with Manage Trade Ledger. */
export const tradeLedgerTabs = (access: TradeLedgerAccess | null | undefined): TradeLedgerTab[] => (access?.CanManage === true ? ['mine', 'department'] : ['mine']);

/** `trade_ledger.state.owed`…; an unknown state reads as owed. */
export const debtStateKey = (state: number): string => `trade_ledger.state.${STATE_NAMES[state] ?? 'owed'}`;

export const debtStateAction = (state: number): BadgeAction => {
  switch (state) {
    case TradeDebtState.Overdue:
      return 'error';
    case TradeDebtState.PartlyRepaid:
      return 'warning';
    case TradeDebtState.Repaid:
      return 'success';
    case TradeDebtState.Forgiven:
      return 'muted';
    default:
      return 'info';
  }
};

/** `trade_ledger.kind.worked`…; an unknown row reads as an adjustment. */
export const entryKindKey = (kind: number): string => `trade_ledger.kind.${KIND_NAMES[kind] ?? 'adjusted'}`;

/** `trade_ledger.reason.paid_out`…, or null when the row has no reason. */
export const adjustmentReasonKey = (reason: number | null | undefined): string | null => (reason ? `trade_ledger.reason.${REASON_NAMES[reason] ?? 'other'}` : null);

/** `trade_ledger.errors.<code>` for a refused forgive. */
export const tradeLedgerErrorKey = (failure: TradeLedgerFailure | null | undefined): string => `trade_ledger.errors.${failure && ERROR_CODES.has(failure) ? failure : 'unknown'}`;

/** Hours as the member reads them (at most two decimals, no sign). */
export const formatLedgerHours = (hours: number | null | undefined, locale?: string): string => {
  const value = Math.abs(Number.isFinite(hours) ? Number(hours) : 0);

  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
  } catch {
    return String(Math.round(value * 100) / 100);
  }
};

const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

/** A department-local "yyyy-MM-dd" date as the member reads it ("Nov 20, 2026"), or '' when it is missing or malformed. */
export const formatLedgerDate = (value: string | null | undefined, locale?: string): string => {
  const match = LOCAL_DATE.exec(value ?? '');

  if (!match) return '';
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));

  try {
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(date);
  } catch {
    return match[0];
  }
};

/** Parses typed hours ("4", "4.5", "4,5"; up to 3 digits and 2 decimals, more than 0), or null. */
export const parseLedgerHours = (text: string): number | null => {
  const normalized = text.trim().replace(',', '.');

  if (!/^\d{1,3}(\.\d{1,2})?$/.test(normalized)) return null;
  const hours = Number(normalized);

  return hours > 0 ? hours : null;
};

/** Debts with hours still owed first (overdue before the rest, then the oldest due), then the settled ones, newest first as Core sends them. */
export const orderDebts = (debts: readonly TradeLedgerDebt[]): TradeLedgerDebt[] => {
  const open = debts.filter((debt) => debt.RemainingHours > 0);
  const settled = debts.filter((debt) => debt.RemainingHours <= 0);
  const rank = (debt: TradeLedgerDebt) => (debt.State === TradeDebtState.Overdue ? 0 : 1);

  return [...[...open].sort((a, b) => rank(a) - rank(b) || (a.Entry.DueOn ?? '9999').localeCompare(b.Entry.DueOn ?? '9999')), ...settled];
};

/** One line of the department's trade rules, read only. */
export interface TradeRuleLine {
  key: string;
  label: string;
  value: string;
}

/** The department's trade rules as label and value lines (a null limit reads "No limit"). */
export const tradeRuleLines = (t: Translate, rules: TradeRules | null | undefined, locale?: string): TradeRuleLine[] => {
  if (!rules) return [];
  const none = t('trade_ledger.rules.no_limit');
  const hours = (value: number | null | undefined) => (value === null || value === undefined ? none : t('trade_ledger.hours_value', { hours: formatLedgerHours(value, locale) }));
  const count = (value: number | null | undefined) => (value === null || value === undefined ? none : String(value));

  return [
    { key: 'approval', label: t('trade_ledger.rules.approval'), value: t(rules.ApprovalMode === TradeApprovalMode.Always ? 'trade_ledger.rules.approval_always' : 'trade_ledger.rules.approval_shift') },
    { key: 'approval-above', label: t('trade_ledger.rules.approval_above'), value: hours(rules.ApprovalAboveHoursOwed) },
    { key: 'max-open', label: t('trade_ledger.rules.max_open'), value: count(rules.MaxOpenRequests) },
    { key: 'max-hours', label: t('trade_ledger.rules.max_hours'), value: hours(rules.MaxHoursOwed) },
    { key: 'lead-time', label: t('trade_ledger.rules.lead_time'), value: hours(rules.LeadTimeHours) },
    {
      key: 'repayment',
      label: t('trade_ledger.rules.repayment'),
      value: count(rules.RepaymentDays),
    },
    { key: 'notify', label: t('trade_ledger.rules.notify_overdue'), value: t(rules.NotifyOverdue ? 'trade_ledger.rules.on' : 'trade_ledger.rules.off') },
  ];
};
