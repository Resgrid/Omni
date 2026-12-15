import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { RecallKind, type RecallResultData, RecallStatus } from '@resgrid/models';
import { Badge, BadgeText, HStack, Pressable, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { formatRecallMoment, recallKindKey } from '../lib/recall-format';

export interface RecallRowProps {
  recall: RecallResultData;
  onOpen: (recallId: number) => void;
}

/** One recall in the Start Recall holder's list: emergency or poll, its message, when it started or closed, and how many were asked. */
export const RecallRow: React.FC<RecallRowProps> = ({ recall, onOpen }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const testID = `recall-row-${recall.RecallId}`;
  const open = recall.Status === RecallStatus.Open;
  const closed = formatRecallMoment(recall.ClosedOn, timeZone, i18n.language);
  const message = recall.Message?.trim() || t(recallKindKey(recall.Kind));

  return (
    <Pressable onPress={() => onOpen(recall.RecallId)} accessibilityRole="button" accessibilityLabel={message} className="mb-2 min-h-[44px] rounded-xl border border-outline-100 bg-background-0 p-3" testID={testID}>
      <VStack space="xs">
        <HStack className="items-center justify-between" space="sm">
          <Badge action={recall.Kind === RecallKind.Emergency ? 'error' : 'info'} size="sm">
            <BadgeText>{t(recallKindKey(recall.Kind))}</BadgeText>
          </Badge>
          <Badge action={open ? 'success' : 'muted'} size="sm" testID={`${testID}-status`}>
            <BadgeText>{t(open ? 'recall.status.open' : 'recall.status.closed')}</BadgeText>
          </Badge>
        </HStack>
        <Text className="font-semibold text-typography-900">{message}</Text>
        <Text size="xs" className="text-typography-600">
          {[formatRecallMoment(recall.StartedOn, timeZone, i18n.language), closed ? t('recall.closed_at', { time: closed }) : '', t('recall.recipients', { count: recall.Recipients })].filter(Boolean).join(' · ')}
        </Text>
      </VStack>
    </Pressable>
  );
};
