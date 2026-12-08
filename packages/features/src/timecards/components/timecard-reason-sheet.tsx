import { useTranslation } from '@resgrid/i18n';
import { TIME_PAY_TEXT_MAX_LENGTH } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, CustomBottomSheet, HStack, ScrollView, Text, Textarea, TextareaInput, VStack } from '@resgrid/ui';
import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

/** Whether the action takes a reason: none (sign and submit, approve), or one it cannot go without (return, override, take a line off). */
export type TimecardReasonMode = 'none' | 'required';

export interface TimecardReasonRequest {
  title: string;
  /** What it is about (the member and period, the finding, the line). */
  subject?: string;
  /** What happens (sign and submit: the card goes to the supervisor and can no longer be changed). */
  body?: string;
  confirmLabel: string;
  tone: 'primary' | 'positive' | 'negative';
  reason: TimecardReasonMode;
}

export interface TimecardReasonSheetProps {
  /** The action to confirm; null keeps the sheet closed. */
  request: TimecardReasonRequest | null;
  busy: boolean;
  /** Why the last try was refused (shown under the reason); null when none. */
  error: string | null;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}

/** Confirms a timecard action, with the reason Core requires for a return, an override or taking a line off. */
export const TimecardReasonSheet: React.FC<TimecardReasonSheetProps> = ({ request, busy, error, onConfirm, onClose }) => {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const needsReason = request?.reason === 'required';
  const missing = needsReason && reason.trim() === '';

  // Every opening starts with an empty reason: one written for a card is never sent with the next.
  useEffect(() => {
    setReason('');
  }, [request]);

  return (
    <CustomBottomSheet isOpen={request !== null} onClose={onClose} snapPoints={[60]} testID="timecard-reason-sheet">
      {request ? (
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <VStack space="md">
            <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header">
              {request.title}
            </Text>
            {request.subject ? (
              <Text size="sm" className="font-medium text-typography-800" testID="timecard-reason-subject">
                {request.subject}
              </Text>
            ) : null}
            {request.body ? (
              <Text size="sm" className="text-typography-600">
                {request.body}
              </Text>
            ) : null}
            {needsReason ? (
              <VStack space="xs">
                <Text size="sm" className="font-medium text-typography-700">
                  {t('timecards.reason_label')}
                </Text>
                <Textarea size="md">
                  <TextareaInput
                    value={reason}
                    onChangeText={setReason}
                    placeholder={t('timecards.reason_hint')}
                    accessibilityLabel={t('timecards.reason_label')}
                    maxLength={TIME_PAY_TEXT_MAX_LENGTH}
                    testID="timecard-reason-input"
                  />
                </Textarea>
              </VStack>
            ) : null}
            {error ? (
              <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="timecard-reason-error">
                {error}
              </Text>
            ) : null}
            <HStack space="sm" className="mt-2">
              <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={onClose} isDisabled={busy} testID="timecard-reason-back">
                <ButtonText>{t('timecards.back')}</ButtonText>
              </Button>
              <Button
                action={request.tone}
                className="min-h-[44px] flex-1"
                onPress={() => onConfirm(reason.trim())}
                isDisabled={busy || missing}
                accessibilityState={{ disabled: busy || missing, busy }}
                testID="timecard-reason-confirm"
              >
                {busy ? <ButtonSpinner /> : null}
                <ButtonText>{request.confirmLabel}</ButtonText>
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
