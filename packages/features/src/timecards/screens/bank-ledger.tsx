import { useTimecardsStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useProtectedReveal } from '@resgrid/features/data-protection';
import { useTranslation } from '@resgrid/i18n';
import { AccrualBankKind } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, HStack, Loading, RefreshFailedNotice, ScreenHeader, Text, useThemeColors, View, VStack, ZeroState } from '@resgrid/ui';
import { useLocalSearchParams } from 'expo-router';
import { Lock, Wallet } from 'lucide-react-native';
import React, { useCallback, useEffect } from 'react';
import { StyleSheet } from 'react-native';

import { TimecardScroll } from '../components/timecard-scroll';
import { TimecardSection } from '../components/timecard-sections';
import { TimecardsAccessBanner, TimecardsGate } from '../components/timecards-gate';
import { accrualBankKindKey, accrualEntryKindKey, formatHours, formatLocalDate } from '../lib/timecard-format';
import { readTimecardParam, timecardRoutes } from '../routes';

export interface BankLedgerScreenProps {
  /** Defaults to the `id` route param (`/timecards/bank/[id]`). */
  bankId?: string;
}

function BankLedgerContent({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const locale = i18n.language;
  const ledger = useTimecardsStore((state) => state.ledgersByBank[id] ?? null);
  const isLoading = useTimecardsStore((state) => state.loading.ledger === true);
  const loadFailed = useTimecardsStore((state) => (state.errors.ledger ?? null) !== null);

  const load = useCallback(async () => {
    await useTimecardsStore.getState().fetchLedger(id, { bypassCache: true });
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Reasons arrive only on a request carrying the grant: unlocking reads the ledger again.
  const { reveal, isRequesting } = useProtectedReveal(() => void load());
  const balance = ledger?.Balances.find((row) => row.BankId === id) ?? null;
  const title = ledger?.Bank?.Name || balance?.BankName || t('timecards.bank');

  if (!ledger) {
    return (
      <View style={styles.fill} className="bg-background-0">
        <ScreenHeader title={t('timecards.bank')} onBack={() => goBackOr(timecardRoutes.list())} />
        {isLoading || !loadFailed ? <Loading testID="timecard-bank-loading" /> : <ZeroState isError icon={Wallet} heading={t('timecards.balances_load_failed')} onRetry={load} testID="timecard-bank-failed" />}
      </View>
    );
  }

  // Newest first, as a statement reads.
  const entries = [...ledger.Entries].reverse();

  return (
    <View style={styles.fill} className="bg-background-50" testID="timecard-bank-screen">
      <ScreenHeader title={title} onBack={() => goBackOr(timecardRoutes.list())} testID="timecard-bank-header" />
      <TimecardsAccessBanner />
      <TimecardScroll onRefresh={load} testID="timecard-bank-scroll">
        <VStack space="md">
          {loadFailed && !isLoading ? <RefreshFailedNotice message={t('timecards.balances_load_failed')} onRetry={load} testID="timecard-bank-refresh-failed" /> : null}
          <VStack space="xs" testID="timecard-bank-balance">
            <Text size="sm" className="text-typography-500">
              {t(accrualBankKindKey(ledger.Bank?.Kind ?? balance?.Kind ?? AccrualBankKind.Custom))}
            </Text>
            <Text className="text-2xl font-bold text-typography-900">{t('timecards.hours_value', { hours: formatHours(balance?.Hours ?? 0, locale) })}</Text>
            {balance?.MaxBalanceHours ? (
              <Text size="sm" className="text-typography-600">
                {t('timecards.bank_max', { hours: formatHours(balance.MaxBalanceHours, locale) })}
              </Text>
            ) : null}
          </VStack>

          {ledger.Withheld ? (
            <HStack space="sm" className="items-center rounded-xl border border-outline-200 bg-background-0 p-3" testID="timecard-bank-protected">
              <View>
                <Lock size={18} color={colors.textMuted} />
              </View>
              <Text size="sm" className="flex-1 text-typography-700">
                {t('timecards.protected_prompt')}
              </Text>
              <Button size="sm" className="min-h-[44px]" onPress={() => void reveal()} isDisabled={isRequesting} accessibilityLabel={t('timecards.unlock')} testID="timecard-bank-unlock">
                {isRequesting ? <ButtonSpinner /> : null}
                <ButtonText>{t('timecards.unlock')}</ButtonText>
              </Button>
            </HStack>
          ) : null}

          <TimecardSection title={t('timecards.ledger')} testID="timecard-bank-ledger">
            {entries.length === 0 ? (
              <Text size="sm" className="text-typography-500" testID="timecard-bank-empty">
                {t('timecards.no_ledger')}
              </Text>
            ) : null}
            {entries.map((view) => (
              <VStack key={view.Entry.Id} className="border-t border-outline-50 pt-2" testID={`timecard-bank-entry-${view.Entry.Id}`}>
                <HStack space="sm" className="items-center">
                  <VStack className="flex-1">
                    <Text size="sm" className="font-medium text-typography-900">
                      {t(accrualEntryKindKey(view.Entry.Kind))}
                    </Text>
                    <Text size="xs" className="text-typography-500">
                      {formatLocalDate(view.Entry.EffectiveOn, locale, { month: 'short', day: 'numeric', year: 'numeric' })}
                    </Text>
                  </VStack>
                  <VStack className="items-end">
                    <Text size="sm" className={view.Entry.Hours < 0 ? 'font-semibold text-error-600' : 'font-semibold text-success-700'}>
                      {`${view.Entry.Hours > 0 ? '+' : ''}${formatHours(view.Entry.Hours, locale)}`}
                    </Text>
                    <Text size="xs" className="text-typography-500">
                      {t('timecards.running_balance', { hours: formatHours(view.RunningBalance, locale) })}
                    </Text>
                  </VStack>
                </HStack>
                {view.Reason ? (
                  <Text size="xs" className="text-typography-700" testID={`timecard-bank-reason-${view.Entry.Id}`}>
                    {view.Reason}
                  </Text>
                ) : null}
              </VStack>
            ))}
          </TimecardSection>
        </VStack>
      </TimecardScroll>
    </View>
  );
}

/** One of the member's leave or comp-time banks (Workforce Pro SM7; `/timecards/bank/[id]`): the balance and its ledger, newest first. */
export default function BankLedgerScreen({ bankId }: BankLedgerScreenProps) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = bankId ?? readTimecardParam(params.id);

  return (
    <TimecardsGate>
      {id ? (
        <BankLedgerContent id={id} />
      ) : (
        <View style={styles.fill} className="bg-background-0">
          <ScreenHeader title={t('timecards.bank')} onBack={() => goBackOr(timecardRoutes.list())} />
          <ZeroState isError icon={Wallet} heading={t('timecards.errors.BankNotFound')} testID="timecard-bank-invalid" />
        </View>
      )}
    </TimecardsGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
