import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { type SignatureActionOutcome, signatureSubjectKey, useSignaturesStore } from '@resgrid/data';
import { useIsOnline } from '@resgrid/features/calls/hooks/use-connectivity';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { SignatureStepData } from '@resgrid/models';
import {
  Badge,
  BadgeText,
  Button,
  ButtonSpinner,
  ButtonText,
  HStack,
  KeyboardAwareScrollView,
  Loading,
  ScreenHeader,
  showToast,
  Text,
  Textarea,
  TextareaInput,
  useThemeColors,
  View,
  VStack,
  ZeroState,
} from '@resgrid/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { Fingerprint, PenLine } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

import { SealedCopyNote } from '../components/sealed-copy-note';
import { needsStepUp, parseSignatureRequestId, signatureBlockedKey, signatureLevelKey, signatureOutcomeKey, signatureRequestStatusKey, signerStatusKey } from '../lib/signature-format';
import { signatureRoutes } from '../routes';

export interface SignatureStepScreenProps {
  requestId?: number;
}

const StepsList: React.FC<{ step: SignatureStepData }> = ({ step }) => {
  const { t } = useTranslation();

  if (step.Steps.length === 0) return null;

  return (
    <View className="mb-3 rounded-xl border border-outline-200 bg-background-0 p-4" testID="signature-steps">
      <Text className="mb-2 font-semibold text-typography-900" accessibilityRole="header">
        {t('signatures.steps')}
      </Text>
      {step.Steps.map((signer) => {
        const mine = signer.SignatureRequestSignerId === step.MySignerId;
        const label = signer.StepLabel || t('signatures.step_n', { n: signer.Order });

        return (
          <HStack key={signer.SignatureRequestSignerId} space="sm" className="mb-1 items-center" testID={`signature-step-${signer.SignatureRequestSignerId}`}>
            <Text size="sm" className={mine ? 'flex-1 font-semibold text-typography-900' : 'flex-1 text-typography-700'}>
              {[`${signer.Order}. ${label}`, signer.Name, mine ? t('signatures.you') : ''].filter(Boolean).join(' · ')}
            </Text>
            <Text size="sm" className={signer.IsTurn ? 'font-semibold text-primary-600' : 'text-typography-600'}>
              {signer.IsTurn ? t('signatures.turn') : t(signerStatusKey(signer.Status))}
            </Text>
          </HStack>
        );
      })}
    </View>
  );
};

/**
 * One signature request at `/signatures/[id]` (Responder, e-Sign in the apps): what is signed (the subject's title and the short
 * content code to compare with the web page), the statement the signature records, every step, and the member's own step to sign or
 * decline with a reason. A level 2 step asks the member to verify it's them (the in-app step-up sheet) before the signature is
 * recorded; the server's refusals show as readable messages. Online only. Where the request has a sealed PDF, says where it is and
 * how to check its seal.
 */
