import { type RecallAnswerTarget, useRecallsStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { type MyRecallResultData, RecallAnswer, RecallKind } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonSpinner, ButtonText, HStack, Input, InputField, showToast, Text, VStack } from '@resgrid/ui';
import React, { useEffect, useState } from 'react';

import { formatRecallMoment, parseEtaMinutes, recallAnswerAction, recallAnswerKey, recallErrorKey, recallKindKey } from '../lib/recall-format';

type Answering = 'coming' | 'cant' | null;

interface AnswerControlsProps {
  target: RecallAnswerTarget;
  /** Emergency recall or deployment poll (Coming reads "Available" on a poll). */
  kind: number;
  /** The ETA already given, to start the field from. */
  etaMinutes?: number | null;
  /** The token card (no recall read yet): after Core answers, the caller drops it. */
  onAnswered?: () => void;
  testID: string;
}

/** Coming (with an optional ETA, 0–720 minutes) or Can't come; the answer can change while the recall is open. */
const AnswerControls: React.FC<AnswerControlsProps> = ({ target, kind, etaMinutes, onAnswered, testID }) => {
  const { t } = useTranslation();
  const [eta, setEta] = useState(etaMinutes === null || etaMinutes === undefined ? '' : String(etaMinutes));
  const [answering, setAnswering] = useState<Answering>(null);
  const [etaInvalid, setEtaInvalid] = useState(false);
  const poll = kind === RecallKind.DeploymentPoll;

  // A new ETA from the server (another device answered) replaces the field.
  useEffect(() => {
    setEta(etaMinutes === null || etaMinutes === undefined ? '' : String(etaMinutes));
  }, [etaMinutes]);

  const answer = async (coming: boolean) => {
    if (answering) return;
    const minutes = coming ? parseEtaMinutes(eta) : null;

    if (minutes === undefined) {
      setEtaInvalid(true);

      return;
    }

    setEtaInvalid(false);
    setAnswering(coming ? 'coming' : 'cant');
    const outcome = await useRecallsStore.getState().respond(target, coming, minutes);

    setAnswering(null);
    showToast(outcome.recorded ? 'success' : 'error', t(outcome.recorded ? 'recall.answer_recorded' : recallErrorKey(outcome.error)));

    if (outcome.error !== 'network') onAnswered?.();
  };

  return (
    <VStack space="sm" className="mt-1">
      {poll ? null : (
        <VStack space="xs">
          <Text size="sm" className="font-medium text-typography-700">
            {t('recall.eta_label')}
          </Text>
          <Input isInvalid={etaInvalid} isDisabled={answering !== null}>
            <InputField value={eta} onChangeText={setEta} keyboardType="number-pad" maxLength={3} accessibilityLabel={t('recall.eta_label')} aria-label={t('recall.eta_label')} testID={`${testID}-eta`} />
          </Input>
          <Text size="xs" className={etaInvalid ? 'text-error-600' : 'text-typography-500'} accessibilityRole={etaInvalid ? 'alert' : undefined} testID={`${testID}-eta-help`}>
            {t(etaInvalid ? 'recall.error.invalid_eta' : 'recall.eta_help')}
          </Text>
        </VStack>
      )}
      <HStack space="sm">
        <Button
          action="negative"
          variant="outline"
          className="min-h-[44px] flex-1"
          onPress={() => void answer(false)}
          isDisabled={answering !== null}
          accessibilityState={{ disabled: answering !== null, busy: answering === 'cant' }}
          testID={`${testID}-cant`}
        >
          {answering === 'cant' ? <ButtonSpinner /> : null}
          <ButtonText>{t('recall.cant_button')}</ButtonText>
        </Button>
        <Button
          action="positive"
          className="min-h-[44px] flex-1"
          onPress={() => void answer(true)}
          isDisabled={answering !== null}
          accessibilityState={{ disabled: answering !== null, busy: answering === 'coming' }}
          testID={`${testID}-coming`}
        >
          {answering === 'coming' ? <ButtonSpinner /> : null}
          <ButtonText>{t(poll ? 'recall.available_button' : 'recall.coming_button')}</ButtonText>
        </Button>
      </HStack>
    </VStack>
  );
};

