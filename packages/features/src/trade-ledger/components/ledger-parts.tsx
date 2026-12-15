import { useTranslation } from '@resgrid/i18n';
import { type MemberTradeLedger, type TradeLedgerBalance, type TradeLedgerDebt, type TradeLedgerEntry, TradeLedgerEntryKind, type TradeRules } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonText, HStack, RefreshControl, ScrollView, Text, usePullToRefresh, VStack } from '@resgrid/ui';
import React from 'react';
import { StyleSheet } from 'react-native';

import { adjustmentReasonKey, debtStateAction, debtStateKey, entryKindKey, formatLedgerDate, formatLedgerHours, tradeRuleLines } from '../lib/trade-ledger-format';

type Translate = (key: string, options?: Record<string, string | number>) => string;

export interface LedgerScrollProps {
  onRefresh: () => Promise<void>;
  children: React.ReactNode;
  testID: string;
}

/** A trade ledger tab's scrolling body with pull to refresh. */
export const LedgerScroll: React.FC<LedgerScrollProps> = ({ onRefresh, children, testID }) => {
  const pull = usePullToRefresh(onRefresh);

  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />} testID={testID}>
      <VStack space="md">{children}</VStack>
    </ScrollView>
  );
};

export interface LedgerSectionProps {
  title: string;
  children: React.ReactNode;
  testID: string;
}

export const LedgerSection: React.FC<LedgerSectionProps> = ({ title, children, testID }) => (
  <VStack space="sm" className="rounded-xl border border-outline-100 bg-background-0 p-3" testID={testID}>
    <Text className="font-semibold text-typography-900" accessibilityRole="header">
      {title}
    </Text>
    {children}
  </VStack>
);

interface FigureProps {
  label: string;
  value: string;
  tone?: 'default' | 'error';
  testID: string;
}

const Figure: React.FC<FigureProps> = ({ label, value, tone = 'default', testID }) => (
  <VStack className="flex-1" testID={testID}>
    <Text size="xs" className="text-typography-500">
      {label}
    </Text>
    <Text className={tone === 'error' ? 'font-semibold text-error-600' : 'font-semibold text-typography-900'}>{value}</Text>
  </VStack>
);

/** Who owes whom on a debt, from the viewer's side ("You owe Sam", "Sam owes you"), or both names when the viewer is neither. */
export const debtSubject = (t: Translate, entry: TradeLedgerEntry, viewerUserId: string | null): string => {
  const by = entry.OwedByName || t('trade_ledger.member');
  const to = entry.OwedToName || t('trade_ledger.member');

  if (viewerUserId && entry.OwedByUserId === viewerUserId) return t('trade_ledger.debt.you_owe', { name: to });

  if (viewerUserId && entry.OwedToUserId === viewerUserId) return t('trade_ledger.debt.owes_you', { name: by });

  return t('trade_ledger.debt.owes', { by, to });
};

export interface LedgerTotalsProps {
  ledger: Pick<MemberTradeLedger, 'HoursOwed' | 'HoursOwedToMember' | 'OverdueHours'>;
  /** The member's own ledger ("You owe"), or a member's as a manager reads it ("Owes"). */
  own: boolean;
}

export const LedgerTotals: React.FC<LedgerTotalsProps> = ({ ledger, own }) => {
  const { t, i18n } = useTranslation();
  const hours = (value: number) => t('trade_ledger.hours_value', { hours: formatLedgerHours(value, i18n.language) });

  return (
    <HStack space="sm" className="rounded-xl border border-outline-100 bg-background-0 p-3" testID="trade-ledger-totals">
      <Figure label={t(own ? 'trade_ledger.totals.you_owe' : 'trade_ledger.totals.owes')} value={hours(ledger.HoursOwed)} testID="trade-ledger-total-owes" />
      <Figure label={t(own ? 'trade_ledger.totals.owed_to_you' : 'trade_ledger.totals.is_owed')} value={hours(ledger.HoursOwedToMember)} testID="trade-ledger-total-owed" />
      <Figure label={t('trade_ledger.totals.overdue')} value={hours(ledger.OverdueHours)} tone={ledger.OverdueHours > 0 ? 'error' : 'default'} testID="trade-ledger-total-overdue" />
    </HStack>
  );
};

export interface DebtRowProps {
  debt: TradeLedgerDebt;
  /** Whose side the row is told from (null: both names). */
  viewerUserId: string | null;
  /** Forgive what is still owed; offered only when the server says the viewer may (`CanForgive`). */
  onForgive?: (debt: TradeLedgerDebt) => void;
}

