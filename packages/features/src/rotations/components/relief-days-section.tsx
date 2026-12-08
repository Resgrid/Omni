import { useTranslation } from '@resgrid/i18n';
import type { ReliefDayData, RotationCrewData } from '@resgrid/models';
import { Badge, BadgeText, HStack, RefreshFailedNotice, Text, VStack } from '@resgrid/ui';
import React, { useMemo } from 'react';

import { formatRotationDate } from '../lib/rotation-format';

export interface ReliefDaysSectionProps {
  /** The member's own relief days, soonest first (`myReliefDays`). */
  days: readonly ReliefDayData[];
  /** Names each day's shift. */
  crews: readonly RotationCrewData[];
  /** The relief days could not be read (none are kept). */
  failed: boolean;
  onRetry: () => Promise<void>;
  /** Relief rule id → the time-off type its days are granted as (`reliefTimeOffTypeNames`); rules without one are left out. */
  timeOffTypes?: ReadonlyMap<number, string>;
}

const NO_TYPES: ReadonlyMap<number, string> = new Map();

/**
 * My relief days: the days a relief (Kelly) rule takes the member off their crew's roster, with the time-off type the rule grants them as
 * (or "Booked as time off" when the day is an approved time-off request whose type is not known here); a cancelled one puts them back on.
 */
export const ReliefDaysSection: React.FC<ReliefDaysSectionProps> = ({ days, crews, failed, onRetry, timeOffTypes = NO_TYPES }) => {
  const { t, i18n } = useTranslation();
  const shiftNames = useMemo(() => new Map(crews.map((crew) => [crew.ShiftId, crew.ShiftName ?? ''])), [crews]);

  /** What the day is booked as: the rule's time-off type, or plain time off when only the request is known. Nothing on a cancelled day. */
  const bookedAs = (day: ReliefDayData): string | null => {
    if (day.Cancelled) return null;
    const type = timeOffTypes.get(day.ReliefRuleId);

    if (type) return t('rotations.relief.time_off_type', { type });

    return day.TimeOffRequestId ? t('rotations.relief.booked_time_off') : null;
  };

  return (
    <VStack space="sm" className="rounded-xl border border-outline-100 bg-background-0 p-3" testID="rotations-relief">
      <Text className="font-semibold text-typography-900" accessibilityRole="header">
        {t('rotations.relief.title')}
      </Text>
      {failed ? <RefreshFailedNotice message={t('rotations.relief.load_failed')} onRetry={onRetry} testID="rotations-relief-failed" /> : null}
      {days.length === 0 && !failed ? (
        <Text size="sm" className="text-typography-600" testID="rotations-relief-empty">
          {t('rotations.relief.empty')}
        </Text>
      ) : null}
      {days.map((day) => (
        <HStack key={day.ShiftReliefDayId} space="sm" className="min-h-[44px] items-center justify-between" testID={`rotations-relief-${day.ShiftReliefDayId}`}>
          <VStack className="flex-1">
            <Text size="sm" className={day.Cancelled ? 'font-medium text-typography-500 line-through' : 'font-medium text-typography-900'}>
              {formatRotationDate(day.Day, i18n.language) || day.Day}
            </Text>
            {shiftNames.get(day.ShiftId) ? (
              <Text size="xs" className="text-typography-600">
                {shiftNames.get(day.ShiftId)}
              </Text>
            ) : null}
            {bookedAs(day) ? (
              <Text size="xs" className="text-typography-600" testID={`rotations-relief-type-${day.ShiftReliefDayId}`}>
                {bookedAs(day)}
              </Text>
            ) : null}
          </VStack>
          {day.Cancelled ? (
            <Badge action="muted" size="sm" testID={`rotations-relief-cancelled-${day.ShiftReliefDayId}`}>
              <BadgeText>{t('rotations.relief.cancelled')}</BadgeText>
            </Badge>
          ) : null}
        </HStack>
      ))}
    </VStack>
  );
};