export interface RecallAnswerCardProps {
  mine: MyRecallResultData;
  /** The recall a push opened the screen for: outlined so the member sees which one it was. */
  highlighted?: boolean;
}

/**
 * One open recall waiting for (or holding) the member's answer: emergency or poll, the message, where to report, when answers close, the
 * answer given (with its ETA), and Coming / Can't come again while it is open.
 */
export const RecallAnswerCard: React.FC<RecallAnswerCardProps> = ({ mine, highlighted = false }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const recall = mine.Recall;
  const testID = `recall-mine-${recall.RecallId}`;
  const emergency = recall.Kind === RecallKind.Emergency;
  const closes = formatRecallMoment(recall.ClosesOn, timeZone, i18n.language);
  const answered = mine.Answer === RecallAnswer.Coming || mine.Answer === RecallAnswer.Cant;
  const eta = mine.Answer === RecallAnswer.Coming && mine.EtaMinutes !== null && mine.EtaMinutes !== undefined ? t('recall.eta_minutes', { minutes: mine.EtaMinutes }) : '';

  return (
    <VStack space="xs" className={`mb-3 rounded-xl border bg-background-0 p-3 ${highlighted ? 'border-primary-500' : emergency ? 'border-error-300' : 'border-outline-100'}`} testID={testID}>
      <HStack className="items-center justify-between" space="sm">
        <Badge action={emergency ? 'error' : 'info'} size="sm" testID={`${testID}-kind`}>
          <BadgeText>{t(recallKindKey(recall.Kind))}</BadgeText>
        </Badge>
        <Text size="xs" className="text-typography-600">
          {closes ? t('recall.closes_at', { time: closes }) : t('recall.closes_never')}
        </Text>
      </HStack>
      {recall.Message?.trim() ? (
        <Text className="font-semibold text-typography-900" accessibilityRole="header">
          {recall.Message.trim()}
        </Text>
      ) : null}
      {recall.ReportTo?.trim() ? (
        <Text size="sm" className="text-typography-800" testID={`${testID}-report-to`}>
          {t('recall.report_to_value', { place: recall.ReportTo.trim() })}
        </Text>
      ) : null}
      <HStack className="flex-wrap items-center" space="sm">
        <Text size="sm" className="text-typography-700">
          {t('recall.your_answer')}
        </Text>
        <Badge action={recallAnswerAction(mine.Answer)} size="sm" testID={`${testID}-answer`}>
          <BadgeText>{[t(recallAnswerKey(mine.Answer, recall.Kind)), eta].filter(Boolean).join(' · ')}</BadgeText>
        </Badge>
      </HStack>
      <AnswerControls target={{ recallId: recall.RecallId }} kind={recall.Kind} etaMinutes={mine.Answer === RecallAnswer.Coming ? mine.EtaMinutes : null} testID={testID} />
      {answered ? (
        <Text size="xs" className="text-typography-500">
          {t('recall.change_answer_help')}
        </Text>
      ) : null}
    </VStack>
  );
};

export interface TokenRecallCardProps {
  token: string;
  onAnswered: () => void;
}

/**
 * The recall an `RC:` push named when it is not among My recalls (closed, or not read yet): answered by its token, and Core says what
 * became of it. Without the recall read, it offers the emergency form (Coming with an ETA).
 */
export const TokenRecallCard: React.FC<TokenRecallCardProps> = ({ token, onAnswered }) => {
  const { t } = useTranslation();

  return (
    <VStack space="xs" className="mb-3 rounded-xl border border-primary-500 bg-background-0 p-3" testID="recall-token">
      <Text className="font-semibold text-typography-900" accessibilityRole="header">
        {t('recall.token_recall')}
      </Text>
      <AnswerControls target={{ token }} kind={RecallKind.Emergency} onAnswered={onAnswered} testID="recall-token" />
    </VStack>
  );
};
