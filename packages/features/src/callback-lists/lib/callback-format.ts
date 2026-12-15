import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { CallbackChargeFlag, CallbackChargeKind, CallbackFillKind, CallbackListStyle } from '@resgrid/models';

type Translate = (key: string, options?: Record<string, string | number>) => string;

const STYLE = {
  [CallbackListStyle.Rotating]: 'rotating',
  [CallbackListStyle.HoursBased]: 'hours_based',
  [CallbackListStyle.Seniority]: 'seniority',
  [CallbackListStyle.Static]: 'static',
} satisfies Readonly<Record<number, string>>;

const CHARGE = {
  [CallbackChargeKind.Placed]: 'placed',
  [CallbackChargeKind.Offered]: 'offered',
  [CallbackChargeKind.Accepted]: 'accepted',
  [CallbackChargeKind.Declined]: 'declined',
  [CallbackChargeKind.NoAnswer]: 'no_answer',
  [CallbackChargeKind.ContactError]: 'contact_error',
  [CallbackChargeKind.ForcedHire]: 'forced_hire',
  [CallbackChargeKind.Skipped]: 'skipped',
  [CallbackChargeKind.Bypassed]: 'bypassed',
  [CallbackChargeKind.Reset]: 'reset',
  [CallbackChargeKind.ManualMove]: 'manual_move',
  [CallbackChargeKind.Removed]: 'removed',
  [CallbackChargeKind.Correction]: 'correction',
} satisfies Readonly<Record<number, string>>;

/** Every `CallbackListStyle` and `CallbackChargeKind` name this app labels (the i18n test checks each has words). */
export const CALLBACK_STYLE_NAMES: readonly string[] = Object.values(STYLE);
export const CALLBACK_CHARGE_NAMES: readonly string[] = Object.values(CHARGE);

const keyFor = (prefix: string, names: Readonly<Record<number, string>>, value: number | null | undefined): string | null => {
  const name = value === null || value === undefined ? undefined : names[value];

  return name ? `callback_lists.${prefix}.${name}` : null;
};

export const callbackListStyleKey = (style: number | null | undefined): string | null => keyFor('style', STYLE, style);
export const callbackChargeKey = (kind: number | null | undefined): string | null => keyFor('charge', CHARGE, kind);

/** A label from its key, or the name Core sent for a value this app does not know yet (never a raw number). */
export const callbackLabelOr = (t: Translate, key: string | null, fallback?: string | null): string => (key ? t(key) : (fallback?.trim() ?? ''));

/** The fills a list ranks for, in words ("Voluntary · Mandatory"). */
export const fillKindsLabel = (t: Translate, fillKinds: number): string =>
  [(fillKinds & CallbackFillKind.Voluntary) !== 0 ? t('callback_lists.voluntary') : '', (fillKinds & CallbackFillKind.Mandatory) !== 0 ? t('callback_lists.mandatory') : ''].filter(Boolean).join(' · ');

/** The ledger row was voided by a correction (it counts for nothing). */
export const isVoidCharge = (flags: number): boolean => (flags & CallbackChargeFlag.Void) !== 0;

/** Hours as the member's language writes them (at most two decimals; a correction's adjustment keeps its sign). */
export const formatCallbackHours = (hours: number, locale?: string): string => {
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(hours);
  } catch {
    return String(Math.round(hours * 100) / 100);
  }
};

const DATE: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' };
const DATE_TIME: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' };

/** A day in department time ("Dec 8, 2026"). */
export const formatCallbackDate = (value: string | null | undefined, zoneId: string | null | undefined, locale?: string): string => formatUtcInDepartmentTime(value, zoneId, DATE, locale);

/** A moment in department time ("Dec 8, 2026, 7:00 AM"). */
export const formatCallbackMoment = (value: string | null | undefined, zoneId: string | null | undefined, locale?: string): string => formatUtcInDepartmentTime(value, zoneId, DATE_TIME, locale);
