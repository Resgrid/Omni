import { sortByUtcTime } from '@resgrid/core/utils/dates';
import { useTranslation } from '@resgrid/i18n';
import {
  type AccrualBalance,
  type PayFinding,
  PayRuleSeverity,
  type WorkforcePayLineView,
  type WorkforceTimecard,
  type WorkforceTimecardEventView,
  type WorkforceTimecardMoney,
  type WorkforceTimeEntryView,
} from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonText, HStack, Pressable, Text, useThemeColors, View, VStack } from '@resgrid/ui';
import { ChevronRight } from 'lucide-react-native';
import React from 'react';

import {
  accrualBankKindKey,
  findingBlocks,
  findingSeverityAction,
  findingSeverityKey,
  findingTitle,
  formatHours,
  formatLocalDate,
  formatLocalTime,
  formatMoney,
  formatPunchTime,
  isManualEntry,
  localDateOf,
  payLineKindKey,
  timecardEventKey,
  timecardStateKey,
  timeEntrySourceKey,
} from '../lib/timecard-format';

export interface TimecardSectionProps {
  title: string;
  /** Beside the title (Add line). */
  action?: React.ReactNode;
  children: React.ReactNode;
  testID: string;
}

/** A titled card on the timecard. */
export const TimecardSection: React.FC<TimecardSectionProps> = ({ title, action, children, testID }) => (
  <VStack space="sm" className="rounded-xl border border-outline-100 bg-background-0 p-3" testID={testID}>
    <HStack space="sm" className="min-h-[32px] items-center">
      <Text className="flex-1 font-semibold text-typography-900" accessibilityRole="header">
        {title}
      </Text>
      {action}
    </HStack>
    {children}
  </VStack>
);

interface FigureProps {
  label: string;
  value: string;
  testID: string;
}

const Figure: React.FC<FigureProps> = ({ label, value, testID }) => (
  <VStack className="mb-2 w-1/3 pr-2" testID={testID}>
    <Text size="xs" className="text-typography-500">
      {label}
    </Text>
    <Text className="font-semibold text-typography-900">{value}</Text>
  </VStack>
);

export interface TimecardTotalsProps {
  card: WorkforceTimecard;
}

/** The card's hours by kind (Resgrid's calculation from the department's rules). */
export const TimecardTotals: React.FC<TimecardTotalsProps> = ({ card }) => {
  const { t, i18n } = useTranslation();
  const hours = (value: number) => formatHours(value, i18n.language);

  return (
    <TimecardSection title={t('timecards.totals')} testID="timecard-totals">
      <HStack className="flex-wrap">
        <Figure label={t('timecards.total_hours')} value={hours(card.TotalHours)} testID="timecard-total" />
        <Figure label={t('timecards.regular_hours')} value={hours(card.RegularHours)} testID="timecard-regular" />
        <Figure label={t('timecards.overtime_hours')} value={hours(card.OvertimeHours)} testID="timecard-overtime" />
        <Figure label={t('timecards.double_time_hours')} value={hours(card.DoubleTimeHours)} testID="timecard-double-time" />
        <Figure label={t('timecards.leave_hours')} value={hours(card.LeaveHours)} testID="timecard-leave" />
        <Figure label={t('timecards.other_hours')} value={hours(card.OtherHours)} testID="timecard-other" />
        {card.CompEarnedHours > 0 ? <Figure label={t('timecards.comp_earned_hours')} value={hours(card.CompEarnedHours)} testID="timecard-comp-earned" /> : null}
      </HStack>
    </TimecardSection>
  );
};

export interface TimecardMoneyProps {
  money: WorkforceTimecardMoney;
}

/**
 * The estimated labor cost (hours × rate over the card's lines) and the base rate: shown only once revealed (the server sends no money
 * otherwise). An estimate for planning, never pay: the department's payroll system calculates pay.
 */
