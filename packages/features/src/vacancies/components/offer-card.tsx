import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { MyOfferData } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonSpinner, ButtonText, HStack, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { formatVacancyMoment, formatVacancyWindow, labelOr, offerAnswerMode, seatLabel, vacancyCauseKey } from '../lib/vacancy-format';

/** Which answer is on its way (its button shows the spinner; both are held back). */
export type OfferAnswering = 'accept' | 'decline' | null;

interface AnswerButtonsProps {
  answering: OfferAnswering;
  /** Another offer is being answered: these wait too. */
  isDisabled: boolean;
  onAnswer: (accept: boolean) => void;
  testID: string;
  /** The accept button's words (Accept, Place bid, Take this seat). */
  acceptKey?: string;
  /** A batch seat: only its accept shows (the batch's one Decline declines every seat). */
  acceptOnly?: boolean;
}

const AnswerButtons: React.FC<AnswerButtonsProps> = ({ answering, isDisabled, onAnswer, testID, acceptKey = 'vacancies.accept', acceptOnly = false }) => {
  const { t } = useTranslation();
  const held = isDisabled || answering !== null;

  return (
    <HStack space="sm" className="mt-1">
      {acceptOnly ? null : (
        <Button
          variant="outline"
          action="secondary"
          className="min-h-[44px] flex-1"
          onPress={() => onAnswer(false)}
          isDisabled={held}
          accessibilityState={{ disabled: held, busy: answering === 'decline' }}
          testID={`${testID}-decline`}
        >
          {answering === 'decline' ? <ButtonSpinner /> : null}
          <ButtonText>{t('vacancies.decline')}</ButtonText>
        </Button>
      )}
      <Button action="positive" className="min-h-[44px] flex-1" onPress={() => onAnswer(true)} isDisabled={held} accessibilityState={{ disabled: held, busy: answering === 'accept' }} testID={`${testID}-accept`}>
        {answering === 'accept' ? <ButtonSpinner /> : null}
        <ButtonText>{t(acceptKey)}</ButtonText>
      </Button>
    </HStack>
  );
};

export interface OfferCardProps {
  offer: MyOfferData;
  /** The offer a push opened the screen for: outlined so the member sees which one it was. */
  highlighted?: boolean;
  answering: OfferAnswering;
  isDisabled: boolean;
  onAnswer: (offer: MyOfferData, accept: boolean) => void;
  /** One seat of a Workforce Pro batch (inside its group): only "Take this seat" shows. */
  batched?: boolean;
}

/**
 * One open offer: the shift and seat, when it runs (department time), why it is open, when the offer ends, and Accept / Decline. A
 * Workforce Pro posting places a bid instead (and shows when bidding closes); once the bid is in there is nothing to answer until list
 * order awards the seat. A ranked or posting offer shows the member's own place on the list (never anyone else's).
 */
export const OfferCard: React.FC<OfferCardProps> = ({ offer, highlighted = false, answering, isDisabled, onAnswer, batched = false }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const testID = `vacancies-offer-${offer.VacancyOfferId}`;
  const cause = labelOr(t, vacancyCauseKey(offer.Cause));
  const mode = offerAnswerMode(offer);
  const expires = mode === 'answer' ? formatVacancyMoment(offer.ExpiresOn, timeZone, i18n.language) : '';
  const closes = mode === 'answer' ? '' : formatVacancyMoment(offer.PostingClosesOnUtc ?? offer.ExpiresOn, timeZone, i18n.language);
  const rank = offer.ListRank ?? null;
  const frame = batched ? 'border-t border-outline-100 pt-3' : `mb-3 rounded-xl border bg-background-0 p-3 ${highlighted ? 'border-primary-500' : 'border-outline-100'}`;

  return (
    <VStack space="xs" className={frame} testID={testID}>
      <HStack className="items-start justify-between" space="sm">
        <VStack className="flex-1">
          <Text className="font-semibold text-typography-900" accessibilityRole="header">
            {offer.ShiftName?.trim() || t('vacancies.no_shift')}
          </Text>
          <Text size="sm" className="text-typography-700" testID={`${testID}-seat`}>
            {seatLabel(t, offer)}
          </Text>
        </VStack>
        <VStack space="xs" className="items-end">
          {cause ? (
            <Badge action="info" size="sm" testID={`${testID}-cause`}>
              <BadgeText>{cause}</BadgeText>
            </Badge>
          ) : null}
          {mode === 'bid_in' ? (
            <Badge action="success" size="sm" testID={`${testID}-bid-in`}>
              <BadgeText>{t('vacancies.bid_in')}</BadgeText>
            </Badge>
          ) : null}
        </VStack>
      </HStack>
      <Text size="sm" className="text-typography-800" testID={`${testID}-window`}>
        {formatVacancyWindow(offer.StartsOnUtc, offer.EndsOnUtc, timeZone, i18n.language)}
      </Text>
      {rank !== null && rank > 0 ? (
        <Text size="xs" className="text-typography-600" testID={`${testID}-rank`}>
          {t('vacancies.list_rank', { rank })}
        </Text>
      ) : null}
      {expires ? (
        <Text size="xs" className="font-medium text-warning-700" testID={`${testID}-expires`}>
          {t('vacancies.answer_by', { time: expires })}
        </Text>
      ) : null}
      {closes ? (
        <Text size="xs" className="font-medium text-warning-700" testID={`${testID}-closes`}>
          {t('vacancies.bidding_closes', { time: closes })}
        </Text>
      ) : null}
      {mode === 'answer' ? null : (
        <Text size="xs" className="text-typography-600" testID={`${testID}-bid-help`}>
          {t(mode === 'bid_in' ? 'vacancies.bid_in_help' : 'vacancies.bid_help')}
        </Text>
      )}
      {mode === 'bid_in' ? null : (
        <AnswerButtons
          answering={answering}
          isDisabled={isDisabled}
          onAnswer={(accept) => onAnswer(offer, accept)}
          testID={testID}
          acceptKey={batched ? 'vacancies.take_seat' : mode === 'bid' ? 'vacancies.place_bid' : 'vacancies.accept'}
          acceptOnly={batched}
        />
      )}
    </VStack>
  );
};

