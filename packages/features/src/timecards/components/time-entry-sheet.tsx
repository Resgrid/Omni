import { type ChipOption, OptionChips } from '@resgrid/features/calls';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { PayCodeBasis, TIME_ENTRY_MAX_HOURS, TIME_PAY_TEXT_MAX_LENGTH, TimeEntrySource, type WorkforceTimecardDetailView, type WorkforceTimeEntryInput, type WorkforceTimeEntryView } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, CustomBottomSheet, DateTimeField, HStack, Input, InputField, ScrollView, Switch, Text, Textarea, TextareaInput, View, VStack } from '@resgrid/ui';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { builtEntryHintKey, formatHours, formatLocalDate, isInPeriod, isManualEntry, lineWindow, localDateOf, localTimeOf, parseHoursText, timeEntrySourceKey } from '../lib/timecard-format';

/** The kinds of line a member adds from the app (Core also takes Manual, offered only to keep an existing Manual line's kind). */
const ADDABLE_SOURCES: readonly number[] = [TimeEntrySource.Callback, TimeEntrySource.Holdover, TimeEntrySource.Stipend, TimeEntrySource.Training, TimeEntrySource.CallResponse, TimeEntrySource.Adjustment];

/** No pay code: the line pays as its kind's default. */
const DEFAULT_PAY_CODE = '';

export interface TimeEntrySheetProps {
  isOpen: boolean;
  detail: WorkforceTimecardDetailView;
  /** The line to change; null adds a line. */
  entry: WorkforceTimeEntryView | null;
  busy: boolean;
  /** Why the last try was refused; null when none. */
  error: string | null;
  onSave: (input: WorkforceTimeEntryInput) => void;
  onClose: () => void;
}

/** Units typed for a flat pay code (a stipend count), or null when it is not a number above 0 and at most 1000. */
const parseUnitsText = (text: string): number | null => {
  const value = parseHoursText(text);

  return value !== null && value > 0 && value <= 1000 ? value : null;
};

/** The line form as typed, for its check. */
interface EntryFormState {
  date: string;
  inPeriod: boolean;
  useTimes: boolean;
  windowHours: number | null;
  hours: number | null;
  flat: boolean;
  units: number | null;
  source: number;
}

/** What is wrong with the form, as a translation key; null when it can be saved. */
const formProblem = (form: EntryFormState): string | null => {
  if (!form.date || !form.inPeriod) return 'timecards.entry.date_outside';

  if (form.flat) return form.units === null ? 'timecards.errors.UnitsRequired' : null;

  const hours = form.useTimes ? form.windowHours : form.hours;

  if (hours === null) return form.useTimes ? 'timecards.errors.InvalidTimes' : 'timecards.entry.hours_invalid';

  if (hours > TIME_ENTRY_MAX_HOURS) return 'timecards.entry.hours_too_many';

  return hours <= 0 && form.source !== TimeEntrySource.Adjustment ? 'timecards.errors.HoursRequired' : null;
};

/**
 * Adds or changes a line on an open card: a callback, holdover, stipend, training, call response or adjustment with its date, times or
 * hours, pay code and private note. A line the server built (roster, clock, time off, a filled callback, a holdover, training, a call
 * response, a trade) or a payout changes only its sleep-interrupted mark and note, whatever its source.
 * The amount is pay setup's to set on the web, so it is never sent; a sealed note is kept as it is (Core refuses to half-replace it).
 */
