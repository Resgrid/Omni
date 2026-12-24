import { useVacanciesStore, type VacancyActionOutcome } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { type VacancyCampaignData, type VacancyDetailData, type VacancyOfferData, VacancyOfferStatus } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonText, HStack, KeyboardAwareScrollView, Loading, ScreenHeader, showToast, Text, View, VStack, ZeroState } from '@resgrid/ui';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { CalendarPlus } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { StyleSheet } from 'react-native';

import { CampaignPreviewSheet } from '../components/campaign-preview-sheet';
import { ReasonSheet, type VacancyReasonAction } from '../components/reason-sheet';
import { VacanciesGate } from '../components/vacancies-gate';
import {
  campaignStatusKey,
  formatVacancyMoment,
  formatVacancyWindow,
  labelOr,
  offerStatusKey,
  reasonCodeKey,
  seatLabel,
  skipReasonKey,
  vacancyActions,
  vacancyCauseKey,
  vacancyErrorKey,
  vacancySourceKey,
  vacancyStatusAction,
  vacancyStatusKey,
} from '../lib/vacancy-format';
import { readVacancyParam, vacancyRoutes } from '../routes';

export interface VacancyDetailScreenProps {
  /** Tests and embedding pass the id; the route reads `[id]`. */
  vacancyId?: number;
}

const Field: React.FC<{ label: string; value: string; testID?: string }> = ({ label, value, testID }) =>
  value ? (
    <VStack className="mb-2" testID={testID}>
      <Text size="xs" className="text-typography-500">
        {label}
      </Text>
      <Text size="sm" className="text-typography-900">
        {value}
      </Text>
    </VStack>
  ) : null;

const SectionTitle: React.FC<{ title: string }> = ({ title }) => (
  <Text className="mb-2 mt-6 text-lg font-semibold text-typography-900" accessibilityRole="header">
    {title}
  </Text>
);

const CampaignRow: React.FC<{ campaign: VacancyCampaignData; timeZone: string | null }> = ({ campaign, timeZone }) => {
  const { t, i18n } = useTranslation();
  const testID = `vacancy-campaign-${campaign.VacancyCampaignId}`;
  const ended = formatVacancyMoment(campaign.EndedOn, timeZone, i18n.language);
  const details = [t('vacancies.wave', { wave: campaign.CurrentWave }), t('vacancies.answer_window', { minutes: campaign.OfferMinutes }), labelOr(t, reasonCodeKey(campaign.ReasonCode))].filter(Boolean).join(' · ');

  return (
    <VStack space="xs" className="mb-2 rounded-lg border border-outline-100 bg-background-0 p-3" testID={testID}>
      <HStack className="items-center justify-between" space="sm">
        <Text size="sm" className="flex-1 text-typography-800">
          {[formatVacancyMoment(campaign.StartedOn, timeZone, i18n.language), ended].filter(Boolean).join(' – ')}
        </Text>
        <Badge action={campaign.EndedOn ? 'muted' : 'info'} size="sm" testID={`${testID}-status`}>
          <BadgeText>{labelOr(t, campaignStatusKey(campaign.Status), campaign.StatusName)}</BadgeText>
        </Badge>
      </HStack>
      <Text size="xs" className="text-typography-600">
        {details}
      </Text>
    </VStack>
  );
};

const OfferRow: React.FC<{ offer: VacancyOfferData }> = ({ offer }) => {
  const { t } = useTranslation();
  const testID = `vacancy-offer-${offer.VacancyOfferId}`;
  const skipped = offer.Status === VacancyOfferStatus.Skipped ? labelOr(t, skipReasonKey(offer.SkipReason), offer.SkipReasonName) : '';

  return (
    <HStack space="sm" className="mb-2 min-h-[44px] items-center rounded-lg border border-outline-100 bg-background-0 p-3" testID={testID}>
      <VStack className="flex-1">
        <Text size="sm" className="font-medium text-typography-900">
          {offer.Name?.trim() || t('vacancies.unknown_member')}
        </Text>
        <Text size="xs" className="text-typography-600">
          {[t('vacancies.wave', { wave: offer.Wave }), skipped].filter(Boolean).join(' · ')}
        </Text>
      </VStack>
      <Badge action={offer.Status === VacancyOfferStatus.Accepted ? 'success' : 'muted'} size="sm" testID={`${testID}-status`}>
        <BadgeText>{labelOr(t, offerStatusKey(offer.Status), offer.StatusName)}</BadgeText>
      </Badge>
    </HStack>
  );
};

