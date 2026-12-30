import { replaceRoutePath } from '@resgrid/core/navigation/route-paths';
import { type TimeOffActionOutcome, type TimeOffRefusalCode, useTimeOffStore } from '@resgrid/data';
import { goBackOr, useUnsavedChanges } from '@resgrid/features/auth-ui';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { type TimeOffPreviewResultData, TimeOffRefusal, type TimeOffRequestInput, type TimeOffTypeResultData } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, DateTimeField, HStack, KeyboardAwareScrollView, Loading, Pressable, ScreenHeader, showToast, Text, Textarea, TextareaInput, View, VStack, ZeroState } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import { CalendarOff } from 'lucide-react-native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';

import { TimeOffAttach } from '../components/time-off-attach';
import { TimeOffGate } from '../components/time-off-gate';
import { TimeOffPreview } from '../components/time-off-preview';
import { TimeOffTypeDot } from '../components/time-off-row';
import { departmentToday, isPartialWindowValid, localDaySpan, submittedMessageKey, timeOffRefusalMessage, toWireEndTime } from '../lib/time-off-format';
import { timeOffRoutes } from '../routes';

/** How long the form waits after the last change before it asks for a preview. */
export const TIME_OFF_PREVIEW_DELAY_MS = 400;

type Length = 'days' | 'partial';

const TypeChips: React.FC<{ types: readonly TimeOffTypeResultData[]; value: number | null; onChange: (id: number) => void; label: string }> = ({ types, value, onChange, label }) => (
  <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={label} testID="time-off-type">
    {types.map((type) => {
      const selected = type.TimeOffTypeId === value;

      return (
        <Pressable
          key={type.TimeOffTypeId}
          onPress={() => onChange(type.TimeOffTypeId)}
          accessibilityRole="radio"
          accessibilityState={{ checked: selected }}
          accessibilityLabel={type.Name}
          testID={`time-off-type-${type.TimeOffTypeId}`}
          className={`mb-2 mr-2 min-h-[44px] flex-row items-center rounded-full border px-4 ${selected ? 'border-primary-600 bg-primary-100' : 'border-outline-300 bg-background-0'}`}
        >
          <TimeOffTypeDot color={type.Color} />
          <Text className={selected ? 'ml-2 font-semibold text-primary-800' : 'ml-2 text-typography-700'}>{type.Name}</Text>
        </Pressable>
      );
    })}
  </View>
);

const LengthChips: React.FC<{ value: Length; onChange: (value: Length) => void; t: (key: string) => string }> = ({ value, onChange, t }) => (
  <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={t('time_off.form.length')} testID="time-off-length">
    {(['days', 'partial'] as const).map((key) => (
      <Pressable
        key={key}
        onPress={() => onChange(key)}
        accessibilityRole="radio"
        accessibilityState={{ checked: value === key }}
        accessibilityLabel={t(key === 'days' ? 'time_off.whole_days' : 'time_off.partial_day')}
        testID={`time-off-length-${key}`}
        className={`mb-2 mr-2 min-h-[44px] justify-center rounded-full border px-4 ${value === key ? 'border-primary-600 bg-primary-100' : 'border-outline-300 bg-background-0'}`}
      >
        <Text className={value === key ? 'font-semibold text-primary-800' : 'text-typography-700'}>{t(key === 'days' ? 'time_off.whole_days' : 'time_off.partial_day')}</Text>
      </Pressable>
    ))}
  </View>
);

/** The request after it was sent: the toast said what happened; a document can be attached now (required before approval for some types). */
const SentStep: React.FC<{ requestId: number; required: boolean; onDone: () => void }> = ({ requestId, required, onDone }) => {
  const { t } = useTranslation();

  return (
    <VStack space="md" testID="time-off-sent">
      <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header">
        {t('time_off.sent.title')}
      </Text>
      <TimeOffAttach requestId={requestId} required={required} onAttached={onDone} />
      <Button variant={required ? 'outline' : 'solid'} className="min-h-[44px]" onPress={onDone} accessibilityLabel={t(required ? 'time_off.attach.skip' : 'time_off.attach.done')} testID="time-off-sent-done">
        <ButtonText>{t(required ? 'time_off.attach.skip' : 'time_off.attach.done')}</ButtonText>
      </Button>
    </VStack>
  );
};

