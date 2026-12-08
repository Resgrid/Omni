import { useTranslation } from '@resgrid/i18n';
import type { TradeLedgerDebt } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, CustomBottomSheet, HStack, Input, InputField, ScrollView, Switch, Text, VStack } from '@resgrid/ui';
import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

import { formatLedgerDate, formatLedgerHours, parseLedgerHours } from '../lib/trade-ledger-format';
import { debtSubject } from './ledger-parts';

export interface ForgiveSheetProps {
  /** The debt to forgive; null keeps the sheet closed. */
  debt: TradeLedgerDebt | null;
  /** Whose side the debt is told from (null: both names). */
  viewerUserId: string | null;
  busy: boolean;
  /** Why the last try was refused; null when none. */
  error: string | null;
  /** Null forgives every hour still owed. */
  onConfirm: (hours: number | null) => void;
  onClose: () => void;
}

/** Forgives hours still owed on a debt: all of them, or the hours typed (no more than are still owed). */
export const ForgiveSheet: React.FC<ForgiveSheetProps> = ({ debt, viewerUserId, busy, error, onConfirm, onClose }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const [all, setAll] = useState(true);
  const [hoursText, setHoursText] = useState('');
  const remaining = debt?.RemainingHours ?? 0;
  const typed = parseLedgerHours(hoursText);
  const invalid = !all && (typed === null || typed > remaining);

  // Every opening starts from forgiving everything still owed.
  useEffect(() => {
    setAll(true);
    setHoursText('');
  }, [debt]);

  const day = debt ? formatLedgerDate(debt.Entry.WorkDate, locale) : '';

  return (
    <CustomBottomSheet isOpen={debt !== null} onClose={onClose} snapPoints={[60]} testID="trade-ledger-forgive-sheet">
      {debt ? (
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <VStack space="md">
            <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header">
              {t('trade_ledger.forgive_title')}
            </Text>
            <Text size="sm" className="font-medium text-typography-800" testID="trade-ledger-forgive-subject">
              {[debtSubject(t, debt.Entry, viewerUserId), day].filter(Boolean).join(' · ')}
            </Text>
            <Text size="sm" className="text-typography-600">
              {t('trade_ledger.forgive_body', { hours: formatLedgerHours(remaining, locale) })}
            </Text>
            <HStack space="sm" className="min-h-[44px] items-center">
              <Text size="sm" className="flex-1 text-typography-800">
                {t('trade_ledger.forgive_all', { hours: formatLedgerHours(remaining, locale) })}
              </Text>
              <Switch value={all} onValueChange={setAll} accessibilityLabel={t('trade_ledger.forgive_all_label')} aria-label={t('trade_ledger.forgive_all_label')} testID="trade-ledger-forgive-all" />
            </HStack>
            {all ? null : (
              <VStack space="xs">
                <Text size="sm" className="font-medium text-typography-700">
                  {t('trade_ledger.forgive_hours')}
                </Text>
                <Input>
                  <InputField value={hoursText} onChangeText={setHoursText} keyboardType="decimal-pad" accessibilityLabel={t('trade_ledger.forgive_hours')} placeholder="0" testID="trade-ledger-forgive-hours" />
                </Input>
                {hoursText !== '' && invalid ? (
                  <Text size="xs" className="text-error-600" testID="trade-ledger-forgive-hours-invalid">
                    {t('trade_ledger.forgive_hours_invalid', { hours: formatLedgerHours(remaining, locale) })}
                  </Text>
                ) : null}
              </VStack>
            )}
            {error ? (
              <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="trade-ledger-forgive-error">
                {error}
              </Text>
            ) : null}
            <HStack space="sm" className="mt-2">
              <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={onClose} isDisabled={busy} testID="trade-ledger-forgive-back">
                <ButtonText>{t('trade_ledger.back')}</ButtonText>
              </Button>
              <Button
                className="min-h-[44px] flex-1"
                onPress={() => onConfirm(all ? null : typed)}
                isDisabled={busy || invalid}
                accessibilityState={{ disabled: busy || invalid, busy }}
                testID="trade-ledger-forgive-confirm"
              >
                {busy ? <ButtonSpinner /> : null}
                <ButtonText>{t('trade_ledger.forgive')}</ButtonText>
              </Button>
            </HStack>
          </VStack>
        </ScrollView>
      ) : null}
    </CustomBottomSheet>
  );
};

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  content: { padding: 16, paddingBottom: 32 },
});
