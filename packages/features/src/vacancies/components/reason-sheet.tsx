import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonSpinner, ButtonText, CustomBottomSheet, HStack, Text, VStack } from '@resgrid/ui';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { labelOr, reasonCodeKey, VACANCY_REASONS } from '../lib/vacancy-format';
import { ShiftChoiceChips } from './choice-chips';

/** Stop the running callback, or cancel the vacancy. */
export type VacancyReasonAction = 'stop' | 'cancel';

const COPY: Record<VacancyReasonAction, { title: string; prompt: string; confirm: string }> = {
  stop: { title: 'vacancies.stop_title', prompt: 'vacancies.stop_prompt', confirm: 'vacancies.stop_campaign' },
  cancel: { title: 'vacancies.cancel_title', prompt: 'vacancies.cancel_prompt', confirm: 'vacancies.cancel_vacancy' },
};

export interface ReasonSheetProps {
  /** What is being confirmed; null keeps the sheet closed. */
  action: VacancyReasonAction | null;
  busy: boolean;
  onConfirm: (reasonCode: number) => void;
  onClose: () => void;
}

/** Confirms stopping a callback or cancelling a vacancy, with the reason Core records for it (it refuses none). */
export const ReasonSheet: React.FC<ReasonSheetProps> = ({ action, busy, onConfirm, onClose }) => {
  const { t } = useTranslation();
  const [reason, setReason] = useState<number | null>(null);
  const options = useMemo(() => VACANCY_REASONS.map((code) => ({ value: String(code), label: labelOr(t, reasonCodeKey(code)) })), [t]);
  const copy = action ? COPY[action] : null;

  // Every opening starts without a reason: one chosen for a stop is never sent with a cancel.
  useEffect(() => {
    setReason(null);
  }, [action]);

  return (
    <CustomBottomSheet isOpen={action !== null} onClose={busy ? () => undefined : onClose} snapPoints={[70]} testID="vacancies-reason-sheet">
      {copy ? (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          <VStack space="md">
            <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header">
              {t(copy.title)}
            </Text>
            <Text size="sm" className="text-typography-700">
              {t(copy.prompt)}
            </Text>
            <Text size="sm" className="font-medium text-typography-700">
              {t('vacancies.choose_reason')}
            </Text>
            <ShiftChoiceChips
              options={options}
              selected={reason === null ? [] : [String(reason)]}
              onToggle={(value) => setReason(Number(value))}
              isDisabled={busy}
              accessibilityLabel={t('vacancies.choose_reason')}
              testID="vacancies-reason"
            />
            <HStack space="sm">
              <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={onClose} isDisabled={busy} testID="vacancies-reason-back">
                <ButtonText>{t('vacancies.back')}</ButtonText>
              </Button>
              <Button
                action="negative"
                className="min-h-[44px] flex-1"
                onPress={() => (reason === null ? undefined : onConfirm(reason))}
                isDisabled={busy || reason === null}
                accessibilityState={{ disabled: busy || reason === null, busy }}
                testID="vacancies-reason-confirm"
              >
                {busy ? <ButtonSpinner /> : null}
                <ButtonText>{t(copy.confirm)}</ButtonText>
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