function RequestTimeOffContent() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const timeZone = useDepartmentTimeZone();
  const locale = i18n.language;
  const types = useTimeOffStore((state) => state.types);
  const typesLoading = useTimeOffStore((state) => state.loading.types === true);
  const typesFailed = useTimeOffStore((state) => (state.errors.types ?? null) !== null);
  const today = departmentToday(timeZone);
  const [typeId, setTypeId] = useState<number | null>(null);
  const [length, setLength] = useState<Length>('days');
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [fromTime, setFromTime] = useState('');
  const [toTime, setToTime] = useState('');
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<TimeOffPreviewResultData | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewFailure, setPreviewFailure] = useState<TimeOffRefusalCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<TimeOffActionOutcome | null>(null);
  const [sent, setSent] = useState<{ requestId: number; required: boolean } | null>(null);
  const previewSequence = useRef(0);

  useEffect(() => {
    void useTimeOffStore.getState().fetchTypes();
  }, []);

  // The first type is picked once the types arrive; a type that went away is replaced by the first one left.
  useEffect(() => {
    if (types.length > 0 && !types.some((type) => type.TimeOffTypeId === typeId)) setTypeId(types[0].TimeOffTypeId);
  }, [types, typeId]);

  const type = types.find((candidate) => candidate.TimeOffTypeId === typeId) ?? null;
  const partial = length === 'partial' && type?.AllowPartialDay === true;
  const hasReason = reason.trim() !== '';
  const datesProblem = partial ? (fromTime && toTime && !isPartialWindowValid(fromTime, toTime) ? 'time_off.form.times_invalid' : null) : localDaySpan(start, end) === 0 ? 'time_off.form.end_before_start' : null;
  const complete = type !== null && datesProblem === null && (!partial || (fromTime !== '' && toTime !== ''));

  // The request as asked (the reason is read when it is sent; the preview only needs to know whether there is one).
  const input = useMemo((): Omit<TimeOffRequestInput, 'Reason'> | null => {
    if (!complete || !type) return null;

    return partial
      ? { TimeOffTypeId: type.TimeOffTypeId, StartDate: start, EndDate: null, IsPartial: true, FromTime: fromTime, ToTime: toWireEndTime(toTime), ForUserId: null }
      : { TimeOffTypeId: type.TimeOffTypeId, StartDate: start, EndDate: end, IsPartial: false, FromTime: null, ToTime: null, ForUserId: null };
  }, [complete, type, partial, start, end, fromTime, toTime]);

  const reasonRef = useRef(reason);

  useEffect(() => {
    reasonRef.current = reason;
  }, [reason]);

  // A preview a moment after the last change; an answer for an earlier form is dropped.
  useEffect(() => {
    previewSequence.current += 1;
    const sequence = previewSequence.current;

    if (!input || sent) {
      setPreview(null);
      setPreviewing(false);
      setPreviewFailure(null);

      return undefined;
    }

    setPreviewing(true);

    const timer = setTimeout(() => {
      void useTimeOffStore
        .getState()
        .preview({ ...input, Reason: hasReason ? reasonRef.current.trim() : null })
        .then((result) => {
          if (sequence !== previewSequence.current) return;
          setPreviewing(false);
          setPreview(result.ok ? result.preview : null);
          setPreviewFailure(result.ok ? null : result.refusal);
        });
    }, TIME_OFF_PREVIEW_DELAY_MS);

    return () => clearTimeout(timer);
  }, [input, hasReason, sent]);

  const reasonMissing = type?.RequiresReason === true && !hasReason;
  const previewRefused = preview !== null && preview.Refusal !== TimeOffRefusal.None;
  const canSubmit = input !== null && !reasonMissing && !busy && !previewRefused;

  const unsaved = useUnsavedChanges(!sent && (hasReason || fromTime !== '' || toTime !== '' || start !== today || end !== today));

  const submit = async () => {
    if (!input || !canSubmit) return;
    setBusy(true);
    setRefusal(null);

    try {
      const outcome = await useTimeOffStore.getState().submit({ ...input, Reason: reason.trim() || null });

      if (!outcome.success || outcome.requestId === null) {
        setRefusal(outcome);

        return;
      }

      showToast('success', t(submittedMessageKey(outcome.state)));
      setSent({ requestId: outcome.requestId, required: preview?.DocumentRequired === true || type?.RequiresDocumentation === true });
    } finally {
      setBusy(false);
    }
  };

  const done = () => {
    if (sent) replaceRoutePath(router, timeOffRoutes.detail(sent.requestId));
    else goBackOr(timeOffRoutes.list());
  };

  if (types.length === 0) {
    return (
      <View style={styles.fill} className="bg-background-0" testID="request-time-off-screen">
        <ScreenHeader title={t('time_off.request')} onBack={() => goBackOr(timeOffRoutes.list())} testID="request-time-off-header" />
        {typesLoading ? (
          <Loading testID="request-time-off-loading" />
        ) : (
          <ZeroState
            isError={typesFailed}
            icon={CalendarOff}
            heading={t(typesFailed ? 'time_off.load_failed' : 'time_off.form.no_types')}
            onRetry={() => useTimeOffStore.getState().fetchTypes()}
            testID="request-time-off-no-types"
          />
        )}
      </View>
    );
  }

  return (
    <View style={styles.fill} className="bg-background-0" testID="request-time-off-screen">
      {unsaved.dialog}
      <ScreenHeader title={t('time_off.request')} onBack={() => goBackOr(timeOffRoutes.list())} testID="request-time-off-header" />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {sent ? (
          <SentStep requestId={sent.requestId} required={sent.required} onDone={done} />
        ) : (
          <VStack space="md">
            <VStack space="xs">
              <Text className="font-semibold text-typography-900">{t('time_off.form.type')}</Text>
              <TypeChips types={types} value={typeId} onChange={setTypeId} label={t('time_off.form.type')} />
              {type && type.MinNoticeHours > 0 ? (
                <Text size="sm" className="text-typography-600" testID="time-off-notice">
                  {t('time_off.form.notice', { hours: type.MinNoticeHours })}
                </Text>
              ) : null}
              {type?.RequiresDocumentation ? (
                <Text size="sm" className="text-typography-600" testID="time-off-needs-document">
                  {t('time_off.form.needs_document')}
                </Text>
              ) : null}
            </VStack>

            {type?.AllowPartialDay ? (
              <VStack space="xs">
                <Text className="font-semibold text-typography-900">{t('time_off.form.length')}</Text>
                <LengthChips value={length} onChange={setLength} t={t} />
              </VStack>
            ) : null}

            {partial ? (
              <VStack space="sm" testID="time-off-partial">
                <DateTimeField mode="date" label={t('time_off.form.date')} value={start} onChange={setStart} clearable={false} timeZone={timeZone} testID="time-off-date" />
                <HStack space="sm">
                  <View style={styles.half}>
                    <DateTimeField mode="time" label={t('time_off.form.from')} value={fromTime} onChange={setFromTime} testID="time-off-from" />
                  </View>
                  <View style={styles.half}>
                    <DateTimeField mode="time" label={t('time_off.form.to')} value={toTime} onChange={setToTime} testID="time-off-to" />
                  </View>
                </HStack>
                <Text size="xs" className="text-typography-500">
                  {t('time_off.form.to_hint')}
                </Text>
              </VStack>
            ) : (
              <HStack space="sm" testID="time-off-days">
                <View style={styles.half}>
                  <DateTimeField
                    mode="date"
                    label={t('time_off.form.start')}
                    value={start}
                    onChange={(value) => {
                      setStart(value);

                      // Moving the first day past the last one moves the last day with it.
                      if (value > end) setEnd(value);
                    }}
                    clearable={false}
                    timeZone={timeZone}
                    testID="time-off-start"
                  />
                </View>
                <View style={styles.half}>
                  <DateTimeField mode="date" label={t('time_off.form.end')} value={end} onChange={setEnd} clearable={false} timeZone={timeZone} testID="time-off-end" />
                </View>
              </HStack>
            )}

            {datesProblem ? (
              <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="time-off-dates-problem">
                {t(datesProblem)}
              </Text>
            ) : null}

            <VStack space="xs">
              <Text className="font-semibold text-typography-900">{t(type?.RequiresReason ? 'time_off.form.reason_required' : 'time_off.form.reason')}</Text>
              <Textarea>
                <TextareaInput value={reason} onChangeText={setReason} placeholder={t('time_off.form.reason_hint')} accessibilityLabel={t('time_off.form.reason')} maxLength={2000} testID="time-off-reason" />
              </Textarea>
            </VStack>

            <TimeOffPreview preview={preview} loading={previewing} failure={previewFailure} />

            {refusal ? (
              <Text accessibilityRole="alert" className="text-error-600" testID="time-off-refusal">
                {timeOffRefusalMessage(t, refusal, locale)}
              </Text>
            ) : null}

            <Button className="min-h-[44px]" onPress={() => void submit()} isDisabled={!canSubmit} accessibilityLabel={t('time_off.form.submit')} testID="time-off-submit">
              {busy ? <ButtonSpinner /> : null}
              <ButtonText>{t('time_off.form.submit')}</ButtonText>
            </Button>
          </VStack>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

/**
 * Request time off (Shifts SM4): a type, whole days (first and last) or part of one day when the type allows it, the reason
 * (required by some types; private), and a live preview of what the request does before it is sent. After sending, a document
 * can be attached (some types need one before approval).
 */
export default function RequestTimeOffScreen() {
  return (
    <TimeOffGate>
      <RequestTimeOffContent />
    </TimeOffGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  half: { flex: 1 },
});