export default function SignatureStepScreen({ requestId: requestIdProp }: SignatureStepScreenProps) {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const isOnline = useIsOnline();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const requestId = requestIdProp ?? parseSignatureRequestId(params.id);
  const step = useSignaturesStore((state) => (requestId ? state.stepsById[String(requestId)] : undefined));
  const isLoading = useSignaturesStore((state) => state.loading.step === true);
  const subjectKind = step?.SubjectKind;
  const subjectId = step?.SubjectId;
  const subject = useSignaturesStore((state) => (subjectKind !== undefined && subjectId ? state.subjectsByKey[signatureSubjectKey(subjectKind, subjectId)] : undefined));
  const [busy, setBusy] = useState<'sign' | 'decline' | null>(null);
  const [outcome, setOutcome] = useState<SignatureActionOutcome | null>(null);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (requestId) void useSignaturesStore.getState().fetchStep(requestId, { bypassCache: true });
  }, [requestId]);

  // The sealed copy's id comes with the subject's signatures (a 404 there just leaves the note out).
  useEffect(() => {
    if (subjectKind !== undefined && subjectId) void useSignaturesStore.getState().fetchSubjectSignatures(subjectKind, subjectId);
  }, [subjectKind, subjectId]);

  const back = () => (router.canGoBack() ? router.back() : router.replace(signatureRoutes.list()));

  const reload = async () => {
    if (requestId) await useSignaturesStore.getState().fetchStep(requestId, { bypassCache: true });
  };

  if (!step) {
    return (
      <View style={styles.fill} className="bg-background-50" testID="signature-step-screen">
        <ScreenHeader title={t('signatures.step_title')} onBack={back} />
        {isLoading && requestId ? <Loading testID="signature-step-loading" /> : <ZeroState icon={PenLine} heading={t('signatures.not_found')} onRetry={requestId ? reload : undefined} testID="signature-step-missing" />}
      </View>
    );
  }

  const act = async (kind: 'sign' | 'decline') => {
    setBusy(kind);
    setOutcome(null);

    try {
      const result = kind === 'sign' ? await useSignaturesStore.getState().signStep(step) : await useSignaturesStore.getState().declineStep(step, reason);

      setOutcome(result);

      if (result.ok) {
        setDeclining(false);
        setReason('');
        showToast('success', t(signatureOutcomeKey(result.code)));
      }
    } finally {
      setBusy(null);
    }
  };

  const mySigner = step.Steps.find((signer) => signer.SignatureRequestSignerId === step.MySignerId) ?? null;
  const level = step.MyLevel ?? mySigner?.Level ?? null;
  const blockedKey = step.CanSign ? null : signatureBlockedKey(step.Blocked);
  const canAct = step.CanSign && step.MySignerId !== null;
  const expires = step.ExpiresOn ? formatUtcInDepartmentTime(step.ExpiresOn, timeZone, { dateStyle: 'medium', timeStyle: 'short' }, i18n.language) : '';

  return (
    <View style={styles.fill} className="bg-background-50" testID="signature-step-screen">
      <ScreenHeader title={t('signatures.step_title')} onBack={back} />
      {/* The decline reason sits at the bottom of the page: the keyboard must never cover it (docs/subsystems/keyboard.md). */}
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View className="mb-3 rounded-xl border border-outline-200 bg-background-0 p-4" testID="signature-subject">
          <Text className="text-base font-semibold text-typography-900" accessibilityRole="header">
            {step.Title || t('signatures.untitled')}
          </Text>
          <HStack space="xs" className="mt-1 flex-wrap items-center">
            <Badge action="muted" size="sm" testID="signature-status">
              <BadgeText>{t(signatureRequestStatusKey(step.Status))}</BadgeText>
            </Badge>
            {mySigner?.StepLabel ? (
              <Text size="sm" className="text-typography-700">
                {mySigner.StepLabel}
              </Text>
            ) : null}
          </HStack>
          {step.ContentCode ? (
            <VStack className="mt-2" testID="signature-content-code">
              <Text size="sm" className="font-semibold text-typography-800">
                {t('signatures.content_code', { code: step.ContentCode })}
              </Text>
              <Text size="xs" className="text-typography-600">
                {t('signatures.content_code_help')}
              </Text>
            </VStack>
          ) : null}
          {level ? (
            <Text size="sm" className="mt-2 text-typography-700" testID="signature-level">
              {t('signatures.your_level', { level: t(signatureLevelKey(level)) })}
            </Text>
          ) : null}
          {expires ? (
            <Text size="xs" className="mt-1 text-typography-500">
              {t('signatures.expires', { date: expires })}
            </Text>
          ) : null}
        </View>
        <View className="mb-3 rounded-xl border border-outline-200 bg-background-0 p-4" testID="signature-statement">
          <Text className="mb-1 font-semibold text-typography-900" accessibilityRole="header">
            {t('signatures.statement')}
          </Text>
          <Text className="text-typography-800" selectable>
            {step.StatementText || t('signatures.statement_missing')}
          </Text>
          {step.ConsentText ? (
            <Text size="sm" className="mt-2 text-typography-600" selectable testID="signature-consent">
              {step.ConsentText}
            </Text>
          ) : null}
        </View>
        <StepsList step={step} />
        {outcome ? (
          <Text accessibilityRole="alert" className={outcome.ok ? 'mb-3 text-success-700' : 'mb-3 text-error-600'} testID="signature-outcome">
            {t(signatureOutcomeKey(outcome.code))}
          </Text>
        ) : null}
        {blockedKey ? (
          <Text className="mb-3 text-typography-700" testID="signature-blocked">
            {t(blockedKey)}
          </Text>
        ) : null}
        {canAct ? (
          <VStack space="sm" className="mb-3" testID="signature-actions">
            {needsStepUp(level) ? (
              <HStack space="sm" className="items-center rounded-xl bg-info-50 p-3" testID="signature-step-up-hint">
                <View>
                  <Fingerprint size={18} color={colors.icon} />
                </View>
                <Text size="sm" className="flex-1 text-typography-800">
                  {t('signatures.step_up_hint')}
                </Text>
              </HStack>
            ) : null}
            {isOnline ? null : (
              <Text size="sm" className="text-typography-500" testID="signature-offline">
                {t('signatures.online_only')}
              </Text>
            )}
            {declining ? (
              <VStack space="sm" testID="signature-decline-form">
                <Text size="sm" className="text-typography-700">
                  {t('signatures.decline_reason_label')}
                </Text>
                <Textarea>
                  <TextareaInput
                    value={reason}
                    onChangeText={setReason}
                    placeholder={t('signatures.decline_reason_placeholder')}
                    accessibilityLabel={t('signatures.decline_reason_label')}
                    testID="signature-decline-reason"
                  />
                </Textarea>
                <HStack space="sm">
                  <Button action="negative" className="min-h-[44px] flex-1" onPress={() => void act('decline')} isDisabled={busy !== null || !isOnline} testID="signature-decline-confirm">
                    {busy === 'decline' ? <ButtonSpinner /> : null}
                    <ButtonText>{t('signatures.decline_confirm')}</ButtonText>
                  </Button>
                  <Button variant="outline" className="min-h-[44px] flex-1" onPress={() => setDeclining(false)} isDisabled={busy !== null} testID="signature-decline-cancel">
                    <ButtonText>{t('common.cancel')}</ButtonText>
                  </Button>
                </HStack>
              </VStack>
            ) : (
              <HStack space="sm">
                <Button className="min-h-[44px] flex-1" onPress={() => void act('sign')} isDisabled={busy !== null || !isOnline} testID="signature-sign">
                  {busy === 'sign' ? <ButtonSpinner /> : null}
                  <ButtonText>{t('signatures.sign')}</ButtonText>
                </Button>
                <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={() => setDeclining(true)} isDisabled={busy !== null || !isOnline} testID="signature-decline">
                  <ButtonText>{t('signatures.decline')}</ButtonText>
                </Button>
              </HStack>
            )}
          </VStack>
        ) : null}
        {subject?.SealedDocumentId ? <SealedCopyNote /> : null}
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
});