export interface BatchOfferGroupProps {
  offers: MyOfferData[];
  /** The seat a push opened the screen for: the group is outlined. */
  highlighted?: boolean;
  /** Which seat is being answered, and how (a Decline is the whole batch's). */
  answering: { offerId: number; accept: boolean } | null;
  isDisabled: boolean;
  onAnswer: (offer: MyOfferData, accept: boolean) => void;
}

/**
 * A Workforce Pro multi-vacancy callback: one card for the batch's seats. The member picks one seat (accepting it withdraws the others);
 * the one Decline declines every seat, as Core does.
 */
export const BatchOfferGroup: React.FC<BatchOfferGroupProps> = ({ offers, highlighted = false, answering, isDisabled, onAnswer }) => {
  const { t } = useTranslation();
  const [first] = offers;

  if (!first) return null;
  const testID = `vacancies-batch-${first.VacancyOfferId}`;
  const declining = answering !== null && !answering.accept && offers.some((offer) => offer.VacancyOfferId === answering.offerId);
  const held = isDisabled || answering !== null;

  return (
    <VStack space="sm" className={`mb-3 rounded-xl border bg-background-0 p-3 ${highlighted ? 'border-primary-500' : 'border-outline-100'}`} testID={testID}>
      <VStack space="xs">
        <Text className="font-semibold text-typography-900" accessibilityRole="header">
          {t('vacancies.batch_title', { count: offers.length })}
        </Text>
        <Text size="sm" className="text-typography-700" testID={`${testID}-help`}>
          {t('vacancies.batch_help')}
        </Text>
      </VStack>
      {offers.map((offer) => (
        <OfferCard key={offer.VacancyOfferId} offer={offer} batched answering={answering?.offerId === offer.VacancyOfferId && answering.accept ? 'accept' : null} isDisabled={held} onAnswer={onAnswer} />
      ))}
      <Button variant="outline" action="secondary" className="min-h-[44px]" onPress={() => onAnswer(first, false)} isDisabled={held} accessibilityState={{ disabled: held, busy: declining }} testID={`${testID}-decline`}>
        {declining ? <ButtonSpinner /> : null}
        <ButtonText>{t('vacancies.decline_all')}</ButtonText>
      </Button>
    </VStack>
  );
};

export interface TokenOfferCardProps {
  answering: OfferAnswering;
  isDisabled: boolean;
  onAnswer: (accept: boolean) => void;
}

/**
 * The offer a `VO:` push named when it is not among My offers (answered elsewhere, ended, or not read yet): answered by its token, and Core
 * says what became of it.
 */
export const TokenOfferCard: React.FC<TokenOfferCardProps> = ({ answering, isDisabled, onAnswer }) => {
  const { t } = useTranslation();

  return (
    <VStack space="xs" className="mb-3 rounded-xl border border-primary-500 bg-background-0 p-3" testID="vacancies-token-offer">
      <Text className="font-semibold text-typography-900" accessibilityRole="header">
        {t('vacancies.token_offer')}
      </Text>
      <AnswerButtons answering={answering} isDisabled={isDisabled} onAnswer={onAnswer} testID="vacancies-token-offer" />
    </VStack>
  );
};
