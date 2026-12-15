import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { type SignatureActionOutcome, signatureSubjectKey, useSignaturesStore } from '@resgrid/data';
import { useIsOnline } from '@resgrid/features/calls/hooks/use-connectivity';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { SignaturePointData } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, CustomBottomSheet, Heading, HStack, Loading, Text, useThemeColors, View, VStack, ZeroState } from '@resgrid/ui';
import { CheckCircle2, Fingerprint, PenLine } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { needsStepUp, signatureLevelKey, signatureOutcomeKey } from '../lib/signature-format';

export interface SignaturePointSheetProps {
  /** Core `SignatureSubjectKinds` of the subject (e.g. a work order's spend approval). */
  kind: number;
  /** The subject's id in its module. */
  subjectId: string;
  isOpen: boolean;
  onClose: () => void;
  /** After the member signed: the point as it stands now (the caller reads its own record again). */
  onSigned?: (point: SignaturePointData | null) => void;
  testID?: string;
}

/**
 * A module's signature point in a sheet (e-Sign in the apps): what the member signs (the title, the statement and the content code
 * to compare with the web page), who signed already, and a Sign button. A level 2 point asks the member to verify it's them (the
 * in-app step-up sheet opens above this one) before the signature is recorded. Any feature opens it with `{ kind, subjectId }`; the
 * server decides whether this member may sign (`CanSign`, `CannotSignReason`). Online only.
 */
export const SignaturePointSheet: React.FC<SignaturePointSheetProps> = ({ kind, subjectId, isOpen, onClose, onSigned, testID = 'signature-point-sheet' }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const isOnline = useIsOnline();
  const key = signatureSubjectKey(kind, subjectId);
  const point = useSignaturesStore((state) => state.pointsByKey[key]);
  const isLoading = useSignaturesStore((state) => state.loading.point === true);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<SignatureActionOutcome | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const reads = useRef(0);

  // A read that fails (offline, 5xx, 403) keeps no copy: without one the sheet says so and offers a retry instead of loading forever.
  const load = useCallback(async () => {
    const read = ++reads.current;

    setLoadFailed(false);
    await useSignaturesStore.getState().fetchPoint(kind, subjectId, { bypassCache: true });

    if (read === reads.current && useSignaturesStore.getState().pointsByKey[key] === undefined) setLoadFailed(true);
  }, [key, kind, subjectId]);

  // Read fresh each time it opens: a signature binds to the content hash the member was shown.
  useEffect(() => {
    if (!isOpen) return;
    setOutcome(null);
    void load();

    // Closing (or another subject) drops the read still out: it marks nothing failed.
    const dropRead = () => {
      reads.current++;
    };

    return dropRead;
  }, [isOpen, load]);

  const sign = async () => {
    if (!point) return;
    setBusy(true);
    setOutcome(null);

    try {
      const result = await useSignaturesStore.getState().signPoint(point);

      setOutcome(result);

      if (result.ok) onSigned?.(useSignaturesStore.getState().pointsByKey[key] ?? null);
    } finally {
      setBusy(false);
    }
  };

  const time = (value: string) => formatUtcInDepartmentTime(value, timeZone, { dateStyle: 'medium', timeStyle: 'short' }, i18n.language);

  return (
    <CustomBottomSheet isOpen={isOpen} onClose={onClose} snapPoints={[75]} testID={testID}>
      {point === undefined && loadFailed ? (
        <ZeroState isError icon={PenLine} heading={t('signatures.sheet_load_failed')} onRetry={load} testID={`${testID}-failed`} />
      ) : point === undefined || (isLoading && !point) ? (
        <Loading testID={`${testID}-loading`} />
      ) : point === null ? (
        <Text className="text-typography-700" testID={`${testID}-none`}>
          {t('signatures.point.none')}
        </Text>
      ) : (
        <VStack space="sm">
          <Heading size="md">{point.Title || t('signatures.untitled')}</Heading>
          {point.ContentCode ? (
            <VStack testID={`${testID}-code`}>
              <Text size="sm" className="font-semibold text-typography-800">
                {t('signatures.content_code', { code: point.ContentCode })}
              </Text>
              <Text size="xs" className="text-typography-600">
                {t('signatures.content_code_help')}
              </Text>
            </VStack>
          ) : null}
          <Text size="sm" className="text-typography-700">
            {t('signatures.your_level', { level: t(signatureLevelKey(point.RequiredLevel)) })}
          </Text>
          <View className="rounded-xl border border-outline-200 bg-background-0 p-3">
            <Text size="sm" className="mb-1 font-semibold text-typography-900">
              {t('signatures.statement')}
            </Text>
            <Text className="text-typography-800" selectable testID={`${testID}-statement`}>
              {point.StatementText || t('signatures.statement_missing')}
            </Text>
          </View>
          {point.Signatures.length > 0 ? (
            <VStack space="xs" testID={`${testID}-signed-by`}>
              <Text size="sm" className="font-semibold text-typography-900">
                {t('signatures.point.signed_by')}
              </Text>
              {point.Signatures.map((signature) => (
                <Text key={signature.SignatureRecordId} size="sm" className="text-typography-700">
                  {[signature.SignerName, time(signature.SignedOn)].filter(Boolean).join(' · ')}
                </Text>
              ))}
            </VStack>
          ) : null}
          {outcome ? (
            <Text accessibilityRole="alert" className={outcome.ok ? 'text-success-700' : 'text-error-600'} testID={`${testID}-outcome`}>
              {t(signatureOutcomeKey(outcome.code))}
            </Text>
          ) : null}
          {point.SignedByMember ? (
            <HStack space="sm" className="items-center" testID={`${testID}-signed`}>
              <View>
                <CheckCircle2 size={18} color={colors.success} />
              </View>
              <Text size="sm" className="flex-1 text-typography-800">
                {t('signatures.point.you_signed')}
              </Text>
            </HStack>
          ) : null}
          {!point.CanSign && !point.SignedByMember && point.CannotSignReason ? (
            <Text size="sm" className="text-typography-700" testID={`${testID}-cannot`}>
              {point.CannotSignReason}
            </Text>
          ) : null}
          {point.CanSign ? (
            <VStack space="sm">
              {needsStepUp(point.RequiredLevel) ? (
                <HStack space="sm" className="items-center rounded-xl bg-info-50 p-3" testID={`${testID}-step-up-hint`}>
                  <View>
                    <Fingerprint size={18} color={colors.icon} />
                  </View>
                  <Text size="sm" className="flex-1 text-typography-800">
                    {t('signatures.step_up_hint')}
                  </Text>
                </HStack>
              ) : null}
              {isOnline ? null : (
                <Text size="sm" className="text-typography-500">
                  {t('signatures.online_only')}
                </Text>
              )}
              <Button className="min-h-[44px]" onPress={() => void sign()} isDisabled={busy || !isOnline} testID={`${testID}-sign`}>
                {busy ? <ButtonSpinner /> : null}
                <ButtonText>{t('signatures.sign')}</ButtonText>
              </Button>
            </VStack>
          ) : null}
        </VStack>
      )}
    </CustomBottomSheet>
  );
};
