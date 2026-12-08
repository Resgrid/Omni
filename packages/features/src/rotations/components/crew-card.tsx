import { useTranslation } from '@resgrid/i18n';
import type { RotationCrewData } from '@resgrid/models';
import { Badge, BadgeText, HStack, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { crewDuty, crewDutyAction, crewDutyKey, crewNextWorkDay, crewSubtitle, formatRotationDate } from '../lib/rotation-format';

export interface CrewCardProps {
  crew: RotationCrewData;
}

/** One crew: its label, shift and pattern, whether it is on duty now, works today or is off, its next work day and member count. */
export const CrewCard: React.FC<CrewCardProps> = ({ crew }) => {
  const { t, i18n } = useTranslation();
  const duty = crewDuty(crew);
  const subtitle = crewSubtitle(crew);
  const next = formatRotationDate(crewNextWorkDay(crew), i18n.language);
  const testID = `rotations-crew-${crew.ShiftId}-${crew.Crew}`;

  return (
    <VStack space="xs" className="rounded-xl border border-outline-100 bg-background-0 p-3" testID={testID}>
      <HStack className="items-center justify-between" space="sm">
        <Text className="flex-1 font-semibold text-typography-900" accessibilityRole="header">
          {t('rotations.crew_title', { crew: crew.Crew })}
        </Text>
        <Badge action={crewDutyAction(duty)} size="sm" testID={`${testID}-duty`}>
          <BadgeText>{t(crewDutyKey(duty))}</BadgeText>
        </Badge>
      </HStack>
      {subtitle ? (
        <Text size="sm" className="text-typography-700">
          {subtitle}
        </Text>
      ) : null}
      <HStack className="flex-wrap items-center justify-between" space="sm">
        {next ? (
          <Text size="xs" className="text-typography-600" testID={`${testID}-next`}>
            {t('rotations.next_work_day', { date: next })}
          </Text>
        ) : null}
        <Text size="xs" className="text-typography-600" testID={`${testID}-members`}>
          {t('rotations.member_count', { count: crew.MemberCount })}
        </Text>
      </HStack>
    </VStack>
  );
};
