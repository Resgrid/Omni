import { useTranslation } from '@resgrid/i18n';
import { type BidPickView, ShiftBidPickKind } from '@resgrid/models';
import { Badge, BadgeText, HStack, Text, VStack } from '@resgrid/ui';
import React, { useMemo } from 'react';

import { bidReasonKey, formatBidDayRange, myBidLedger } from '../lib/shift-bid-format';

export interface BidPicksListProps {
  picks: readonly BidPickView[];
  /** A vacation round: picks are days, not options. */
  vacation: boolean;
}

/** What a ledger row says: the days or option picked, finishing early, or being skipped (with why). */
const usePickText = (): ((pick: BidPickView, vacation: boolean) => string) => {
  const { t, i18n } = useTranslation();

  return (pick, vacation) => {
    if (pick.Kind === ShiftBidPickKind.Pick) {
      if (vacation) return formatBidDayRange(pick.StartDate, pick.EndDate, i18n.language) || t('shift_bids.pick');

      return pick.OptionLabel?.trim() || t('shift_bids.option');
    }

    const reason = bidReasonKey(pick.Reason);
    const what = pick.Kind === ShiftBidPickKind.Pass ? t('shift_bids.pick_kind.pass') : t('shift_bids.pick_kind.skip');

    return reason ? `${what} (${t(reason)})` : what;
  };
};

/** The member's own picks in the round, in order: voided picks are marked, and finishing early or being skipped shows why. */
export const BidPicksList: React.FC<BidPicksListProps> = ({ picks, vacation }) => {
  const { t } = useTranslation();
  const rows = useMemo(() => myBidLedger(picks), [picks]);
  const pickText = usePickText();

  return (
    <VStack space="xs" testID="shift-bid-my-picks">
      <Text className="text-sm font-semibold uppercase text-typography-600" accessibilityRole="header">
        {t('shift_bids.your_picks')}
      </Text>
      {rows.length === 0 ? (
        <Text size="sm" className="text-typography-500" testID="shift-bid-my-picks-none">
          {t('shift_bids.no_picks')}
        </Text>
      ) : (
        rows.map((pick) => (
          <HStack key={pick.PickId} space="sm" className="min-h-[44px] items-center rounded-xl border border-outline-200 bg-background-0 px-3 py-2" testID={`shift-bid-pick-${pick.PickId}`}>
            <Text className={pick.Voided ? 'flex-1 text-typography-500 line-through' : 'flex-1 text-typography-900'}>{pickText(pick, vacation)}</Text>
            {pick.Voided ? (
              <Badge action="muted" size="sm">
                <BadgeText>{t('shift_bids.voided')}</BadgeText>
              </Badge>
            ) : null}
          </HStack>
        ))
      )}
    </VStack>
  );
};
