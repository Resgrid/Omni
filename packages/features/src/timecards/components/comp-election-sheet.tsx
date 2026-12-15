import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonSpinner, ButtonText, CustomBottomSheet, HStack, Input, InputField, ScrollView, Text, VStack } from '@resgrid/ui';
import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

import { formatHours, parseHoursText } from '../lib/timecard-format';

export interface CompElectionSheetProps {
  isOpen: boolean;
  /** The hours elected now. */
  current: number;
  /** The most the card's overtime allows. */
  max: number;
  busy: boolean;
  /** Why the last try was refused; null when none. */
  error: string | null;
  onConfirm: (hours: number) => void;
  onClose: () => void;
}

/** How many overtime hours the member takes as comp time instead of pay (0 takes it all as pay). */
export const CompElectionSheet: React.FC<CompElectionSheetProps> = ({ isOpen, current, max, busy, error, onConfirm, onClose }) => {
  const { t, i18n } = useTranslation();
  const [text, setText] = useState('');
  const hours = parseHoursText(text);
  const problem = text.trim() === '' ? null : hours === null ? 'timecards.comp.invalid' : hours > max ? 'timecards.comp.too_many' : null;
  const canSave = hours !== null && problem === null && !busy;

  useEffect(() => {
    if (isOpen) setText(current > 0 ? String(current) : '');
  }, [isOpen, current]);

  return (
    <CustomBottomSheet isOpen={isOpen} onClose={onClose} snapPoints={[55]} testID="timecard-comp-sheet">
      {isOpen ? (
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <VStack space="md">
            <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header">
              {t('timecards.comp.title')}
            </Text>
            <Text size="sm" className="text-typography-600">
              {t('timecards.comp.body', { max: formatHours(max, i18n.language) })}
            </Text>
            <VStack space="xs">
              <Text size="sm" className="font-medium text-typography-700">
                {t('timecards.comp.hours')}
              </Text>
              <Input>
                <InputField value={text} onChangeText={setText} keyboardType="decimal-pad" accessibilityLabel={t('timecards.comp.hours')} placeholder="0" testID="timecard-comp-hours" />
              </Input>
              {problem ? (
                <Text size="sm" className="text-error-600" testID="timecard-comp-problem">
                  {t(problem, { max: formatHours(max, i18n.language) })}
                </Text>
              ) : null}
            </VStack>
            {error ? (
              <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="timecard-comp-error">
                {error}
              </Text>
            ) : null}
            <HStack space="sm" className="mt-2">
              <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={onClose} isDisabled={busy} testID="timecard-comp-back">
                <ButtonText>{t('timecards.back')}</ButtonText>
              </Button>
              <Button className="min-h-[44px] flex-1" onPress={() => (hours === null ? undefined : onConfirm(hours))} isDisabled={!canSave} accessibilityState={{ disabled: !canSave, busy }} testID="timecard-comp-save">
                {busy ? <ButtonSpinner /> : null}
                <ButtonText>{t('timecards.save')}</ButtonText>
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
