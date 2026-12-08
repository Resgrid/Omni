import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { formatRotationDate } from '@resgrid/features/rotations';
import { useTranslation } from '@resgrid/i18n';
import type { CoverageAlertResultData } from '@resgrid/models';
import { Badge, BadgeText, HStack, Pressable, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { coverageNeedLabel } from '../lib/coverage-format';

export interface CoverageAlertCardProps {
  alert: CoverageAlertResultData;
  /** The department's zone (moments show in it). */
  timeZone: string | null;
  onOpen: (shiftDayId: number) => void;
}

const MOMENT: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };

/** One open shortfall alert: the shift day, what is short and by how many, since when, and whether supervisors were told. */
export const CoverageAlertCard: React.FC<CoverageAlertCardProps> = ({ alert, timeZone, onOpen }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const what = coverageNeedLabel(t, alert);
  const notified = alert.NotifiedOn ? t('coverage.alert.notified', { time: formatUtcInDepartmentTime(alert.NotifiedOn, timeZone, MOMENT, locale) }) : t('coverage.alert.not_notified');

  return (
    <Pressable
      onPress={() => onOpen(alert.ShiftDayId)}
      accessibilityRole="button"
      accessibilityLabel={[alert.ShiftName ?? '', formatRotationDate(alert.Day, locale), what].join(', ')}
      accessibilityHint={t('coverage.open_day')}
      className="mb-2 min-h-[44px] rounded-lg border border-outline-100 bg-background-0 p-3"
      testID={`coverage-alert-${alert.AlertId}`}
    >
      <VStack space="xs">
        <HStack space="sm" className="items-center">
          <Text className="flex-1 font-semibold text-typography-900">{alert.ShiftName || t('coverage.shift')}</Text>
          <Badge action="error" size="sm">
            <BadgeText>{t('coverage.short', { count: alert.Shortfall })}</BadgeText>
          </Badge>
        </HStack>
        <Text size="sm" className="text-typography-800">
          {`${formatRotationDate(alert.Day, locale)} · ${what}`}
        </Text>
        <Text size="xs" className="text-typography-600">
          {[t('coverage.filled', { filled: alert.Filled, required: alert.Required }), t('coverage.alert.first_seen', { time: formatUtcInDepartmentTime(alert.FirstSeenOn, timeZone, MOMENT, locale) })].join(' · ')}
        </Text>
        <Text size="xs" className="text-typography-500" testID={`coverage-alert-notified-${alert.AlertId}`}>
          {notified}
        </Text>
      </VStack>
    </Pressable>
  );
};