export const TimecardMoney: React.FC<TimecardMoneyProps> = ({ money }) => {
  const { t, i18n } = useTranslation();
  const amount = (value: number | null | undefined) => formatMoney(value, money.Currency, i18n.language);

  return (
    <TimecardSection title={t('timecards.cost_estimate')} testID="timecard-money">
      <HStack className="flex-wrap">
        <Figure label={t('timecards.estimated_labor_cost')} value={amount(money.EstimatedLaborCost)} testID="timecard-estimated-labor-cost" />
        {money.BaseRate !== null && money.BaseRate !== undefined ? <Figure label={t('timecards.base_rate')} value={amount(money.BaseRate)} testID="timecard-base-rate" /> : null}
      </HStack>
      <Text size="xs" className="text-typography-500" testID="timecard-estimate-note">
        {t('timecards.estimate_note')}
      </Text>
      {money.NeedsReview ? (
        <Text size="sm" className="text-warning-700" testID="timecard-money-review">
          {t('timecards.money_needs_review')}
        </Text>
      ) : null}
    </TimecardSection>
  );
};

export interface TimecardFindingsProps {
  findings: readonly PayFinding[];
  /** The caller may override findings (a supervisor on someone else's card). */
  canOverride: boolean;
  onOverride: (finding: PayFinding) => void;
}