/** A debt: who owes whom for which shift, the hours still owed of the hours worked, where it stands and when it is due. */
export const DebtRow: React.FC<DebtRowProps> = ({ debt, viewerUserId, onForgive }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const entry = debt.Entry;
  const reason = adjustmentReasonKey(entry.ReasonCode);
  const day = formatLedgerDate(entry.WorkDate, locale);
  const what = entry.Kind === TradeLedgerEntryKind.Adjusted ? [t(entryKindKey(entry.Kind)), reason ? t(reason) : ''].filter(Boolean).join(' · ') : day ? t('trade_ledger.debt.shift_on', { date: day }) : '';

  const due =
    debt.RemainingHours > 0 && debt.DaysOverdue > 0
      ? t('trade_ledger.debt.days_overdue', { count: debt.DaysOverdue })
      : debt.RemainingHours > 0 && entry.DueOn
        ? t('trade_ledger.debt.due', { date: formatLedgerDate(entry.DueOn, locale) })
        : '';

  const canForgive = onForgive !== undefined && debt.CanForgive && debt.RemainingHours > 0;

  return (
    <VStack space="xs" className="border-t border-outline-50 pt-2" testID={`trade-ledger-debt-${entry.EntryId}`}>
      <HStack space="sm" className="items-start">
        <VStack className="flex-1">
          <Text size="sm" className="font-medium text-typography-900">
            {debtSubject(t, entry, viewerUserId)}
          </Text>
          {what ? (
            <Text size="xs" className="text-typography-600">
              {what}
            </Text>
          ) : null}
        </VStack>
        <VStack className="items-end">
          <Text size="sm" className="font-semibold text-typography-900">
            {t('trade_ledger.hours_value', { hours: formatLedgerHours(debt.RemainingHours, locale) })}
          </Text>
          {debt.RemainingHours !== entry.Hours ? (
            <Text size="xs" className="text-typography-500">
              {t('trade_ledger.debt.of_hours', { hours: formatLedgerHours(entry.Hours, locale) })}
            </Text>
          ) : null}
        </VStack>
      </HStack>
      <HStack space="xs" className="flex-wrap items-center">
        <Badge action={debtStateAction(debt.State)} size="sm" testID={`trade-ledger-debt-state-${entry.EntryId}`}>
          <BadgeText>{t(debtStateKey(debt.State))}</BadgeText>
        </Badge>
        {due ? (
          <Text size="xs" className={debt.DaysOverdue > 0 ? 'text-error-600' : 'text-typography-600'}>
            {due}
          </Text>
        ) : null}
        {canForgive ? (
          <Button size="sm" variant="link" className="ml-auto min-h-[44px] px-2" onPress={() => onForgive(debt)} testID={`trade-ledger-forgive-${entry.EntryId}`}>
            <ButtonText>{t('trade_ledger.forgive')}</ButtonText>
          </Button>
        ) : null}
      </HStack>
    </VStack>
  );
};

export interface BalanceRowProps {
  balance: TradeLedgerBalance;
  own: boolean;
}

/** The member's standing with one other member: what each owes the other, overdue hours and every hour traded between them. */
export const BalanceRow: React.FC<BalanceRowProps> = ({ balance, own }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const hours = (value: number) => t('trade_ledger.hours_value', { hours: formatLedgerHours(value, locale) });

  const parts = [
    balance.Owes > 0 ? `${t(own ? 'trade_ledger.totals.you_owe' : 'trade_ledger.totals.owes')} ${hours(balance.Owes)}` : '',
    balance.IsOwed > 0 ? `${t(own ? 'trade_ledger.totals.owed_to_you' : 'trade_ledger.totals.is_owed')} ${hours(balance.IsOwed)}` : '',
  ].filter(Boolean);

  return (
    <HStack space="sm" className="min-h-[44px] items-center border-t border-outline-50 pt-2" testID={`trade-ledger-balance-${balance.OtherUserId}`}>
      <VStack className="flex-1">
        <Text size="sm" className="font-medium text-typography-900">
          {balance.OtherName || t('trade_ledger.member')}
        </Text>
        <Text size="xs" className="text-typography-600">
          {parts.length > 0 ? parts.join(' · ') : t('trade_ledger.balance.even')}
        </Text>
      </VStack>
      <VStack className="items-end">
        <Text size="xs" className="text-typography-500">
          {t('trade_ledger.balance.traded', { hours: formatLedgerHours(balance.TradedHours, locale) })}
        </Text>
        {balance.OverdueHours > 0 ? (
          <Text size="xs" className="text-error-600">
            {t('trade_ledger.balance.overdue', { hours: formatLedgerHours(balance.OverdueHours, locale) })}
          </Text>
        ) : null}
      </VStack>
    </HStack>
  );
};

export interface HistoryRowProps {
  entry: TradeLedgerEntry;
  viewerUserId: string | null;
}

/** One ledger row: a shift worked, a reversal, hours forgiven or an adjustment, with its date and hours. */
export const HistoryRow: React.FC<HistoryRowProps> = ({ entry, viewerUserId }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const reason = adjustmentReasonKey(entry.ReasonCode);
  const detail = [debtSubject(t, entry, viewerUserId), reason ? t(reason) : '', formatLedgerDate(entry.WorkDate, locale)].filter(Boolean).join(' · ');

  return (
    <HStack space="sm" className="min-h-[44px] items-center border-t border-outline-50 pt-2" testID={`trade-ledger-history-${entry.EntryId}`}>
      <VStack className="flex-1">
        <Text size="sm" className="font-medium text-typography-900">
          {t(entryKindKey(entry.Kind))}
        </Text>
        <Text size="xs" className="text-typography-600">
          {detail}
        </Text>
      </VStack>
      <Text size="sm" className="text-typography-900">
        {t('trade_ledger.hours_value', { hours: formatLedgerHours(entry.Hours, locale) })}
      </Text>
    </HStack>
  );
};

export interface TradeRulesSectionProps {
  rules: TradeRules | null | undefined;
}

/** The department's trade rules, read only (department admins change them on the website). */
export const TradeRulesSection: React.FC<TradeRulesSectionProps> = ({ rules }) => {
  const { t, i18n } = useTranslation();
  const lines = tradeRuleLines(t, rules, i18n.language);

  return lines.length > 0 ? (
    <LedgerSection title={t('trade_ledger.rules.title')} testID="trade-ledger-rules">
      {lines.map((line) => (
        <HStack key={line.key} space="sm" className="min-h-[32px] items-center" testID={`trade-ledger-rule-${line.key}`}>
          <Text size="sm" className="flex-1 text-typography-700">
            {line.label}
          </Text>
          <Text size="sm" className="font-medium text-typography-900">
            {line.value}
          </Text>
        </HStack>
      ))}
      <Text size="xs" className="text-typography-500">
        {t('trade_ledger.rules.on_web')}
      </Text>
    </LedgerSection>
  ) : null;
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1 },
});