export const TimeEntrySheet: React.FC<TimeEntrySheetProps> = ({ isOpen, detail, entry, busy, error, onSave, onClose }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const locale = i18n.language;
  const card = detail.Timecard;
  const row = entry?.Entry ?? null;
  // Built by the server, a payout, or a source this app does not offer: kept as it is apart from the sleep mark and the note.
  const system = row !== null && !isManualEntry(row);
  // A sealed note (the card's protected values are withheld) is kept as it is: the field opens once the member unlocks.
  const noteSealed = row !== null && detail.Withheld;
  const [source, setSource] = useState<number>(TimeEntrySource.Callback);
  const [date, setDate] = useState('');
  const [useTimes, setUseTimes] = useState(false);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [hoursText, setHoursText] = useState('');
  const [unitsText, setUnitsText] = useState('');
  const [payCodeId, setPayCodeId] = useState(DEFAULT_PAY_CODE);
  const [sleepInterrupted, setSleepInterrupted] = useState(false);
  const [note, setNote] = useState('');

  // Every opening starts from the line as read (or an empty line on the period's first day, or today when it is in the period).
  useEffect(() => {
    if (!isOpen) return;
    const startTime = localTimeOf(entry?.StartsOnLocal);
    const endTime = localTimeOf(entry?.EndsOnLocal);

    setSource(row?.Source ?? TimeEntrySource.Callback);
    setDate(localDateOf(row?.WorkDate) ?? localDateOf(card.PeriodStart) ?? '');
    setUseTimes(startTime !== null && endTime !== null);
    setStart(startTime ?? '');
    setEnd(endTime ?? '');
    setHoursText(row && row.Hours > 0 ? String(row.Hours) : '');
    setUnitsText(row?.Units ? String(row.Units) : '');
    setPayCodeId(row?.PayCodeId ?? DEFAULT_PAY_CODE);
    setSleepInterrupted(row?.SleepInterrupted === true);
    setNote(entry?.Note ?? '');
  }, [isOpen, entry, row, card.PeriodStart]);

  const sourceOptions: ChipOption<number>[] = useMemo(
    () => (row?.Source === TimeEntrySource.Manual ? [TimeEntrySource.Manual, ...ADDABLE_SOURCES] : ADDABLE_SOURCES).map((value) => ({ value, label: t(timeEntrySourceKey(value)) })),
    [row?.Source, t]
  );

  // Archived codes are not offered, except the one the line already has.
  const payCodes = useMemo(() => (detail.PayCodes ?? []).flatMap((code) => (code.IsArchived && code.Id !== row?.PayCodeId ? [] : [code])), [detail.PayCodes, row?.PayCodeId]);

  const payCodeOptions: ChipOption<string>[] = useMemo(
    () => [{ value: DEFAULT_PAY_CODE, label: t('timecards.entry.pay_code_default') }, ...payCodes.map((code) => ({ value: code.Id, label: code.Name || code.Code || code.Id, color: code.Color }))],
    [payCodes, t]
  );

  const flat = payCodes.find((code) => code.Id === payCodeId)?.Basis === PayCodeBasis.FlatPerUnit;
  const window = useTimes && date ? lineWindow(date, start, end) : null;
  const hours = parseHoursText(hoursText);
  const units = parseUnitsText(unitsText);
  const problem = system ? null : formProblem({ date, inPeriod: date !== '' && isInPeriod(date, card), useTimes, windowHours: window?.hours ?? null, hours, flat, units, source });
  const canSave = problem === null && !busy;

  const save = () => {
    if (!canSave) return;

    if (system && row) {
      onSave({
        Id: row.Id,
        WorkDate: localDateOf(row.WorkDate) ?? date,
        Hours: row.Hours,
        Units: row.Units ?? null,
        PayCodeId: row.PayCodeId ?? null,
        Source: row.Source,
        SleepInterrupted: sleepInterrupted,
        CallId: row.CallId ?? null,
        Note: noteSealed ? null : note,
        Revision: row.Revision,
      });

      return;
    }

    onSave({
      Id: row?.Id ?? null,
      WorkDate: date,
      StartsOnLocal: !flat && window ? window.startsOnLocal : null,
      EndsOnLocal: !flat && window ? window.endsOnLocal : null,
      Hours: flat ? 0 : (window?.hours ?? hours ?? 0),
      Units: flat ? units : null,
      PayCodeId: payCodeId === DEFAULT_PAY_CODE ? null : payCodeId,
      Source: source,
      SleepInterrupted: sleepInterrupted,
      CallId: row?.CallId ?? null,
      Note: noteSealed ? null : note,
      Revision: row?.Revision ?? 0,
    });
  };

  return (
    <CustomBottomSheet isOpen={isOpen} onClose={onClose} snapPoints={[85]} testID="timecard-entry-sheet">
      {isOpen ? (
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <VStack space="md">
            <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header">
              {row ? t('timecards.entry.edit_title') : t('timecards.entry.add_title')}
            </Text>

            {system && row ? (
              <VStack space="xs" testID="timecard-entry-system">
                <Text size="sm" className="font-medium text-typography-800">
                  {`${t(timeEntrySourceKey(row.Source))} · ${formatLocalDate(row.WorkDate, locale)} · ${t('timecards.hours_value', { hours: formatHours(row.Hours, locale) })}`}
                </Text>
                <Text size="sm" className="text-typography-600" testID="timecard-entry-system-hint">
                  {t(builtEntryHintKey(row.Source))}
                </Text>
              </VStack>
            ) : (
              <>
                <VStack space="xs">
                  <Text size="sm" className="font-medium text-typography-700">
                    {t('timecards.entry.kind')}
                  </Text>
                  <OptionChips options={sourceOptions} selected={[source]} onToggle={setSource} accessibilityLabel={t('timecards.entry.kind')} testID="timecard-entry-kind" />
                </VStack>
                <DateTimeField mode="date" label={t('timecards.entry.date')} value={date} onChange={setDate} clearable={false} timeZone={timeZone} testID="timecard-entry-date" />
                <VStack space="xs">
                  <Text size="sm" className="font-medium text-typography-700">
                    {t('timecards.entry.pay_code')}
                  </Text>
                  <OptionChips options={payCodeOptions} selected={[payCodeId]} onToggle={setPayCodeId} accessibilityLabel={t('timecards.entry.pay_code')} testID="timecard-entry-pay-code" />
                </VStack>
                {flat ? (
                  <VStack space="xs">
                    <Text size="sm" className="font-medium text-typography-700">
                      {t('timecards.entry.units')}
                    </Text>
                    <Input>
                      <InputField value={unitsText} onChangeText={setUnitsText} keyboardType="decimal-pad" accessibilityLabel={t('timecards.entry.units')} placeholder="1" testID="timecard-entry-units" />
                    </Input>
                  </VStack>
                ) : (
                  <>
                    <HStack space="sm" className="min-h-[44px] items-center">
                      <Text size="sm" className="flex-1 font-medium text-typography-700">
                        {t('timecards.entry.use_times')}
                      </Text>
                      <Switch value={useTimes} onValueChange={setUseTimes} accessibilityLabel={t('timecards.entry.use_times')} aria-label={t('timecards.entry.use_times')} testID="timecard-entry-use-times" />
                    </HStack>
                    {useTimes ? (
                      <VStack space="xs">
                        <HStack space="sm">
                          <View style={styles.half}>
                            <DateTimeField mode="time" label={t('timecards.entry.start')} value={start} onChange={setStart} clearable={false} testID="timecard-entry-start" />
                          </View>
                          <View style={styles.half}>
                            <DateTimeField mode="time" label={t('timecards.entry.end')} value={end} onChange={setEnd} clearable={false} testID="timecard-entry-end" />
                          </View>
                        </HStack>
                        {window ? (
                          <Text size="sm" className="text-typography-600" testID="timecard-entry-window-hours">
                            {t('timecards.hours_value', { hours: formatHours(window.hours, locale) })}
                          </Text>
                        ) : null}
                      </VStack>
                    ) : (
                      <VStack space="xs">
                        <Text size="sm" className="font-medium text-typography-700">
                          {t('timecards.entry.hours')}
                        </Text>
                        <Input>
                          <InputField value={hoursText} onChangeText={setHoursText} keyboardType="decimal-pad" accessibilityLabel={t('timecards.entry.hours')} placeholder="0" testID="timecard-entry-hours" />
                        </Input>
                      </VStack>
                    )}
                  </>
                )}
              </>
            )}

            <HStack space="sm" className="min-h-[44px] items-center">
              <Text size="sm" className="flex-1 font-medium text-typography-700">
                {t('timecards.entry.sleep_interrupted')}
              </Text>
              <Switch
                value={sleepInterrupted}
                onValueChange={setSleepInterrupted}
                accessibilityLabel={t('timecards.entry.sleep_interrupted')}
                aria-label={t('timecards.entry.sleep_interrupted')}
                testID="timecard-entry-sleep"
              />
            </HStack>

            <VStack space="xs">
              <Text size="sm" className="font-medium text-typography-700">
                {t('timecards.entry.note')}
              </Text>
              {noteSealed ? (
                <Text size="sm" className="text-typography-500" testID="timecard-entry-note-sealed">
                  {t('timecards.entry.note_sealed')}
                </Text>
              ) : (
                <Textarea size="md">
                  <TextareaInput
                    value={note}
                    onChangeText={setNote}
                    placeholder={t('timecards.entry.note_hint')}
                    accessibilityLabel={t('timecards.entry.note')}
                    maxLength={TIME_PAY_TEXT_MAX_LENGTH}
                    testID="timecard-entry-note"
                  />
                </Textarea>
              )}
            </VStack>

            {problem && (date !== '' || hoursText !== '' || unitsText !== '' || useTimes) ? (
              <Text size="sm" className="text-error-600" testID="timecard-entry-problem">
                {t(problem, { max: TIME_ENTRY_MAX_HOURS })}
              </Text>
            ) : null}
            {error ? (
              <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="timecard-entry-error">
                {error}
              </Text>
            ) : null}

            <HStack space="sm" className="mt-2">
              <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={onClose} isDisabled={busy} testID="timecard-entry-back">
                <ButtonText>{t('timecards.back')}</ButtonText>
              </Button>
              <Button className="min-h-[44px] flex-1" onPress={save} isDisabled={!canSave} accessibilityState={{ disabled: !canSave, busy }} testID="timecard-entry-save">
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
  half: { flex: 1 },
});
