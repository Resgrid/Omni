import { parseApiUtcDate } from '@resgrid/core/utils/dates';
import { selectQueuedForLog, useShiftLogsStore } from '@resgrid/data';
import { ProtectedLabel } from '@resgrid/features/data-protection';
import { useTranslation } from '@resgrid/i18n';
import { SHIFT_LOG_ENTRY_MAX_LENGTH, type ShiftLogDetail } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonSpinner, ButtonText, DateTimeField, Pressable, showToast, Text, Textarea, TextareaInput, useThemeColors, View, VStack } from '@resgrid/ui';
import { Send } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { formatLogTime, shiftLogErrorCode, shiftLogErrorKey, sortEntriesByTime } from '../lib/shift-log-format';

export interface ShiftLogEntriesProps {
  detail: ShiftLogDetail;
  timeZone: string | null;
  /** The module is read only (lapsed): entries still show, nothing is added. */
  readOnly: boolean;
}

/**
 * A log's entries in time order (an entry's text withheld without the ADP grant shows the protected label), the entries still waiting
 * to send, and the add-entry form for a crew member: category, time in the department's zone (now when left empty) and text. An entry
 * goes through the encrypted outbox, so it saves offline; its time is fixed when written.
 */
export const ShiftLogEntries: React.FC<ShiftLogEntriesProps> = ({ detail, timeZone, readOnly }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const logId = detail.Log.Id;
  const queued = useShiftLogsStore(useShallow((state) => selectQueuedForLog(state, logId)));
  const allPending = useShiftLogsStore((state) => state.pendingEntries);
  const pending = useMemo(() => Object.entries(allPending).filter(([, entry]) => entry.logId === logId), [allPending, logId]);
  const [category, setCategory] = useState(detail.Categories[0]?.Key ?? '');
  const [time, setTime] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const entries = useMemo(() => sortEntriesByTime(detail.Entries ?? []), [detail.Entries]);
  const labelOf = (key: string | null | undefined): string => detail.Categories.find((option) => option.Key === key)?.Value ?? key ?? '';
  const canAdd = detail.Can.CanAddEntry && !readOnly;
  const rejected = queued.some((marker) => marker.state === 'rejected');

  const add = async () => {
    const trimmed = text.trim();

    if (!trimmed || busy) return;
    setBusy(true);
    setErrorCode(null);

    // What was sent: a draft typed while it was out is the member's next entry, and stays.
    const sentText = text;
    const sentTime = time;

    try {
      const at = time ? parseApiUtcDate(time) : null;
      const result = await useShiftLogsStore.getState().addEntry(logId, { text: trimmed, category: category || null, timeUtc: at ? at.toISOString() : null });

      if (result.outcome === 'rejected') {
        setErrorCode(shiftLogErrorCode(useShiftLogsStore.getState().actionError));

        return;
      }

      setText((current) => (current === sentText ? '' : current));
      setTime((current) => (current === sentTime ? '' : current));

      if (result.outcome === 'queued') showToast('info', t('shift_logs.entry_queued'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <VStack space="sm" className="rounded-xl border border-outline-200 bg-background-0 p-3" testID="shift-log-entries">
      <Text className="font-semibold text-typography-900" accessibilityRole="header">
        {t('shift_logs.entries')}
      </Text>
      {entries.length === 0 && pending.length === 0 ? <Text className="text-typography-500">{t('shift_logs.entries_none')}</Text> : null}
      {entries.map((entry) => (
        <VStack key={entry.RowKey} className="border-b border-outline-100 pb-2" testID={`shift-log-entry-${entry.RowKey}`}>
          <Text size="sm" className="text-typography-500">
            {[formatLogTime(entry.TimeUtc, timeZone, i18n.language), entry.CategoryLabel || labelOf(entry.Category), entry.AuthorName].filter(Boolean).join(' · ')}
          </Text>
          {entry.TextWithheld ? <ProtectedLabel size="sm" testID={`shift-log-entry-${entry.RowKey}-protected`} /> : <Text className="text-typography-800">{entry.Text ?? ''}</Text>}
        </VStack>
      ))}
      {pending.map(([id, entry]) => (
        <VStack key={id} className="border-b border-dashed border-outline-200 pb-2" testID={`shift-log-pending-${id}`}>
          <Text size="sm" className="text-typography-500">
            {[formatLogTime(entry.timeUtc, timeZone, i18n.language), labelOf(entry.category)].filter(Boolean).join(' · ')}
          </Text>
          <Text className="text-typography-800">{entry.text}</Text>
          <Badge action={queued.find((marker) => marker.id === id)?.state === 'rejected' ? 'error' : 'warning'} size="sm" className="self-start">
            <BadgeText>{queued.find((marker) => marker.id === id)?.state === 'rejected' ? t('shift_logs.not_sent') : t('shift_logs.waiting_to_send')}</BadgeText>
          </Badge>
        </VStack>
      ))}
      {rejected && pending.length === 0 ? (
        <Text size="sm" className="text-error-600" testID="shift-log-entries-rejected">
          {t('shift_logs.not_sent')}
        </Text>
      ) : null}

      {canAdd ? (
        <VStack space="sm" testID="shift-log-add-entry">
          {errorCode ? (
            <Text accessibilityRole="alert" className="text-error-600" testID="shift-log-entry-error">
              {t(shiftLogErrorKey(errorCode))}
            </Text>
          ) : null}
          {detail.Categories.length > 0 ? (
            <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={t('shift_logs.category')}>
              {detail.Categories.map((option) => {
                const selected = option.Key === category;

                return (
                  <Pressable
                    key={option.Key}
                    onPress={() => setCategory(option.Key)}
                    accessibilityRole="radio"
                    // A radio's state is `checked` (aria-checked on web); `selected` is not one a radio has.
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={option.Value}
                    className={`mb-2 mr-2 min-h-[44px] justify-center rounded-full border px-4 ${selected ? 'border-primary-600 bg-primary-100' : 'border-outline-300 bg-background-0'}`}
                    testID={`shift-log-category-${option.Key}`}
                  >
                    <Text className={selected ? 'font-semibold text-primary-800' : 'text-typography-700'}>{option.Value}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <DateTimeField mode="datetime" label={t('shift_logs.entry_time')} value={time} onChange={setTime} timeZone={timeZone} testID="shift-log-entry-time" />
          <Textarea>
            <TextareaInput
              value={text}
              onChangeText={setText}
              placeholder={t('shift_logs.entry_hint')}
              accessibilityLabel={t('shift_logs.entry_hint')}
              maxLength={SHIFT_LOG_ENTRY_MAX_LENGTH}
              testID="shift-log-entry-text"
            />
          </Textarea>
          <Button className="min-h-[44px] self-start" onPress={() => void add()} isDisabled={busy || !text.trim()} accessibilityLabel={t('shift_logs.add_entry')} testID="shift-log-entry-add">
            {busy ? (
              <ButtonSpinner />
            ) : (
              <View>
                <Send size={16} color={colors.textInverse} />
              </View>
            )}
            <ButtonText>{t('shift_logs.add_entry')}</ButtonText>
          </Button>
        </VStack>
      ) : null}
    </VStack>
  );
};

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
});
