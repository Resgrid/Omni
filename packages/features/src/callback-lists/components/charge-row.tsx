import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { MyCallbackChargeData } from '@resgrid/models';
import { Badge, BadgeText, HStack, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { callbackChargeKey, callbackLabelOr, formatCallbackHours, formatCallbackMoment, isVoidCharge } from '../lib/callback-format';

export interface ChargeRowProps {
  charge: MyCallbackChargeData;
}

/** One of the member's own ledger rows on a list: what it records, the hours charged, whether it moved them down, voided or corrected, and when. */
export const ChargeRow: React.FC<ChargeRowProps> = ({ charge }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const testID = `callback-charge-${charge.CallbackListChargeId}`;
  const voided = charge.IsVoided || isVoidCharge(charge.Flags);
  const details = [charge.Hours !== 0 ? t('callback_lists.hours', { hours: formatCallbackHours(charge.Hours, i18n.language) }) : '', charge.Moves ? t('callback_lists.moved_down') : ''].filter(Boolean).join(' · ');

  return (
    <VStack space="xs" className="mb-2 rounded-lg border border-outline-100 bg-background-0 p-3" testID={testID}>
      <HStack className="items-center justify-between" space="sm">
        <Text size="sm" className={`flex-1 font-medium ${voided ? 'text-typography-500 line-through' : 'text-typography-900'}`} testID={`${testID}-kind`}>
          {callbackLabelOr(t, callbackChargeKey(charge.Kind), charge.KindName)}
        </Text>
        {voided ? (
          <Badge action="muted" size="sm" testID={`${testID}-voided`}>
            <BadgeText>{t('callback_lists.voided')}</BadgeText>
          </Badge>
        ) : charge.IsCorrected ? (
          <Badge action="warning" size="sm" testID={`${testID}-corrected`}>
            <BadgeText>{t('callback_lists.corrected')}</BadgeText>
          </Badge>
        ) : null}
      </HStack>
      {details ? (
        <Text size="xs" className="text-typography-700" testID={`${testID}-details`}>
          {details}
        </Text>
      ) : null}
      <Text size="xs" className="text-typography-500">
        {formatCallbackMoment(charge.OccurredUtc, timeZone, i18n.language)}
      </Text>
    </VStack>
  );
};
