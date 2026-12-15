import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { formatRotationDate } from '@resgrid/features/rotations';
import { useTranslation } from '@resgrid/i18n';
import { AvailabilityKind, type TeamAvailabilityDayData, type TeamAvailabilityWindowData } from '@resgrid/models';
import { Badge, BadgeText, HStack, Text, VStack } from '@resgrid/ui';
import React, { useMemo } from 'react';

import { availabilityKindLabel } from '../lib/availability-format';
import { AvailabilitySectionHeader } from './availability-list';

export interface TeamAvailabilityDayProps {
  day: TeamAvailabilityDayData;
  /** The department's zone (the windows' hours show in it). */
  timeZone: string | null;
}

const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };

const byName = (a: TeamAvailabilityWindowData, b: TeamAvailabilityWindowData): number => (a.Name ?? '').localeCompare(b.Name ?? '') || a.Kind - b.Kind || a.StartsOnUtc.localeCompare(b.StartsOnUtc);

/** One day of the team view (read only): how many members are available, unavailable, preferring or on stand-by, and each window. */
export const TeamAvailabilityDay: React.FC<TeamAvailabilityDayProps> = ({ day, timeZone }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const windows = useMemo(() => [...day.Windows].sort(byName), [day.Windows]);

  return (
    <VStack testID={`availability-team-day-${day.Date}`}>
      <AvailabilitySectionHeader title={formatRotationDate(day.Date, locale)} />
      <Text size="xs" className="mb-2 text-typography-600" testID={`availability-team-counts-${day.Date}`}>
        {t('availability.team.counts', { available: day.Available, unavailable: day.Unavailable, preferred: day.Preferred, standby: day.Standby })}
      </Text>
      {windows.map((entry) => {
        const kind = availabilityKindLabel(entry.Kind);
        const hours = `${formatUtcInDepartmentTime(entry.StartsOnUtc, timeZone, TIME, locale)} – ${formatUtcInDepartmentTime(entry.EndsOnUtc, timeZone, TIME, locale)}`;
        const response = entry.Kind === AvailabilityKind.Standby && entry.ResponseMinutes !== null && entry.ResponseMinutes !== undefined ? t('availability.response', { minutes: entry.ResponseMinutes }) : '';
        const details = [hours, entry.IsRecurring ? t('availability.team.weekly') : '', response].filter(Boolean).join(' · ');

        return (
          <HStack
            key={`${entry.MemberAvailabilityId}-${entry.StartsOnUtc}`}
            space="sm"
            className="mb-2 min-h-[44px] items-center rounded-lg border border-outline-100 bg-background-0 p-3"
            testID={`availability-team-${day.Date}-${entry.MemberAvailabilityId}`}
          >
            <VStack className="flex-1">
              <Text size="sm" className="font-semibold text-typography-900">
                {entry.Name || t('availability.team.member')}
              </Text>
              <Text size="xs" className="text-typography-600">
                {details}
              </Text>
            </VStack>
            <Badge action={kind.action} size="sm">
              <BadgeText>{t(kind.key)}</BadgeText>
            </Badge>
          </HStack>
        );
      })}
    </VStack>
  );
};
