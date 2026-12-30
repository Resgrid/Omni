import type { PunchCorrection } from '@resgrid/data';
import { type ChipOption, OptionChips } from '@resgrid/features/calls';
import { useTranslation } from '@resgrid/i18n';
import { TIME_PAY_TEXT_MAX_LENGTH, TimePunchKind, type WorkforceTimePunch } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, CustomBottomSheet, DateTimeField, HStack, ScrollView, Text, Textarea, TextareaInput, View, VStack } from '@resgrid/ui';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { formatPunchTime, punchWallClock, toLocalDateTime } from '../lib/timecard-format';

/** Add a missed punch, replace a wrong one, or void one that should not count. */
export type PunchCorrectionKind = 'add' | 'replace' | 'void';

export interface PunchCorrectionTarget {
  kind: PunchCorrectionKind;
  /** The punch replaced or voided; null when adding. */
  punch: WorkforceTimePunch | null;
}

export interface PunchCorrectionSheetProps {
  /** What to correct; null keeps the sheet closed. */
  target: PunchCorrectionTarget | null;
  /** The member whose punches these are. */
  userId: string;
  /** A missed punch starts on this department-local date (the card's period). */
  defaultDate: string;
  timeZone: string | null;
  busy: boolean;
  /** Why the last try was refused; null when none. */
  error: string | null;
  onConfirm: (correction: PunchCorrection) => void;
  onClose: () => void;
}

const TITLES: Record<PunchCorrectionKind, string> = {
  add: 'timecards.punches.add_title',
  replace: 'timecards.punches.replace_title',
  void: 'timecards.punches.void_title',
};

/**
 * A supervisor's punch correction (Core records it as a Supervisor punch, with the reason, and never changes the original): the kind and
 * department-local time of a missed or replacing punch, or a void.
 */
export const PunchCorrectionSheet: React.FC<PunchCorrectionSheetProps> = ({ target, userId, defaultDate, timeZone, busy, error, onConfirm, onClose }) => {
  const { t, i18n } = useTranslation();
  const [kind, setKind] = useState<number>(TimePunchKind.In);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [reason, setReason] = useState('');
  const voiding = target?.kind === 'void';
  const missing = reason.trim() === '' || (!voiding && (date === '' || time === ''));

  // Every opening starts from the punch corrected (or the period's day for a missed punch) and an empty reason.
  useEffect(() => {
    if (!target) return;
    const wall = punchWallClock(target.punch?.PunchedOn, timeZone);

    setKind(target.punch?.Kind ?? TimePunchKind.In);
    setDate(wall?.date ?? defaultDate);
    setTime(wall?.time ?? '');
    setReason('');
  }, [target, timeZone, defaultDate]);

  const kindOptions: ChipOption<number>[] = useMemo(
    () => [
      { value: TimePunchKind.In, label: t('timecards.punches.in') },
      { value: TimePunchKind.Out, label: t('timecards.punches.out') },
    ],
    [t]
  );

  const confirm = () => {
    if (!target || missing || busy) return;

    if (voiding && target.punch) {
      onConfirm({ userId, kind: target.punch.Kind, void: true, replacesPunchId: target.punch.Id, reason });

      return;
    }

    onConfirm({ userId, kind, punchedOnLocal: toLocalDateTime(date, time), replacesPunchId: target.punch?.Id ?? null, reason });
  };

  return (
    <CustomBottomSheet isOpen={target !== null} onClose={onClose} snapPoints={[75]} testID="timecard-punch-sheet">
      {target ? (
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <VStack space="md">
            <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header">
              {t(TITLES[target.kind])}
            </Text>
            {target.punch ? (
              <Text size="sm" className="font-medium text-typography-800" testID="timecard-punch-subject">
                {`${target.punch.Kind === TimePunchKind.Out ? t('timecards.punches.out') : t('timecards.punches.in')} · ${formatPunchTime(target.punch.PunchedOn, timeZone, i18n.language, true)}`}
              </Text>
            ) : null}
            {voiding ? null : (
              <>
                <VStack space="xs">
                  <Text size="sm" className="font-medium text-typography-700">
                    {t('timecards.punches.kind')}
                  </Text>
                  <OptionChips options={kindOptions} selected={[kind]} onToggle={setKind} accessibilityLabel={t('timecards.punches.kind')} testID="timecard-punch-kind" />
                </VStack>
                <HStack space="sm">
                  <View style={styles.half}>
                    <DateTimeField mode="date" label={t('timecards.punches.date')} value={date} onChange={setDate} clearable={false} timeZone={timeZone} testID="timecard-punch-date" />
                  </View>
                  <View style={styles.half}>
                    <DateTimeField mode="time" label={t('timecards.punches.time')} value={time} onChange={setTime} clearable={false} testID="timecard-punch-time" />
                  </View>
                </HStack>
              </>
            )}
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
                  testID="timecard-punch-reason"
                />
              </Textarea>
            </VStack>
            {error ? (
              <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="timecard-punch-error">
                {error}
              </Text>
            ) : null}
            <HStack space="sm" className="mt-2">
              <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={onClose} isDisabled={busy} testID="timecard-punch-back">
                <ButtonText>{t('timecards.back')}</ButtonText>
              </Button>
              <Button
                action={voiding ? 'negative' : 'primary'}
                className="min-h-[44px] flex-1"
                onPress={confirm}
                isDisabled={busy || missing}
                accessibilityState={{ disabled: busy || missing, busy }}
                testID="timecard-punch-confirm"
              >
                {busy ? <ButtonSpinner /> : null}
                <ButtonText>{voiding ? t('timecards.punches.void') : t('timecards.save')}</ButtonText>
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
  half: { flex: 1 },
});
