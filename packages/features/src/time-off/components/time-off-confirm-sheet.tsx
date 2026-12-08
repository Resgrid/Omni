import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonSpinner, ButtonText, CustomBottomSheet, HStack, Text, Textarea, TextareaInput, VStack } from '@resgrid/ui';
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import type { TimeOffActionKind } from '../hooks/use-time-off-action';
import { timeOffActionKey } from './time-off-row';

interface ConfirmCopy {
  title: string;
  body?: string;
  tone: 'primary' | 'positive' | 'negative';
  /** A private note goes with it (Withdraw, Cancel, Approve, Deny); End early takes none. */
  withNote: boolean;
}

const COPY: Record<TimeOffActionKind, ConfirmCopy> = {
  withdraw: { title: 'time_off.confirm.withdraw_title', body: 'time_off.confirm.withdraw_body', tone: 'negative', withNote: true },
  cancel: { title: 'time_off.confirm.cancel_title', body: 'time_off.confirm.cancel_body', tone: 'negative', withNote: true },
  end_early: { title: 'time_off.confirm.end_early_title', body: 'time_off.confirm.end_early_body', tone: 'primary', withNote: false },
  approve: { title: 'time_off.confirm.approve_title', tone: 'positive', withNote: true },
  deny: { title: 'time_off.confirm.deny_title', tone: 'negative', withNote: true },
};

export interface TimeOffConfirmSheetProps {
  /** The action to confirm; null keeps the sheet closed. */
  action: TimeOffActionKind | null;
  /** What it is about (the member and dates). */
  subject: string;
  /** Deciding is outside the member's approvers: the decision is audited (DecidesOutsideChain). */
  outsideChain?: boolean;
  busy: boolean;
  onConfirm: (note: string) => void;
  onClose: () => void;
}

/** Confirms a withdraw, cancel, end early, approve or deny, with the private note those take. */
export const TimeOffConfirmSheet: React.FC<TimeOffConfirmSheetProps> = ({ action, subject, outsideChain = false, busy, onConfirm, onClose }) => {
  const { t } = useTranslation();
  const [note, setNote] = useState('');
  const copy = action ? COPY[action] : null;
  const deciding = action === 'approve' || action === 'deny';

  // Every opening starts with an empty note: one written for a request is never sent with the next.
  useEffect(() => {
    setNote('');
  }, [action]);

  return (
    <CustomBottomSheet isOpen={action !== null} onClose={onClose} snapPoints={[60]} testID="time-off-confirm-sheet">
      {action && copy ? (
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <VStack space="md">
            <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header">
              {t(copy.title)}
            </Text>
            <Text size="sm" className="font-medium text-typography-800">
              {subject}
            </Text>
            {copy.body ? (
              <Text size="sm" className="text-typography-600">
                {t(copy.body)}
              </Text>
            ) : null}
            {deciding && outsideChain ? (
              <Text size="sm" className="text-warning-700" accessibilityRole="alert" testID="time-off-confirm-outside-chain">
                {t('time_off.detail.outside_chain_warning')}
              </Text>
            ) : null}
            {copy.withNote ? (
              <VStack space="xs">
                <Text size="sm" className="font-medium text-typography-700">
                  {t('time_off.confirm.note_label')}
                </Text>
                <Textarea size="md">
                  <TextareaInput value={note} onChangeText={setNote} placeholder={t('time_off.confirm.note_hint')} accessibilityLabel={t('time_off.confirm.note_label')} maxLength={2000} testID="time-off-confirm-note" />
                </Textarea>
              </VStack>
            ) : null}
            <HStack space="sm" className="mt-2">
              <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={onClose} isDisabled={busy} testID="time-off-confirm-back">
                <ButtonText>{t('time_off.confirm.back')}</ButtonText>
              </Button>
              <Button action={copy.tone} className="min-h-[44px] flex-1" onPress={() => onConfirm(note)} isDisabled={busy} accessibilityState={{ disabled: busy, busy }} testID="time-off-confirm">
                {busy ? <ButtonSpinner /> : null}
                <ButtonText>{t(timeOffActionKey(action))}</ButtonText>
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