const DetailBody: React.FC<{ detail: VacancyDetailData; onStart: () => void; onReason: (action: VacancyReasonAction) => void }> = ({ detail, onStart, onReason }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const vacancy = detail.Vacancy;
  const actions = detail.CanManage ? vacancyActions(vacancy.Status) : { start: false, stop: false, cancel: false };
  const status = labelOr(t, vacancyStatusKey(vacancy.Status), vacancy.StatusName);

  return (
    <VStack testID={`vacancy-detail-${vacancy.StaffingVacancyId}`}>
      <HStack className="mb-3 items-start justify-between" space="sm">
        <VStack className="flex-1">
          <Text className="text-xl font-semibold text-typography-900" accessibilityRole="header">
            {vacancy.ShiftName?.trim() || t('vacancies.no_shift')}
          </Text>
          <Text size="sm" className="text-typography-700">
            {seatLabel(t, vacancy)}
          </Text>
        </VStack>
        <Badge action={vacancyStatusAction(vacancy.Status)} size="md" testID="vacancy-detail-status">
          <BadgeText>{status}</BadgeText>
        </Badge>
      </HStack>
      <Field label={t('vacancies.when')} value={formatVacancyWindow(vacancy.StartsOnUtc, vacancy.EndsOnUtc, timeZone, i18n.language)} testID="vacancy-detail-window" />
      <Field label={t('vacancies.cause_label')} value={labelOr(t, vacancyCauseKey(vacancy.Cause), vacancy.CauseName)} />
      <Field label={t('vacancies.source_label')} value={labelOr(t, vacancySourceKey(vacancy.Source), vacancy.SourceName)} />
      <Field label={t('vacancies.replaces')} value={vacancy.ReplacesName?.trim() ?? ''} />
      <Field label={t('vacancies.filled_by')} value={vacancy.FilledByName?.trim() ?? ''} testID="vacancy-detail-filled-by" />
      <Field label={t('vacancies.reason_label')} value={labelOr(t, reasonCodeKey(vacancy.ReasonCode))} />
      {actions.start || actions.stop || actions.cancel ? (
        <VStack space="sm" className="mt-2">
          {actions.start ? (
            <Button action="primary" className="min-h-[44px]" onPress={onStart} testID="vacancy-detail-start">
              <ButtonText>{t('vacancies.start_campaign')}</ButtonText>
            </Button>
          ) : null}
          {actions.stop ? (
            <Button variant="outline" action="secondary" className="min-h-[44px]" onPress={() => onReason('stop')} testID="vacancy-detail-stop">
              <ButtonText>{t('vacancies.stop_campaign')}</ButtonText>
            </Button>
          ) : null}
          {actions.cancel ? (
            <Button variant="outline" action="negative" className="min-h-[44px]" onPress={() => onReason('cancel')} testID="vacancy-detail-cancel">
              <ButtonText>{t('vacancies.cancel_vacancy')}</ButtonText>
            </Button>
          ) : null}
        </VStack>
      ) : null}
      <SectionTitle title={t('vacancies.campaigns')} />
      {detail.Campaigns.length === 0 ? (
        <Text size="sm" className="text-typography-500" testID="vacancy-detail-no-campaigns">
          {t('vacancies.no_campaigns')}
        </Text>
      ) : (
        detail.Campaigns.map((campaign) => <CampaignRow key={campaign.VacancyCampaignId} campaign={campaign} timeZone={timeZone} />)
      )}
      <SectionTitle title={t('vacancies.offers_header')} />
      {detail.Offers.length === 0 ? (
        <Text size="sm" className="text-typography-500" testID="vacancy-detail-no-offers">
          {t('vacancies.no_offers_sent')}
        </Text>
      ) : (
        detail.Offers.map((offer) => <OfferRow key={offer.VacancyOfferId} offer={offer} />)
      )}
      {detail.CanManage ? (
        <Text size="xs" className="mt-4 text-typography-500">
          {t('vacancies.manage_on_web')}
        </Text>
      ) : null}
    </VStack>
  );
};