/** The calculation notes and compliance findings; a blocking one stops approval until a supervisor overrides it with a reason. */
export const TimecardFindings: React.FC<TimecardFindingsProps> = ({ findings, canOverride, onOverride }) => {
  const { t, i18n } = useTranslation();

  if (findings.length === 0) return null;

  return (
    <TimecardSection title={t('timecards.findings')} testID="timecard-findings">
      {findings.map((finding) => (
        <VStack key={finding.Key} space="xs" className="border-t border-outline-50 pt-2" testID={`timecard-finding-${finding.Key}`}>
          <HStack space="sm" className="items-center">
            <Badge action={findingSeverityAction(finding)} size="sm">
              <BadgeText>{finding.Overridden ? t('timecards.overridden') : t(findingSeverityKey(finding.Severity))}</BadgeText>
            </Badge>
            <Text size="sm" className="flex-1 font-medium text-typography-900">
              {findingTitle(t, finding)}
            </Text>
          </HStack>
          <Text size="xs" className="text-typography-600">
            {[formatLocalDate(finding.Date, i18n.language), t('timecards.finding_value', { value: formatHours(finding.Value, i18n.language), limit: formatHours(finding.Limit, i18n.language) }), finding.Citation ?? '']
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {findingBlocks(finding) ? (
            <Text size="xs" className="text-error-600">
              {t('timecards.finding_blocks')}
            </Text>
          ) : null}
          {canOverride && !finding.Overridden && finding.Severity >= PayRuleSeverity.Warn ? (
            <HStack>
              <Button size="sm" variant="outline" className="min-h-[44px]" onPress={() => onOverride(finding)} testID={`timecard-finding-override-${finding.Key}`}>
                <ButtonText>{t('timecards.override')}</ButtonText>
              </Button>
            </HStack>
          ) : null}
        </VStack>
      ))}
    </TimecardSection>
  );
};

export interface TimeEntryRowProps {
  view: WorkforceTimeEntryView;
  currency: string | null;
  canEdit: boolean;
  onEdit: (view: WorkforceTimeEntryView) => void;
  onToggleExcluded: (view: WorkforceTimeEntryView) => void;
}

/** One time line: its kind and pay code, times or hours, the note once revealed, and Change / Take off when the card is open to the caller. */
export const TimeEntryRow: React.FC<TimeEntryRowProps> = ({ view, currency, canEdit, onEdit, onToggleExcluded }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const entry = view.Entry;
  const from = formatLocalTime(view.StartsOnLocal, locale);
  const to = formatLocalTime(view.EndsOnLocal, locale);
  const window = from && to ? `${from} – ${to}` : '';
  const amount = entry.Units && entry.Units > 0 ? t('timecards.units_value', { units: formatHours(entry.Units, locale) }) : t('timecards.hours_value', { hours: formatHours(entry.Hours, locale) });
  const title = [t(timeEntrySourceKey(entry.Source)), view.PayCodeName ?? ''].filter(Boolean).join(' · ');

  return (
    <VStack space="xs" className="border-t border-outline-50 pt-2" testID={`timecard-entry-${entry.Id}`}>
      <HStack space="sm" className="items-start">
        <VStack className="flex-1">
          <Text size="sm" className={entry.IsExcluded ? 'font-medium text-typography-400 line-through' : 'font-medium text-typography-900'}>
            {title}
          </Text>
          {window ? (
            <Text size="xs" className="text-typography-600">
              {window}
            </Text>
          ) : null}
          {view.Note ? (
            <Text size="xs" className="text-typography-700" testID={`timecard-entry-note-${entry.Id}`}>
              {view.Note}
            </Text>
          ) : null}
        </VStack>
        <VStack className="items-end">
          <Text size="sm" className={entry.IsExcluded ? 'text-typography-400 line-through' : 'font-semibold text-typography-900'}>
            {amount}
          </Text>
          {view.Amount !== null && view.Amount !== undefined ? (
            <Text size="xs" className="text-typography-600" testID={`timecard-entry-amount-${entry.Id}`}>
              {formatMoney(view.Amount, currency, locale)}
            </Text>
          ) : null}
        </VStack>
      </HStack>
      <HStack space="xs" className="flex-wrap items-center">
        {entry.IsExcluded ? (
          <Badge action="muted" size="sm">
            <BadgeText>{t('timecards.excluded')}</BadgeText>
          </Badge>
        ) : null}
        {entry.SleepInterrupted ? (
          <Badge action="info" size="sm">
            <BadgeText>{t('timecards.sleep_interrupted')}</BadgeText>
          </Badge>
        ) : null}
        {canEdit ? (
          <HStack space="xs" className="ml-auto">
            <Button size="sm" variant="link" className="min-h-[44px] px-2" onPress={() => onEdit(view)} testID={`timecard-entry-edit-${entry.Id}`}>
              <ButtonText>{isManualEntry(entry) ? t('timecards.entry.change') : t('timecards.entry.mark')}</ButtonText>
            </Button>
            <Button size="sm" variant="link" action={entry.IsExcluded ? 'primary' : 'negative'} className="min-h-[44px] px-2" onPress={() => onToggleExcluded(view)} testID={`timecard-entry-exclude-${entry.Id}`}>
              <ButtonText>{entry.IsExcluded ? t('timecards.entry.restore') : t('timecards.entry.exclude')}</ButtonText>
            </Button>
          </HStack>
        ) : null}
      </HStack>
    </VStack>
  );
};

/** Rows grouped by their department-local date, in date order. */
export const groupByDate = <T,>(rows: readonly T[], dateOf: (row: T) => string | null | undefined): [string, T[]][] => {
  const groups = new Map<string, T[]>();

  for (const row of rows) {
    const date = localDateOf(dateOf(row)) ?? '';
    const group = groups.get(date);

    if (group) group.push(row);
    else groups.set(date, [row]);
  }

  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
};

export interface TimecardPayLinesProps {
  lines: readonly WorkforcePayLineView[];
  currency: string | null;
}

/**
 * How the hours were paid: each day's split by pay code (regular, overtime, leave, premiums), with each line's estimated cost (hours × rate)
 * once revealed under an "Est. cost" heading.
 */
export const TimecardPayLines: React.FC<TimecardPayLinesProps> = ({ lines, currency }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;

  if (lines.length === 0) return null;
  const hasCost = lines.some((line) => line.EstimatedCost !== null && line.EstimatedCost !== undefined);

  return (
    <TimecardSection
      title={t('timecards.pay_lines')}
      action={
        hasCost ? (
          <Text size="xs" className="w-24 text-right text-typography-500" testID="timecard-pay-lines-cost-heading">
            {t('timecards.estimated_cost_short')}
          </Text>
        ) : null
      }
      testID="timecard-pay-lines"
    >
      {groupByDate(lines, (line) => line.Date).map(([date, rows]) => (
        <VStack key={date} space="xs" className="border-t border-outline-50 pt-2" testID={`timecard-pay-day-${date}`}>
          <Text size="xs" className="font-semibold uppercase text-typography-500">
            {formatLocalDate(date, locale)}
          </Text>
          {rows.map((line, index) => (
            <HStack key={`${line.PayCodeId ?? ''}-${line.Kind}-${line.EntryId ?? ''}-${index}`} space="sm" className="items-center">
              <Text size="sm" className="flex-1 text-typography-800">
                {line.PayCodeName || line.PayCodeCode || t(payLineKindKey(line.Kind))}
              </Text>
              <Text size="sm" className="text-typography-900">
                {line.Units && line.Units > 0 ? t('timecards.units_value', { units: formatHours(line.Units, locale) }) : t('timecards.hours_value', { hours: formatHours(line.Hours, locale) })}
              </Text>
              {line.EstimatedCost !== null && line.EstimatedCost !== undefined ? (
                <Text size="sm" className="w-24 text-right text-typography-700">
                  {formatMoney(line.EstimatedCost, currency, locale)}
                </Text>
              ) : null}
            </HStack>
          ))}
        </VStack>
      ))}
    </TimecardSection>
  );
};

export interface TimecardBalancesProps {
  balances: readonly AccrualBalance[];
  /** Opens a bank's ledger (the member's own banks); none for someone else's card. */
  onOpen?: (balance: AccrualBalance) => void;
  title?: string;
  testID?: string;
}

/** Leave and comp-time banks: hours available now. */
export const TimecardBalances: React.FC<TimecardBalancesProps> = ({ balances, onOpen, title, testID = 'timecard-balances' }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();

  if (balances.length === 0) return null;

  return (
    <TimecardSection title={title ?? t('timecards.balances')} testID={testID}>
      {balances.map((balance) => {
        const content = (
          <HStack space="sm" className="min-h-[44px] items-center">
            <VStack className="flex-1">
              <Text size="sm" className="font-medium text-typography-900">
                {balance.BankName || balance.BankCode || t(accrualBankKindKey(balance.Kind))}
              </Text>
              <Text size="xs" className="text-typography-500">
                {t(accrualBankKindKey(balance.Kind))}
              </Text>
            </VStack>
            <Text className={balance.Hours < 0 ? 'font-semibold text-error-600' : 'font-semibold text-typography-900'}>{t('timecards.hours_value', { hours: formatHours(balance.Hours, i18n.language) })}</Text>
            {onOpen ? (
              <View>
                <ChevronRight size={18} color={colors.textMuted} />
              </View>
            ) : null}
          </HStack>
        );

        return onOpen ? (
          <Pressable
            key={balance.BankId}
            onPress={() => onOpen(balance)}
            accessibilityRole="button"
            accessibilityLabel={balance.BankName || t(accrualBankKindKey(balance.Kind))}
            className="border-t border-outline-50"
            testID={`${testID}-${balance.BankId}`}
          >
            {content}
          </Pressable>
        ) : (
          <View key={balance.BankId} className="border-t border-outline-50" testID={`${testID}-${balance.BankId}`}>
            {content}
          </View>
        );
      })}
    </TimecardSection>
  );
};

export interface TimecardHistoryProps {
  events: readonly WorkforceTimecardEventView[];
  timeZone: string | null;
}

/** The card's history, newest first: who did what and when, with the reason once revealed. */
export const TimecardHistory: React.FC<TimecardHistoryProps> = ({ events, timeZone }) => {
  const { t, i18n } = useTranslation();

  if (events.length === 0) return null;
  const newestFirst = sortByUtcTime(events, (view) => view.Event.CreatedOn, 'desc');

  return (
    <TimecardSection title={t('timecards.history')} testID="timecard-history">
      {newestFirst.map((view) => (
        <VStack key={view.Event.Id} className="border-t border-outline-50 pt-2" testID={`timecard-event-${view.Event.Id}`}>
          <HStack space="sm" className="items-center">
            <Text size="sm" className="flex-1 font-medium text-typography-900">
              {view.Event.ToState !== null && view.Event.ToState !== undefined && view.Event.ToState !== view.Event.FromState
                ? `${t(timecardEventKey(view.Event.Kind))} · ${t(timecardStateKey(view.Event.ToState))}`
                : t(timecardEventKey(view.Event.Kind))}
            </Text>
            <Text size="xs" className="text-typography-500">
              {formatPunchTime(view.Event.CreatedOn, timeZone, i18n.language, true)}
            </Text>
          </HStack>
          {view.ActorName ? (
            <Text size="xs" className="text-typography-600">
              {view.ActorName}
            </Text>
          ) : null}
          {view.Reason ? (
            <Text size="xs" className="text-typography-700" testID={`timecard-event-reason-${view.Event.Id}`}>
              {view.Reason}
            </Text>
          ) : null}
        </VStack>
      ))}
    </TimecardSection>
  );
};
