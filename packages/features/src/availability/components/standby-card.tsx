import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { type AvailabilityWriteOutcome, useAvailabilityStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import type { AvailabilityWindowData } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, HStack, Text, useThemeColors, useToast, VStack } from '@resgrid/ui';
import { BellRing } from 'lucide-react-native';
import React, { useState } from 'react';
import { View } from 'react-native';

import { activeStandby, availabilityErrorKey, DEFAULT_RESPONSE_MINUTES, DEFAULT_STANDBY_HOURS, endedStandby, STANDBY_HOURS, STANDBY_RESPONSE_MINUTES, standbyWindow, weeklyHoursLabel } from '../lib/availability-format';
import { AvailabilityChips } from './availability-chips';

export interface StandbyCardProps {
  windows: readonly AvailabilityWindowData[] | null;
  /** The department's zone (weekly windows run on its clock; times show in it). */
  timeZone: string | null;
  /** The moment the card reads "now" at (tests pass one). */
  now?: Date;
}

const UNTIL: Intl.DateTimeFormatOptions = { weekday: 'short', hour: 'numeric', minute: '2-digit' };

/**
 * Stand-by at a glance: on stand-by now until when (and End stand-by), on a weekly stand-by window now, or Go on stand-by for a few hours
 * with a response time. Going on stand-by adds a one-off Stand-by window from now; ending it ends that window now.
 */
export const StandbyCard: React.FC<StandbyCardProps> = ({ windows, timeZone, now }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const toast = useToast();
  const locale = i18n.language;
  const [hours, setHours] = useState<number>(DEFAULT_STANDBY_HOURS);
  const [response, setResponse] = useState<number>(DEFAULT_RESPONSE_MINUTES);
  const [busy, setBusy] = useState(false);
  const at = now ?? new Date();
  const active = activeStandby(windows, at, timeZone);

  const run = async (write: () => Promise<AvailabilityWriteOutcome>, successKey: string): Promise<void> => {
    setBusy(true);

    try {
      const outcome = await write();

      if (outcome.success) toast.success(t(successKey));
      else toast.error(t(availabilityErrorKey(outcome.error)));
    } finally {
      setBusy(false);
    }
  };

  const start = () => run(() => useAvailabilityStore.getState().saveWindow(standbyWindow(new Date(), hours, response)), 'availability.standby.started');

  const end = (running: AvailabilityWindowData) => {
    const ended = endedStandby(running, new Date());
    const store = useAvailabilityStore.getState();

    return run(() => (ended ? store.saveWindow(ended) : store.deleteWindow(running.MemberAvailabilityId)), 'availability.standby.ended');
  };

  const body = (): React.ReactNode => {
    if (active?.kind === 'once') {
      return (
        <VStack space="sm">
          <Text className="font-semibold text-typography-900" testID="availability-standby-on">
            {t('availability.standby.on_until', { time: formatUtcInDepartmentTime(active.window.EndsOnUtc, timeZone, UNTIL, locale) })}
          </Text>
          {active.window.ResponseMinutes !== null && active.window.ResponseMinutes !== undefined ? (
            <Text size="sm" className="text-typography-700">
              {t('availability.response', { minutes: active.window.ResponseMinutes })}
            </Text>
          ) : null}
          <Button variant="outline" action="negative" className="min-h-[44px]" onPress={() => void end(active.window)} isDisabled={busy} accessibilityState={{ disabled: busy, busy }} testID="availability-standby-end">
            {busy ? <ButtonSpinner /> : null}
            <ButtonText>{t('availability.standby.end')}</ButtonText>
          </Button>
        </VStack>
      );
    }

    if (active?.kind === 'weekly') {
      return (
        <VStack space="xs">
          <Text className="font-semibold text-typography-900" testID="availability-standby-weekly">
            {t('availability.standby.on_weekly')}
          </Text>
          <Text size="sm" className="text-typography-700">
            {weeklyHoursLabel(t, active.window.StartMinuteOfDay ?? 0, active.window.DurationMinutes ?? 0, locale)}
          </Text>
        </VStack>
      );
    }

    return (
      <VStack space="sm">
        <Text size="sm" className="text-typography-700" testID="availability-standby-off">
          {t('availability.standby.off')}
        </Text>
        <Text size="sm" className="font-medium text-typography-800">
          {t('availability.standby.for')}
        </Text>
        <AvailabilityChips
          options={STANDBY_HOURS.map((value) => ({ value, label: t('availability.standby.hours', { count: value }) }))}
          isSelected={(value) => value === hours}
          onPress={setHours}
          label={t('availability.standby.for')}
          testID="availability-standby-hours"
        />
        <Text size="sm" className="font-medium text-typography-800">
          {t('availability.standby.response')}
        </Text>
        <AvailabilityChips
          options={STANDBY_RESPONSE_MINUTES.map((value) => ({ value, label: t('availability.standby.minutes', { count: value }) }))}
          isSelected={(value) => value === response}
          onPress={setResponse}
          label={t('availability.standby.response')}
          testID="availability-standby-response"
        />
        <Button className="min-h-[44px]" onPress={() => void start()} isDisabled={busy} accessibilityState={{ disabled: busy, busy }} testID="availability-standby-start">
          {busy ? <ButtonSpinner /> : null}
          <ButtonText>{t('availability.standby.go')}</ButtonText>
        </Button>
      </VStack>
    );
  };

  return (
    <VStack space="sm" className="mb-3 rounded-lg border border-outline-100 bg-background-0 p-3" testID="availability-standby">
      <HStack space="sm" className="items-center">
        <View>
          <BellRing size={18} color={colors.warning} />
        </View>
        <Text className="flex-1 text-lg font-semibold text-typography-900" accessibilityRole="header">
          {t('availability.standby.title')}
        </Text>
      </HStack>
      {body()}
    </VStack>
  );
};
