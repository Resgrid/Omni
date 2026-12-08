import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { VacancyData } from '@resgrid/models';
import { Badge, BadgeText, HStack, Pressable, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { formatVacancyWindow, labelOr, seatLabel, vacancyCauseKey, vacancyStatusAction, vacancyStatusKey } from '../lib/vacancy-format';

export interface VacancyRowProps {
  vacancy: VacancyData;
  onOpen: (staffingVacancyId: number) => void;
}

/** One vacancy on the manager board: shift and seat, its window, why it is open, who it replaces or who filled it, and its status. */
export const VacancyRow: React.FC<VacancyRowProps> = ({ vacancy, onOpen }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const testID = `vacancies-row-${vacancy.StaffingVacancyId}`;
  const status = labelOr(t, vacancyStatusKey(vacancy.Status), vacancy.StatusName);
  const cause = labelOr(t, vacancyCauseKey(vacancy.Cause), vacancy.CauseName);
  const who = vacancy.FilledByName?.trim() ? t('vacancies.filled_by_name', { name: vacancy.FilledByName.trim() }) : vacancy.ReplacesName?.trim() ? t('vacancies.replaces_name', { name: vacancy.ReplacesName.trim() }) : '';
  const title = vacancy.ShiftName?.trim() || t('vacancies.no_shift');

  return (
    <Pressable
      onPress={() => onOpen(vacancy.StaffingVacancyId)}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${status}`}
      className="mb-2 min-h-[44px] rounded-xl border border-outline-100 bg-background-0 p-3"
      testID={testID}
    >
      <VStack space="xs">
        <HStack className="items-start justify-between" space="sm">
          <VStack className="flex-1">
            <Text className="font-semibold text-typography-900">{title}</Text>
            <Text size="sm" className="text-typography-700">
              {seatLabel(t, vacancy)}
            </Text>
          </VStack>
          {status ? (
            <Badge action={vacancyStatusAction(vacancy.Status)} size="sm" testID={`${testID}-status`}>
              <BadgeText>{status}</BadgeText>
            </Badge>
          ) : null}
        </HStack>
        <Text size="sm" className="text-typography-800">
          {formatVacancyWindow(vacancy.StartsOnUtc, vacancy.EndsOnUtc, timeZone, i18n.language)}
        </Text>
        <Text size="xs" className="text-typography-600" testID={`${testID}-details`}>
          {[cause, who].filter(Boolean).join(' · ')}
        </Text>
      </VStack>
    </Pressable>
  );
};
