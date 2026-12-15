import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { MyCallbackPositionData } from '@resgrid/models';
import { Badge, BadgeText, HStack, Pressable, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { callbackLabelOr, callbackListStyleKey, fillKindsLabel, formatCallbackDate, formatCallbackHours } from '../lib/callback-format';

type Translate = (key: string, options?: Record<string, string | number>) => string;

/** The member's place in words: "3 of 12", Exempt, or Not ranked (place 0 while not eligible). */
export const callbackPlaceLabel = (t: Translate, position: Pick<MyCallbackPositionData, 'IsExempt' | 'Position' | 'RankedMembers'>): string => {
  if (position.IsExempt) return t('callback_lists.exempt');

  return position.Position > 0 ? t('callback_lists.of_total', { position: position.Position, total: position.RankedMembers }) : t('callback_lists.not_ranked');
};

/** The list's name, or words for a list Core sent without one. */
export const callbackListName = (t: Translate, list: { ListName?: string | null }): string => list.ListName?.trim() || t('callback_lists.unnamed_list');

export interface CallbackPositionSummaryProps {
  position: MyCallbackPositionData;
  testID: string;
}

/** The member's own place, tier, hours this period and when the period started (never anyone else's). */
export const CallbackPositionSummary: React.FC<CallbackPositionSummaryProps> = ({ position, testID }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const period = formatCallbackDate(position.PeriodStartedOn, timeZone, i18n.language);

  return (
    <VStack space="xs">
      <HStack className="items-center" space="sm">
        <Text className="text-lg font-semibold text-typography-900" testID={`${testID}-place`}>
          {callbackPlaceLabel(t, position)}
        </Text>
        {position.Tier > 0 ? (
          <Badge action="muted" size="sm" testID={`${testID}-tier`}>
            <BadgeText>{t('callback_lists.tier', { tier: position.Tier })}</BadgeText>
          </Badge>
        ) : null}
      </HStack>
      <Text size="sm" className="text-typography-700" testID={`${testID}-hours`}>
        {t('callback_lists.hours_this_period', { hours: formatCallbackHours(position.Hours, i18n.language) })}
      </Text>
      {period ? (
        <Text size="xs" className="text-typography-500" testID={`${testID}-period`}>
          {t('callback_lists.period_started', { date: period })}
        </Text>
      ) : null}
    </VStack>
  );
};

export interface CallbackPositionCardProps {
  position: MyCallbackPositionData;
  onOpen: (callbackListId: number) => void;
}

/** One list the member is on: its name and kind, and their own place ("3 of 12"), tier, hours and period start. Opens its history. */
export const CallbackPositionCard: React.FC<CallbackPositionCardProps> = ({ position, onOpen }) => {
  const { t } = useTranslation();
  const testID = `callback-list-${position.CallbackListId}`;
  const name = callbackListName(t, position);
  const kind = [callbackLabelOr(t, callbackListStyleKey(position.Style), position.StyleName), fillKindsLabel(t, position.FillKinds)].filter(Boolean).join(' · ');

  return (
    <Pressable
      onPress={() => onOpen(position.CallbackListId)}
      accessibilityRole="button"
      accessibilityLabel={t('callback_lists.open_list', { name })}
      className="mb-2 min-h-[44px] rounded-xl border border-outline-100 bg-background-0 p-3"
      testID={testID}
    >
      <VStack space="xs">
        <VStack>
          <Text className="font-semibold text-typography-900">{name}</Text>
          {kind ? (
            <Text size="xs" className="text-typography-600" testID={`${testID}-kind`}>
              {kind}
            </Text>
          ) : null}
        </VStack>
        <CallbackPositionSummary position={position} testID={testID} />
      </VStack>
    </Pressable>
  );
};
