import { useTranslation } from '@resgrid/i18n';
import type { BidOptionView } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, HStack, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { bidOptionLabel } from '../lib/shift-bid-format';

export interface BidOptionRowProps {
  option: BidOptionView;
  /** Pick is offered: the member's turn, the server's `CanPick`, and the module writable. */
  canPick: boolean;
  /** This option's pick is being sent. */
  isPicking: boolean;
  /** Another pick or finish is being sent: no second one starts. */
  isBusy: boolean;
  onPick: (option: BidOptionView) => void;
}

/** One choice of a shift, position or relief round: its name, the places left, and Pick on the member's turn. */
export const BidOptionRow: React.FC<BidOptionRowProps> = ({ option, canPick, isPicking, isBusy, onPick }) => {
  const { t } = useTranslation();
  const label = bidOptionLabel(t, option);
  const left = option.PlacesLeft;
  const places = left === null || left === undefined ? t('shift_bids.no_limit') : left > 0 ? t('shift_bids.places_left_count', { count: left }) : t('shift_bids.full');

  return (
    <HStack space="sm" className="min-h-[44px] items-center rounded-xl border border-outline-200 bg-background-0 p-3" testID={`shift-bid-option-${option.OptionId}`}>
      <VStack className="flex-1" space="xs">
        <Text className="font-semibold text-typography-900" numberOfLines={2}>
          {label}
        </Text>
        <Text size="sm" className={left === 0 ? 'text-error-600' : 'text-typography-600'} testID={`shift-bid-option-${option.OptionId}-places`}>
          {places}
        </Text>
      </VStack>
      {canPick ? (
        <Button size="sm" className="min-h-[44px]" onPress={() => onPick(option)} isDisabled={isBusy} accessibilityLabel={t('shift_bids.pick_option', { name: label })} testID={`shift-bid-option-${option.OptionId}-pick`}>
          {isPicking ? <ButtonSpinner /> : null}
          <ButtonText>{t('shift_bids.pick')}</ButtonText>
        </Button>
      ) : null}
    </HStack>
  );
};
