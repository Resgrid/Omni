import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { MyOfferData } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonSpinner, ButtonText, HStack, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { formatVacancyMoment, formatVacancyWindow, labelOr, seatLabel, vacancyCauseKey } from '../lib/vacancy-format';

/** Which answer is on its way (its button shows the spinner; both are held back). */
export type OfferAnswering = 'accept' | 'decline' | null;

interface AnswerButtonsProps {
  answering: OfferAnswering;
  /** Another offer is being answered: these wait too. */
  isDisabled: boolean;
  onAnswer: (accept: boolean) => void;
  testID: string;
}

const AnswerButtons: React.FC<AnswerButtonsProps> = ({ answering, isDisabled, onAnswer, testID }) => {
  const { t } = useTranslation();
  const held = isDisabled || answering !== null;

  return (
    <HStack space="sm" className="mt-1">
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
      <Button action="positive" className="min-h-[44px] flex-1" onPress={() => onAnswer(true)} isDisabled={held} accessibilityState={{ disabled: held, busy: answering === 'accept' }} testID={`${testID}-accept`}>
        {answering === 'accept' ? <ButtonSpinner /> : null}
        <ButtonText>{t('vacancies.accept')}</ButtonText>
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
}

/** One open offer: the shift and seat, when it runs (department time), why it is open, when the offer ends, and Accept / Decline. */
export const OfferCard: React.FC<OfferCardProps> = ({ offer, highlighted = false, answering, isDisabled, onAnswer }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const testID = `vacancies-offer-${offer.VacancyOfferId}`;
  const cause = labelOr(t, vacancyCauseKey(offer.Cause));
  const expires = formatVacancyMoment(offer.ExpiresOn, timeZone, i18n.language);

  return (
    <VStack space="xs" className={`mb-3 rounded-xl border bg-background-0 p-3 ${highlighted ? 'border-primary-500' : 'border-outline-100'}`} testID={testID}>
      <HStack className="items-start justify-between" space="sm">
        <VStack className="flex-1">
          <Text className="font-semibold text-typography-900" accessibilityRole="header">
            {offer.ShiftName?.trim() || t('vacancies.no_shift')}
          </Text>
          <Text size="sm" className="text-typography-700" testID={`${testID}-seat`}>
            {seatLabel(t, offer)}
          </Text>
        </VStack>
        {cause ? (
          <Badge action="info" size="sm" testID={`${testID}-cause`}>
            <BadgeText>{cause}</BadgeText>
          </Badge>
        ) : null}
      </HStack>
      <Text size="sm" className="text-typography-800" testID={`${testID}-window`}>
        {formatVacancyWindow(offer.StartsOnUtc, offer.EndsOnUtc, timeZone, i18n.language)}
      </Text>
      {expires ? (
        <Text size="xs" className="font-medium text-warning-700" testID={`${testID}-expires`}>
          {t('vacancies.answer_by', { time: expires })}
        </Text>
      ) : null}
      <AnswerButtons answering={answering} isDisabled={isDisabled} onAnswer={(accept) => onAnswer(offer, accept)} testID={testID} />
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
