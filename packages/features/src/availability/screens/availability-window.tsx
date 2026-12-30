import { type AvailabilityWriteError, useAvailabilityStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { AVAILABILITY_MAX_DURATION_MINUTES, AvailabilityKind, type AvailabilityWindowData } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, DateTimeField, HStack, KeyboardAwareScrollView, Loading, ScreenHeader, Text, useToast, View, VStack, ZeroState } from '@resgrid/ui';
import { useLocalSearchParams } from 'expo-router';
import { CalendarClock } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { AvailabilityChips } from '../components/availability-chips';
import { AvailabilityGate } from '../components/availability-gate';
import {
  ALL_DAYS,
  AVAILABILITY_KINDS,
  availabilityErrorKey,
  availabilityKindLabel,
  clockToMinute,
  DEFAULT_RESPONSE_MINUTES,
  durationBetween,
  hasDay,
  isWeekly,
  minutesBetween,
  minuteToClock,
  MONDAY_FIRST,
  ONE_OFF_MAX_MINUTES,
  STANDBY_RESPONSE_MINUTES,
  toggleDay,
  weekdayName,
} from '../lib/availability-format';
import { availabilityRoutes, readAvailabilityParam } from '../routes';

type Repeat = 'weekly' | 'once';

const MINUTES_PER_DAY = 1440;

const DEFAULT_START_MINUTE = 8 * 60;

const DEFAULT_DURATION_MINUTES = 9 * 60;

/** The next whole hour from now (a new one-off window's start). */
const nextHour = (now: Date): Date => {
  const next = new Date(now.getTime());

  next.setMinutes(0, 0, 0);
  next.setHours(next.getHours() + 1);

  return next;
};

/** Why the form cannot be saved yet, as a translation key, or null. */
const formProblem = (repeat: Repeat, form: { days: number; startTime: string; endTime: string; effectiveFrom: string; effectiveTo: string; startsOn: string; endsOn: string }): string | null => {
  if (repeat === 'weekly') {
    if ((form.days & ALL_DAYS) === 0) return 'availability.form.problem.no_days';

    if (clockToMinute(form.startTime) === null || clockToMinute(form.endTime) === null) return 'availability.form.problem.no_times';

    return form.effectiveFrom && form.effectiveTo && form.effectiveTo < form.effectiveFrom ? 'availability.form.problem.effective_dates' : null;
  }

  const minutes = minutesBetween(form.startsOn, form.endsOn);

  if (!(minutes > 0)) return 'availability.form.problem.window';

  return minutes > ONE_OFF_MAX_MINUTES ? 'availability.form.problem.too_long' : null;
};

interface WindowFormProps {
  /** The window being changed; null adds one. */
  existing: AvailabilityWindowData | null;
}

