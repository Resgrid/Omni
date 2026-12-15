import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { useTranslation } from '@resgrid/i18n';
import type { CoverageNeedResultData } from '@resgrid/models';
import { Badge, BadgeText, HStack, Pressable, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { coverageNeedLabel } from '../lib/coverage-format';

export interface CoverageNeedCardProps {
  need: CoverageNeedResultData;
  /** The department's zone (the shift's hours show in it). */
  timeZone: string | null;
  onOpen: (shiftDayId: number) => void;
}

const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };

/** One need short on a shift day: the shift and its hours, what is short, filled of required, how many short and how many are available. */
export const CoverageNeedCard: React.FC<CoverageNeedCardProps> = ({ need, timeZone, onOpen }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const what = coverageNeedLabel(t, need);
  const hours = `${formatUtcInDepartmentTime(need.StartsOn, timeZone, TIME, locale)} – ${formatUtcInDepartmentTime(need.EndsOn, timeZone, TIME, locale)}`;
  const testKey = `${need.ShiftDayId}-${need.Kind}-${need.GroupId ?? 0}-${need.RoleId ?? 0}-${need.PositionId ?? 0}`;

  return (
    <Pressable
      onPress={() => onOpen(need.ShiftDayId)}
      accessibilityRole="button"
      accessibilityLabel={[need.ShiftName ?? '', what, t('coverage.short', { count: need.Shortfall })].join(', ')}
      accessibilityHint={t('coverage.open_day')}
      className="mb-2 min-h-[44px] rounded-lg border border-outline-100 bg-background-0 p-3"
      testID={`coverage-need-${testKey}`}
    >
      <VStack space="xs">
        <HStack space="sm" className="items-center">
          <Text className="flex-1 font-semibold text-typography-900">{need.ShiftName || t('coverage.shift')}</Text>
          <Badge action="error" size="sm">
            <BadgeText>{t('coverage.short', { count: need.Shortfall })}</BadgeText>
          </Badge>
        </HStack>
        <Text size="sm" className="text-typography-800">
          {what}
        </Text>
        <Text size="xs" className="text-typography-600">
          {[hours, t('coverage.filled', { filled: need.Filled, required: need.Required }), t('coverage.available', { count: need.AvailableCount })].join(' · ')}
        </Text>
        {need.AlertId ? (
          <HStack>
            <Badge action="warning" size="sm" testID={`coverage-need-alert-${testKey}`}>
              <BadgeText>{t('coverage.alerted')}</BadgeText>
            </Badge>
          </HStack>
        ) : null}
      </VStack>
    </Pressable>
  );
};