function VacancyDetailContent({ id }: { id: number }) {
  const { t } = useTranslation();
  const detail = useVacanciesStore((state) => state.detailsById[String(id)] ?? null);
  const missing = useVacanciesStore((state) => state.missingIds[String(id)] === true);
  const loading = useVacanciesStore((state) => state.loading.detail === true);
  const failed = useVacanciesStore((state) => (state.errors.detail ?? null) !== null);
  const [previewing, setPreviewing] = useState(false);
  const [reasonAction, setReasonAction] = useState<VacancyReasonAction | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    await useVacanciesStore.getState().fetchVacancy(id, { bypassCache: true });
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const report = (outcome: VacancyActionOutcome, doneKey: string) => {
    showToast(outcome.success ? 'success' : 'error', t(outcome.success ? doneKey : vacancyErrorKey(outcome.error)));
  };

  const started = (outcome: VacancyActionOutcome) => {
    report(outcome, 'vacancies.done.started');

    if (outcome.success || outcome.error !== 'network') setPreviewing(false);
  };

  const confirmReason = async (reasonCode: number) => {
    if (!reasonAction || busy) return;
    setBusy(true);
    const store = useVacanciesStore.getState();
    const outcome = reasonAction === 'stop' ? await store.stopCampaign(id, reasonCode) : await store.cancelVacancy(id, reasonCode);

    setBusy(false);
    report(outcome, reasonAction === 'stop' ? 'vacancies.done.stopped' : 'vacancies.done.cancelled');

    if (outcome.success || outcome.error !== 'network') setReasonAction(null);
  };

  return (
    <View style={styles.fill} className="bg-background-0" testID="vacancy-detail-screen">
      <ScreenHeader title={t('vacancies.details_title')} onBack={() => goBackOr(vacancyRoutes.list())} testID="vacancy-detail-header" />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {detail ? (
          <DetailBody detail={detail} onStart={() => setPreviewing(true)} onReason={setReasonAction} />
        ) : missing ? (
          <ZeroState icon={CalendarPlus} heading={t('vacancies.error.not_found')} onRetry={load} testID="vacancy-detail-missing" />
        ) : failed && !loading ? (
          <ZeroState isError icon={CalendarPlus} heading={t('vacancies.load_failed')} onRetry={load} testID="vacancy-detail-failed" />
        ) : (
          <Loading testID="vacancy-detail-loading" />
        )}
      </KeyboardAwareScrollView>
      <CampaignPreviewSheet staffingVacancyId={previewing ? id : null} onClose={() => setPreviewing(false)} onStarted={started} />
      <ReasonSheet action={reasonAction} busy={busy} onConfirm={(code) => void confirmReason(code)} onClose={() => setReasonAction(null)} />
    </View>
  );
}

/**
 * One vacancy (`/shifts/vacancies/[id]`, Manage Vacancies): its shift, seat and window, why and how it opened, who it replaces or who
 * filled it, its callbacks and offers, and Start callback (after the preview), Stop callback and Cancel vacancy (each with a reason).
 * Filling by hand (with its labor-rule override) and the offer log stay on the website. Online only.
 */
export default function VacancyDetailScreen({ vacancyId }: VacancyDetailScreenProps) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = vacancyId ?? readVacancyParam(params.id);

  return (
    <VacanciesGate>
      {id ? (
        <VacancyDetailContent id={id} />
      ) : (
        <View style={styles.fill} className="bg-background-0">
          <ScreenHeader title={t('vacancies.details_title')} onBack={() => goBackOr(vacancyRoutes.list())} />
          <ZeroState isError icon={CalendarPlus} heading={t('vacancies.error.not_found')} testID="vacancy-detail-invalid" />
        </View>
      )}
    </VacanciesGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
});