function WindowForm({ existing }: WindowFormProps) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const timeZone = useDepartmentTimeZone();
  const locale = i18n.language;
  const startsDefault = useMemo(() => nextHour(new Date()), []);
  const existingDuration = existing?.DurationMinutes ?? DEFAULT_DURATION_MINUTES;
  const existingStart = existing?.StartMinuteOfDay ?? DEFAULT_START_MINUTE;
  const [kind, setKind] = useState<number>(existing?.Kind ?? AvailabilityKind.Available);
  const [repeat, setRepeat] = useState<Repeat>(existing && !isWeekly(existing) ? 'once' : 'weekly');
  const [days, setDays] = useState(existing?.DaysOfWeek ?? 0);
  const [startTime, setStartTime] = useState(minuteToClock(existingStart));
  const [endTime, setEndTime] = useState(minuteToClock((existingStart + existingDuration) % MINUTES_PER_DAY));
  // A window longer than a day cannot be shown as two times: it keeps its length until the times are changed.
  const [timesTouched, setTimesTouched] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState(existing?.EffectiveFrom ?? '');
  const [effectiveTo, setEffectiveTo] = useState(existing?.EffectiveTo ?? '');
  const [startsOn, setStartsOn] = useState(existing?.StartsOnUtc ?? startsDefault.toISOString());
  const [endsOn, setEndsOn] = useState(existing?.EndsOnUtc ?? new Date(startsDefault.getTime() + DEFAULT_DURATION_MINUTES * 60_000).toISOString());
  const [response, setResponse] = useState<number>(existing?.ResponseMinutes ?? DEFAULT_RESPONSE_MINUTES);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<AvailabilityWriteError | null>(null);
  const longWindow = existingDuration > MINUTES_PER_DAY && !timesTouched;
  const problem = formProblem(repeat, { days, startTime, endTime, effectiveFrom, effectiveTo, startsOn, endsOn });
  const startMinute = clockToMinute(startTime);
  const endMinute = clockToMinute(endTime);
  const endsNextDay = repeat === 'weekly' && !longWindow && startMinute !== null && endMinute !== null && endMinute <= startMinute;

  const changeTime = (set: (value: string) => void) => (value: string) => {
    set(value);
    setTimesTouched(true);
  };

  const toWindow = (): AvailabilityWindowData => {
    const base = {
      MemberAvailabilityId: existing?.MemberAvailabilityId ?? 0,
      Kind: kind,
      ResponseMinutes: kind === AvailabilityKind.Standby ? response : null,
      StaffingLevel: existing?.StaffingLevel ?? null,
    };

    if (repeat === 'once') return { ...base, DaysOfWeek: 0, StartMinuteOfDay: null, DurationMinutes: null, EffectiveFrom: null, EffectiveTo: null, StartsOnUtc: startsOn, EndsOnUtc: endsOn };
    const start = startMinute ?? DEFAULT_START_MINUTE;
    const duration = longWindow ? Math.min(existingDuration, AVAILABILITY_MAX_DURATION_MINUTES) : durationBetween(start, endMinute ?? start);

    return { ...base, DaysOfWeek: days & ALL_DAYS, StartMinuteOfDay: start, DurationMinutes: duration, EffectiveFrom: effectiveFrom || null, EffectiveTo: effectiveTo || null, StartsOnUtc: null, EndsOnUtc: null };
  };

  const save = async () => {
    if (problem || busy) return;
    setBusy('save');
    setError(null);

    try {
      const outcome = await useAvailabilityStore.getState().saveWindow(toWindow());

      if (!outcome.success) {
        setError(outcome.error);

        return;
      }

      toast.success(t('availability.form.saved'));
      goBackOr(availabilityRoutes.list());
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!existing || busy) return;
    setBusy('delete');
    setError(null);

    try {
      const outcome = await useAvailabilityStore.getState().deleteWindow(existing.MemberAvailabilityId);

      if (!outcome.success) {
        setError(outcome.error);

        return;
      }

      toast.success(t('availability.form.deleted'));
      goBackOr(availabilityRoutes.list());
    } finally {
      setBusy(null);
      setConfirmingDelete(false);
    }
  };

  return (
    <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <VStack space="md">
        <VStack space="xs">
          <Text className="font-semibold text-typography-900">{t('availability.form.kind')}</Text>
          <AvailabilityChips
            options={AVAILABILITY_KINDS.map((value) => ({ value, label: t(availabilityKindLabel(value).key) }))}
            isSelected={(value) => value === kind}
            onPress={setKind}
            label={t('availability.form.kind')}
            testID="availability-form-kind"
          />
        </VStack>

        <VStack space="xs">
          <Text className="font-semibold text-typography-900">{t('availability.form.repeat')}</Text>
          <AvailabilityChips
            options={[
              { value: 'weekly' as const, label: t('availability.form.weekly') },
              { value: 'once' as const, label: t('availability.form.once') },
            ]}
            isSelected={(value) => value === repeat}
            onPress={setRepeat}
            label={t('availability.form.repeat')}
            testID="availability-form-repeat"
          />
        </VStack>

        {repeat === 'weekly' ? (
          <VStack space="sm" testID="availability-form-weekly">
            <Text className="font-semibold text-typography-900">{t('availability.form.days')}</Text>
            <AvailabilityChips
              options={MONDAY_FIRST.map((value) => ({ value, label: weekdayName(value, locale) }))}
              isSelected={(value) => hasDay(days, value)}
              onPress={(value) => setDays((current) => toggleDay(current, value))}
              multiple
              label={t('availability.form.days')}
              testID="availability-form-day"
            />
            <HStack space="sm">
              <View style={styles.half}>
                <DateTimeField mode="time" label={t('availability.form.start_time')} value={startTime} onChange={changeTime(setStartTime)} clearable={false} testID="availability-form-start-time" />
              </View>
              <View style={styles.half}>
                <DateTimeField mode="time" label={t('availability.form.end_time')} value={endTime} onChange={changeTime(setEndTime)} clearable={false} testID="availability-form-end-time" />
              </View>
            </HStack>
            {longWindow ? (
              <Text size="sm" className="text-typography-600" testID="availability-form-long">
                {t('availability.form.long_window')}
              </Text>
            ) : null}
            {endsNextDay ? (
              <Text size="sm" className="text-typography-600" testID="availability-form-next-day">
                {t('availability.form.ends_next_day')}
              </Text>
            ) : null}
            <HStack space="sm">
              <View style={styles.half}>
                <DateTimeField mode="date" label={t('availability.form.effective_from')} value={effectiveFrom} onChange={setEffectiveFrom} timeZone={timeZone} testID="availability-form-effective-from" />
              </View>
              <View style={styles.half}>
                <DateTimeField mode="date" label={t('availability.form.effective_to')} value={effectiveTo} onChange={setEffectiveTo} timeZone={timeZone} testID="availability-form-effective-to" />
              </View>
            </HStack>
          </VStack>
        ) : (
          <VStack space="sm" testID="availability-form-once">
            <DateTimeField mode="datetime" label={t('availability.form.starts')} value={startsOn} onChange={setStartsOn} timeZone={timeZone} clearable={false} testID="availability-form-starts" />
            <DateTimeField mode="datetime" label={t('availability.form.ends')} value={endsOn} onChange={setEndsOn} timeZone={timeZone} clearable={false} testID="availability-form-ends" />
          </VStack>
        )}

        {kind === AvailabilityKind.Standby ? (
          <VStack space="xs">
            <Text className="font-semibold text-typography-900">{t('availability.form.response')}</Text>
            <AvailabilityChips
              options={STANDBY_RESPONSE_MINUTES.map((value) => ({ value, label: t('availability.standby.minutes', { count: value }) }))}
              isSelected={(value) => value === response}
              onPress={setResponse}
              label={t('availability.form.response')}
              testID="availability-form-response"
            />
          </VStack>
        ) : null}

        {problem ? (
          <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="availability-form-problem">
            {t(problem)}
          </Text>
        ) : null}
        {error ? (
          <Text className="text-error-600" accessibilityRole="alert" testID="availability-form-error">
            {t(availabilityErrorKey(error))}
          </Text>
        ) : null}

        <Button
          className="min-h-[44px]"
          onPress={() => void save()}
          isDisabled={problem !== null || busy !== null}
          accessibilityState={{ disabled: problem !== null || busy !== null, busy: busy === 'save' }}
          testID="availability-form-save"
        >
          {busy === 'save' ? <ButtonSpinner /> : null}
          <ButtonText>{t('availability.form.save')}</ButtonText>
        </Button>

        {existing && !confirmingDelete ? (
          <Button variant="outline" action="negative" className="min-h-[44px]" onPress={() => setConfirmingDelete(true)} isDisabled={busy !== null} testID="availability-form-delete">
            <ButtonText>{t('availability.form.delete')}</ButtonText>
          </Button>
        ) : null}
        {existing && confirmingDelete ? (
          <VStack space="sm" className="rounded-lg border border-outline-200 p-3" testID="availability-form-delete-confirm">
            <Text className="text-typography-900">{t('availability.form.delete_confirm')}</Text>
            <HStack space="sm">
              <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={() => setConfirmingDelete(false)} isDisabled={busy !== null} testID="availability-form-delete-cancel">
                <ButtonText>{t('availability.form.keep')}</ButtonText>
              </Button>
              <Button
                action="negative"
                className="min-h-[44px] flex-1"
                onPress={() => void remove()}
                isDisabled={busy !== null}
                accessibilityState={{ disabled: busy !== null, busy: busy === 'delete' }}
                testID="availability-form-delete-yes"
              >
                {busy === 'delete' ? <ButtonSpinner /> : null}
                <ButtonText>{t('availability.form.delete')}</ButtonText>
              </Button>
            </HStack>
          </VStack>
        ) : null}
      </VStack>
    </KeyboardAwareScrollView>
  );
}

