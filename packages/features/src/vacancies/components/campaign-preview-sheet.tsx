import { type CampaignPreviewOutcome, useVacanciesStore, type VacancyActionOutcome } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonSpinner, ButtonText, CustomBottomSheet, HStack, Loading, Text, VStack } from '@resgrid/ui';
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { formatVacancyMoment, vacancyErrorKey } from '../lib/vacancy-format';

export interface CampaignPreviewSheetProps {
  /** The vacancy to start a callback for; null keeps the sheet closed. */
  staffingVacancyId: number | null;
  onClose: () => void;
  /** The callback started, or Core refused it (the caller says which). */
  onStarted: (outcome: VacancyActionOutcome) => void;
}

const Tile: React.FC<{ label: string; value: string; testID: string }> = ({ label, value, testID }) => (
  <VStack className="mb-2 mr-2 min-w-[120px] flex-1 rounded-lg border border-outline-100 bg-background-50 p-2" testID={testID}>
    <Text size="xs" className="text-typography-600">
      {label}
    </Text>
    <Text className="font-semibold text-typography-900" testID={`${testID}-value`}>
      {value}
    </Text>
  </VStack>
);

const EstimateRow: React.FC<{ label: string; value: number; testID: string }> = ({ label, value, testID }) => (
  <HStack className="items-center justify-between py-1" testID={testID}>
    <Text size="sm" className="text-typography-700">
      {label}
    </Text>
    <Text size="sm" className="font-semibold text-typography-900" testID={`${testID}-value`}>
      {String(value)}
    </Text>
  </HStack>
);

/**
 * Start a callback: what the department's delivery policy would do (members offered, waves, skipped, the first wave, the push / text /
 * voice / email estimates and any cap or quiet-hours warning), read fresh each time it opens, then Start. Never starts without the preview.
 */
export const CampaignPreviewSheet: React.FC<CampaignPreviewSheetProps> = ({ staffingVacancyId, onClose, onStarted }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const [preview, setPreview] = useState<CampaignPreviewOutcome | null>(null);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    if (staffingVacancyId === null) return;
    setPreview(null);
    setPreview(await useVacanciesStore.getState().previewCampaign(staffingVacancyId));
  }, [staffingVacancyId]);

  useEffect(() => {
    setStarting(false);
    void load();
  }, [load]);

  const start = async () => {
    if (staffingVacancyId === null || starting) return;
    setStarting(true);
    const outcome = await useVacanciesStore.getState().startCampaign(staffingVacancyId);

    setStarting(false);
    onStarted(outcome);
  };

  const body = (): React.ReactNode => {
    if (!preview) return <Loading testID="vacancies-preview-loading" />;

    if (!preview.ok) {
      return (
        <VStack space="sm">
          <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="vacancies-preview-error">
            {t(vacancyErrorKey(preview.error))}
          </Text>
          <Button variant="outline" className="min-h-[44px]" onPress={() => void load()} testID="vacancies-preview-retry">
            <ButtonText>{t('common.retry')}</ButtonText>
          </Button>
        </VStack>
      );
    }

    const data = preview.preview;
    const nobody = data.Candidates.length === 0;

    return (
      <VStack space="md">
        <HStack className="flex-wrap">
          <Tile label={t('vacancies.members_offered')} value={String(data.Candidates.length)} testID="vacancies-preview-candidates" />
          <Tile label={t('vacancies.waves')} value={String(data.Waves)} testID="vacancies-preview-waves" />
          <Tile label={t('vacancies.skipped')} value={String(data.Skipped.length)} testID="vacancies-preview-skipped" />
          <Tile label={t('vacancies.first_wave')} value={formatVacancyMoment(data.FirstWaveOnUtc, timeZone, i18n.language) || '—'} testID="vacancies-preview-first-wave" />
        </HStack>
        <Text size="sm" className="text-typography-600">
          {t('vacancies.answer_window', { minutes: data.OfferMinutes })}
        </Text>
        <VStack>
          <Text size="sm" className="font-semibold text-typography-800" accessibilityRole="header">
            {t('vacancies.estimates')}
          </Text>
          <EstimateRow label={t('vacancies.est.push')} value={data.EstimatedPushes} testID="vacancies-preview-push" />
          <EstimateRow label={t('vacancies.est.sms')} value={data.EstimatedSms} testID="vacancies-preview-sms" />
          <EstimateRow label={t('vacancies.est.voice')} value={data.EstimatedVoice} testID="vacancies-preview-voice" />
          <EstimateRow label={t('vacancies.est.email')} value={data.EstimatedEmails} testID="vacancies-preview-email" />
          <Text size="xs" className="mt-1 text-typography-500">
            {t('vacancies.estimate_help')}
          </Text>
        </VStack>
        {data.SmsCapped ? (
          <Text size="sm" className="text-warning-700" testID="vacancies-preview-sms-capped">
            {t('vacancies.sms_capped')}
          </Text>
        ) : null}
        {data.VoiceCapped ? (
          <Text size="sm" className="text-warning-700" testID="vacancies-preview-voice-capped">
            {t('vacancies.voice_capped')}
          </Text>
        ) : null}
        {data.QuietNow ? (
          <Text size="sm" className="text-warning-700" testID="vacancies-preview-quiet">
            {t('vacancies.quiet_now')}
          </Text>
        ) : null}
        {nobody ? (
          <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="vacancies-preview-nobody">
            {t('vacancies.no_candidates')}
          </Text>
        ) : null}
        <HStack space="sm">
          <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={onClose} isDisabled={starting} testID="vacancies-preview-back">
            <ButtonText>{t('vacancies.back')}</ButtonText>
          </Button>
          <Button
            action="primary"
            className="min-h-[44px] flex-1"
            onPress={() => void start()}
            isDisabled={starting || nobody}
            accessibilityState={{ disabled: starting || nobody, busy: starting }}
            testID="vacancies-preview-start"
          >
            {starting ? <ButtonSpinner /> : null}
            <ButtonText>{t('vacancies.start_campaign')}</ButtonText>
          </Button>
        </HStack>
      </VStack>
    );
  };

  return (
    <CustomBottomSheet isOpen={staffingVacancyId !== null} onClose={starting ? () => undefined : onClose} snapPoints={[80]} testID="vacancies-preview-sheet">
      {staffingVacancyId === null ? null : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          <VStack space="md">
            <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header">
              {t('vacancies.start_title')}
            </Text>
            {body()}
          </VStack>
        </ScrollView>
      )}
    </CustomBottomSheet>
  );
};

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  content: { padding: 16, paddingBottom: 32 },
});
