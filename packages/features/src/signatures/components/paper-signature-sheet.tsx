import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { canRecordPaperSignature, PAPER_SIGNER_NAME_MAX_LENGTH, type SignatureActionOutcome, signatureSubjectKey, useSignaturesStore } from '@resgrid/data';
import { useIsOnline } from '@resgrid/features/calls/hooks/use-connectivity';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { SignatureVerificationState } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, CustomBottomSheet, Heading, HStack, Input, InputField, Loading, Text, useThemeColors, View, VStack, ZeroState } from '@resgrid/ui';
import { FileSignature } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { signatureOutcomeKey } from '../lib/signature-format';

export interface PaperSignatureSheetProps {
  /** Core `SignatureSubjectKinds` of the subject (today TimeReport and RecordsInspection take a paper signature). */
  kind: number;
  subjectId: string;
  /** What the person signed on paper, in the module's words ("Daily time report DTR-12"). */
  title?: string;
  isOpen: boolean;
  onClose: () => void;
  /** After the attestation was recorded (the caller reads its own record again: the module keeps the name). */
  onRecorded?: () => void;
  testID?: string;
}

/**
 * "Signed on paper" (owner decision 2026-12-07: typed customer and occupant names are retired): the member records the name of the person
 * who signed a paper copy, with their own attestation bound to the version they were shown. It is the member's attestation, never that
 * person's signature, and the sheet says so. Offered while the subject takes one and no attestation stands; a recorded one shows who and
 * when. Online only.
 */
export const PaperSignatureSheet: React.FC<PaperSignatureSheetProps> = ({ kind, subjectId, title, isOpen, onClose, onRecorded, testID = 'paper-signature-sheet' }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const isOnline = useIsOnline();
  const key = signatureSubjectKey(kind, subjectId);
  const summary = useSignaturesStore((state) => state.subjectsByKey[key]);
  const isLoading = useSignaturesStore((state) => state.loading.subject === true);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<SignatureActionOutcome | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const reads = useRef(0);

  // A read that fails (offline, 5xx, 403) keeps no copy: without one the sheet says so and offers a retry instead of loading forever.
  const load = useCallback(async () => {
    const read = ++reads.current;

    setLoadFailed(false);
    await useSignaturesStore.getState().fetchSubjectSignatures(kind, subjectId, { bypassCache: true });

    if (read === reads.current && useSignaturesStore.getState().subjectsByKey[key] === undefined) setLoadFailed(true);
  }, [key, kind, subjectId]);

  // Read fresh each time it opens: the attestation binds to the revision the member is shown now.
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

  const record = async () => {
    setBusy(true);
    setOutcome(null);

    try {
      const result = await useSignaturesStore.getState().recordPaperSignature({ Kind: kind, SubjectId: subjectId, SignerName: name, BoundRevisionSha256: summary?.CurrentRevisionSha256 ?? null });

      setOutcome(result);

      if (result.ok) {
        setName('');
        onRecorded?.();
      }
    } finally {
      setBusy(false);
    }
  };

  const standing = (summary?.PaperAttestations ?? []).find((attestation) => attestation.State === SignatureVerificationState.Valid) ?? null;
  const when = standing ? formatUtcInDepartmentTime(standing.SignedOn, timeZone, { dateStyle: 'medium', timeStyle: 'short' }, i18n.language) : '';

  const body = () => {
    if (summary === undefined && loadFailed) {
      return <ZeroState isError icon={FileSignature} heading={t('signatures.sheet_load_failed')} onRetry={load} testID={`${testID}-failed`} />;
    }

    if (summary === undefined || (isLoading && !summary)) return <Loading testID={`${testID}-loading`} />;

    if (standing) {
      return (
        <Text className="text-typography-800" testID={`${testID}-recorded`}>
          {t('signatures.paper.recorded_by', { name: standing.SignerName ?? '', date: when })}
        </Text>
      );
    }

    if (!canRecordPaperSignature(summary)) {
      return (
        <Text className="text-typography-700" testID={`${testID}-unavailable`}>
          {t('signatures.outcome.paper_unavailable')}
        </Text>
      );
    }

    return (
      <VStack space="sm">
        <Text size="sm" className="text-typography-700">
          {t('signatures.paper.explain')}
        </Text>
        <Input>
          <InputField
            value={name}
            onChangeText={setName}
            maxLength={PAPER_SIGNER_NAME_MAX_LENGTH}
            placeholder={t('signatures.paper.name_label')}
            accessibilityLabel={t('signatures.paper.name_label')}
            testID={`${testID}-name`}
          />
        </Input>
        <Text size="xs" className="text-typography-600" testID={`${testID}-attest`}>
          {t('signatures.paper.attestation', { name: name.trim() || t('signatures.paper.name_placeholder_person') })}
        </Text>
        {isOnline ? null : (
          <Text size="sm" className="text-typography-500">
            {t('signatures.online_only')}
          </Text>
        )}
        <Button className="min-h-[44px]" onPress={() => void record()} isDisabled={busy || !isOnline || !name.trim()} testID={`${testID}-record`}>
          {busy ? <ButtonSpinner /> : null}
          <ButtonText>{t('signatures.paper.record')}</ButtonText>
        </Button>
      </VStack>
    );
  };

  return (
    <CustomBottomSheet isOpen={isOpen} onClose={onClose} snapPoints={[70]} testID={testID}>
      <VStack space="sm">
        <HStack space="sm" className="items-center">
          <View>
            <FileSignature size={20} color={colors.icon} />
          </View>
          <Heading size="md">{t('signatures.paper.title')}</Heading>
        </HStack>
        {title ? (
          <Text size="sm" className="text-typography-700">
            {title}
          </Text>
        ) : null}
        {body()}
        {outcome ? (
          <Text accessibilityRole="alert" className={outcome.ok ? 'text-success-700' : 'text-error-600'} testID={`${testID}-outcome`}>
            {t(signatureOutcomeKey(outcome.code))}
          </Text>
        ) : null}
      </VStack>
    </CustomBottomSheet>
  );
};