function AvailabilityWindowContent({ windowId }: { windowId: number | null }) {
  const { t } = useTranslation();
  const windows = useAvailabilityStore((state) => state.windows);
  const loadingMine = useAvailabilityStore((state) => state.loading.mine === true);
  const mineFailed = useAvailabilityStore((state) => (state.errors.mine ?? null) !== null);
  const existing = windowId === null ? null : ((windows ?? []).find((entry) => entry.MemberAvailabilityId === windowId) ?? null);
  const title = t(windowId === null ? 'availability.form.new_title' : 'availability.form.edit_title');

  useEffect(() => {
    if (windowId !== null) void useAvailabilityStore.getState().fetchMine();
  }, [windowId]);

  const reload = async (): Promise<void> => {
    await useAvailabilityStore.getState().fetchMine({ bypassCache: true });
  };

  const body = (): React.ReactNode => {
    if (windowId !== null && !existing) {
      if (windows === null || loadingMine) {
        return windows === null && mineFailed && !loadingMine ? (
          <ZeroState isError icon={CalendarClock} heading={t('availability.load_failed')} onRetry={reload} testID="availability-window-failed" />
        ) : (
          <Loading testID="availability-window-loading" />
        );
      }

      return <ZeroState icon={CalendarClock} heading={t('availability.form.not_found')} onRetry={reload} testID="availability-window-missing" />;
    }

    return <WindowForm key={existing?.MemberAvailabilityId ?? 'new'} existing={existing} />;
  };

  return (
    <View style={styles.fill} className="bg-background-0" testID="availability-window-screen">
      <ScreenHeader title={title} onBack={() => goBackOr(availabilityRoutes.list())} testID="availability-window-header" />
      {body()}
    </View>
  );
}

/**
 * Add or change one of my availability windows (Shifts SM4; `/shifts/availability/new`, `/shifts/availability/[id]`): its kind
 * (available, unavailable, preferred, stand-by), every week on some days between two times (optionally between two dates) or once
 * between two moments, and a stand-by's response time. A saved window can be deleted. A route id that is not a window id (or one that is
 * not mine) shows not found.
 */
export default function AvailabilityWindowScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const hasId = params.id !== undefined;
  const windowId = readAvailabilityParam(params.id);

  return (
    <AvailabilityGate>
      <AvailabilityWindowContent windowId={hasId ? (windowId ?? -1) : null} />
    </AvailabilityGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
  half: { flex: 1 },
});
