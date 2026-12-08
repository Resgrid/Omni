import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { formatRotationDate } from '@resgrid/features/rotations';
import { useTranslation } from '@resgrid/i18n';
import { AvailabilityKind, type AvailabilityWindowData } from '@resgrid/models';
import { Badge, BadgeText, HStack, Pressable, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { availabilityKindLabel, availabilitySourceKey, daysOfWeekLabel, isWeekly, weeklyHoursLabel } from '../lib/availability-format';

export interface AvailabilityWindowCardProps {
  entry: AvailabilityWindowData;
  /** The department's zone (one-off windows are UTC moments shown in it). */
  timeZone: string | null;
  onOpen: (windowId: number) => void;
}

const MOMENT: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };

/** The effective dates of a weekly window, or nothing when it has none. */
const effectiveLabel = (t: (key: string, options?: Record<string, string>) => string, entry: AvailabilityWindowData, locale: string): string => {
  const from = entry.EffectiveFrom ? formatRotationDate(entry.EffectiveFrom, locale) : '';
  const to = entry.EffectiveTo ? formatRotationDate(entry.EffectiveTo, locale) : '';

  if (from && to) return t('availability.effective_range', { from, to });

  if (from) return t('availability.effective_from', { date: from });

  return to ? t('availability.effective_to', { date: to }) : '';
};

/** One of the member's windows: its kind, its days and hours (or its dates), effective dates, the stand-by response time and who set it. */
export const AvailabilityWindowCard: React.FC<AvailabilityWindowCardProps> = ({ entry, timeZone, onOpen }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const kind = availabilityKindLabel(entry.Kind);
  const weekly = isWeekly(entry);
  const title = weekly ? daysOfWeekLabel(entry.DaysOfWeek, t, locale) : formatUtcInDepartmentTime(entry.StartsOnUtc, timeZone, MOMENT, locale);
  const hours = weekly ? weeklyHoursLabel(t, entry.StartMinuteOfDay ?? 0, entry.DurationMinutes ?? 0, locale) : t('availability.until', { time: formatUtcInDepartmentTime(entry.EndsOnUtc, timeZone, MOMENT, locale) });
  const effective = weekly ? effectiveLabel(t, entry, locale) : '';
  const sourceKey = availabilitySourceKey(entry.Source);
  const response = entry.Kind === AvailabilityKind.Standby && entry.ResponseMinutes !== null && entry.ResponseMinutes !== undefined ? t('availability.response', { minutes: entry.ResponseMinutes }) : '';

  return (
    <Pressable
      onPress={() => onOpen(entry.MemberAvailabilityId)}
      accessibilityRole="button"
      accessibilityLabel={[t(kind.key), title, hours].join(', ')}
      className="mb-2 min-h-[44px] rounded-lg border border-outline-100 bg-background-0 p-3"
      testID={`availability-window-${entry.MemberAvailabilityId}`}
    >
      <VStack space="xs">
        <HStack space="sm" className="items-center">
          <Badge action={kind.action} size="sm">
            <BadgeText>{t(kind.key)}</BadgeText>
          </Badge>
          <Text className="flex-1 font-semibold text-typography-900">{title}</Text>
        </HStack>
        <Text size="sm" className="text-typography-700">
          {hours}
        </Text>
        {effective ? (
          <Text size="xs" className="text-typography-600">
            {effective}
          </Text>
        ) : null}
        {response ? (
          <Text size="xs" className="text-typography-600" testID={`availability-window-response-${entry.MemberAvailabilityId}`}>
            {response}
          </Text>
        ) : null}
        {sourceKey ? (
          <Text size="xs" className="text-typography-500">
            {t(sourceKey)}
          </Text>
        ) : null}
      </VStack>
    </Pressable>
  );
};
