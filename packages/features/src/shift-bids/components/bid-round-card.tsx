import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { useTranslation } from '@resgrid/i18n';
import type { BidRoundSummaryView } from '@resgrid/models';
import { Badge, BadgeText, HStack, Pressable, Text, useThemeColors, View, VStack } from '@resgrid/ui';
import { ChevronRight, Hourglass } from 'lucide-react-native';
import React from 'react';

import { bidderStateKey, bidRoundKindKey, bidRoundStatusAction, bidRoundStatusKey } from '../lib/shift-bid-format';

export interface BidRoundCardProps {
  round: BidRoundSummaryView;
  timeZone: string | null;
  onOpen: (round: BidRoundSummaryView) => void;
}

/** When a turn ends, in department time ("Tue 14:30"). */
const TURN_DUE_FORMAT: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };

/** A round in My bid rounds: its name, kind and status, my place and state, the round's progress, and "Your turn — ends …" on my turn. */
export const BidRoundCard: React.FC<BidRoundCardProps> = ({ round, timeZone, onOpen }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const dueOn = formatUtcInDepartmentTime(round.MyTurnDueOn, timeZone, TURN_DUE_FORMAT, i18n.language);
  const turnText = dueOn ? t('shift_bids.your_turn_ends', { time: dueOn }) : t('shift_bids.your_turn_now');
  const place = round.MyPosition !== null && round.MyPosition !== undefined ? t('shift_bids.your_place', { place: round.MyPosition }) : null;
  const progress = t('shift_bids.round_progress', { finished: round.Finished, bidders: round.Bidders, picks: round.Picks });

  return (
    <Pressable
      onPress={() => onOpen(round)}
      accessibilityRole="button"
      accessibilityLabel={[round.Name, t(bidRoundKindKey(round.Kind)), t(bidRoundStatusKey(round.Status)), round.MyTurn ? turnText : null, place].filter(Boolean).join(', ')}
      className={round.MyTurn ? 'mb-2 min-h-[44px] rounded-xl border-2 border-primary-500 bg-background-0 p-3' : 'mb-2 min-h-[44px] rounded-xl border border-outline-200 bg-background-0 p-3'}
      testID={`shift-bid-round-${round.RoundId}`}
    >
      <HStack space="sm" className="items-center">
        <VStack className="flex-1" space="xs">
          <Text className="font-semibold text-typography-900" numberOfLines={2}>
            {round.Name}
          </Text>
          <HStack space="xs" className="flex-wrap items-center">
            <Badge action="muted" size="sm">
              <BadgeText>{t(bidRoundKindKey(round.Kind))}</BadgeText>
            </Badge>
            <Badge action={bidRoundStatusAction(round.Status)} size="sm">
              <BadgeText>{t(bidRoundStatusKey(round.Status))}</BadgeText>
            </Badge>
          </HStack>
          {round.MyTurn ? (
            <HStack space="xs" className="items-center rounded-lg bg-primary-50 px-2 py-1" testID={`shift-bid-round-${round.RoundId}-turn`}>
              <View>
                <Hourglass size={14} color={colors.primary} />
              </View>
              <Text size="sm" className="flex-1 font-semibold text-primary-700">
                {turnText}
              </Text>
            </HStack>
          ) : null}
          <Text size="sm" className="text-typography-600">
            {[place, round.MyState !== null && round.MyState !== undefined ? t(bidderStateKey(round.MyState)) : null].filter(Boolean).join(' · ')}
          </Text>
          <Text size="sm" className="text-typography-500">
            {progress}
          </Text>
        </VStack>
        <View>
          <ChevronRight size={18} color={colors.icon} />
        </View>
      </HStack>
    </Pressable>
  );
};
