import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { formatVacancyWindow, labelOr, offerStatusKey, seatLabel } from '@resgrid/features/vacancies';
import { useTranslation } from '@resgrid/i18n';
import type { MyOfferHistoryData } from '@resgrid/models';
import { Badge, BadgeText, HStack, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { callbackChargeKey, callbackLabelOr, formatCallbackHours, formatCallbackMoment } from '../lib/callback-format';
import { callbackListName } from './callback-position-card';

export interface OfferHistoryRowProps {
  item: MyOfferHistoryData;
}

/**
 * One of the member's past offers (or a forced hire, made without an offer): the list it came from, the shift and seat, what became of
 * it, what was charged and the member's own place on the list when it was made.
 */
export const OfferHistoryRow: React.FC<OfferHistoryRowProps> = ({ item }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const testID = `callback-history-${item.CallbackListChargeId}`;
  const status = item.OfferStatus === null || item.OfferStatus === undefined ? '' : labelOr(t, offerStatusKey(item.OfferStatus), item.OfferStatusName);
  const charge = callbackLabelOr(t, callbackChargeKey(item.ChargeKind), item.ChargeKindName);
  const window = item.StartsOnUtc && item.EndsOnUtc ? formatVacancyWindow(item.StartsOnUtc, item.EndsOnUtc, timeZone, i18n.language) : '';

  const details = [
    charge,
    item.ChargeHours !== 0 ? t('callback_lists.hours', { hours: formatCallbackHours(item.ChargeHours, i18n.language) }) : '',
    item.ChargeMoves ? t('callback_lists.moved_down') : '',
    item.ListRank !== null && item.ListRank !== undefined && item.ListRank > 0 ? t('callback_lists.offered_at_place', { rank: item.ListRank }) : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <VStack space="xs" className="mb-2 rounded-xl border border-outline-100 bg-background-0 p-3" testID={testID}>
      <HStack className="items-start justify-between" space="sm">
        <VStack className="flex-1">
          <Text className="font-semibold text-typography-900">{item.ShiftName?.trim() || callbackListName(t, item)}</Text>
          <Text size="sm" className="text-typography-700">
            {seatLabel(t, item)}
          </Text>
        </VStack>
        {status ? (
          <Badge action="muted" size="sm" testID={`${testID}-status`}>
            <BadgeText>{status}</BadgeText>
          </Badge>
        ) : null}
      </HStack>
      {window ? (
        <Text size="sm" className="text-typography-800" testID={`${testID}-window`}>
          {window}
        </Text>
      ) : null}
      <Text size="xs" className="text-typography-600" testID={`${testID}-charge`}>
        {details}
      </Text>
      <Text size="xs" className="text-typography-500">
        {[item.ShiftName?.trim() ? callbackListName(t, item) : '', formatCallbackMoment(item.ChargedOnUtc, timeZone, i18n.language)].filter(Boolean).join(' · ')}
      </Text>
    </VStack>
  );
};
