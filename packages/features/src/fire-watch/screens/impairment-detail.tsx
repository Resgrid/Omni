import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { isFireProtectionUnavailable, useFireProtectionStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { FireNotificationPhase } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonText, HStack, Loading, RefreshControl, ScreenHeader, ScrollView, Text, View, VStack, ZeroState } from '@resgrid/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ShieldAlert } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

import { useFireWatchVisibility } from '../hooks/use-fire-watch-visibility';
import { hoursAndMinutes, impairmentKindKey, impairmentStateKey, measureKey, notificationPartyKey, precautionKeys, systemTypeKey } from '../lib/watch-format';
import { fireWatchRoutes, readFireWatchParam } from '../routes';

const Row: React.FC<{ label: string; value: string | null | undefined; testID?: string }> = ({ label, value, testID }) =>
  value ? (
    <HStack className="justify-between py-1" testID={testID}>
      <Text className="text-typography-600">{label}</Text>
      <Text className="ml-3 flex-1 text-right text-typography-900">{value}</Text>
    </HStack>
  ) : null;

const Section: React.FC<{ title: string; children: React.ReactNode; testID?: string }> = ({ title, children, testID }) => (
  <VStack space="xs" className="rounded-xl border border-outline-200 bg-background-0 p-3" testID={testID}>
    <Text className="text-sm font-semibold uppercase text-typography-600" accessibilityRole="header">
      {title}
    </Text>
    {children}
  </VStack>
);

function ImpairmentContent({ id }: { id: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const timeZone = useDepartmentTimeZone();
  const view = useFireProtectionStore((state) => state.impairmentsById[id]);
  const isLoading = useFireProtectionStore((state) => state.loading.impairment === true);
  const loadError = useFireProtectionStore((state) => state.errors.impairment ?? null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    await useFireProtectionStore.getState().fetchImpairment(id, { bypassCache: true });
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!view) {
    if (isLoading) return <Loading />;

    return <ZeroState isError icon={ShieldAlert} heading={t(loadError?.code === 'not_found' ? 'fire_watch.impairment.not_found' : 'fire_watch.load_failed')} onRetry={load} testID="fire-impairment-missing" />;
  }

  const impairment = view.Impairment;
  const when = (value: string | null | undefined) => (value ? formatUtcInDepartmentTime(value, timeZone, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null);
  const rolling = hoursAndMinutes(view.RollingMinutes);
  const total = hoursAndMinutes(view.TotalMinutes);
  const threshold = hoursAndMinutes(impairment.ThresholdMinutes);
  const precautions = precautionKeys(impairment.Precautions);
  const linkedWatchId = view.Watch?.Id ?? null;

  const refresh = async () => {
    setRefreshing(true);

    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.screen} className="bg-background-50" testID="fire-impairment-screen">
      <ScreenHeader title={impairment.Title || t('fire_watch.impairment.untitled')} onBack={() => goBackOr(fireWatchRoutes.list())} testID="fire-impairment-header" />
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <VStack space="md" className="w-full max-w-3xl self-center">
          <VStack space="xs">
            <Text className="text-xl font-bold text-typography-900" accessibilityRole="header">
              {impairment.Title || t('fire_watch.impairment.untitled')}
            </Text>
            <HStack space="sm" className="flex-wrap">
              <Badge action="muted">
                <BadgeText>{t(impairmentStateKey(impairment.State))}</BadgeText>
              </Badge>
              <Badge action={impairment.Kind === 2 ? 'error' : 'info'}>
                <BadgeText>{t(impairmentKindKey(impairment.Kind))}</BadgeText>
              </Badge>
              {view.NeedsMeasure ? (
                <Badge action="error" testID="fire-impairment-needs-measure">
                  <BadgeText>{t('fire_watch.impairment.needs_measure')}</BadgeText>
                </Badge>
              ) : view.OverThreshold ? (
                <Badge action="warning">
                  <BadgeText>{t('fire_watch.impairment.over_threshold')}</BadgeText>
                </Badge>
              ) : null}
            </HStack>
            <Text className="text-sm text-typography-500">{t('fire_watch.impairment.read_only')}</Text>
          </VStack>

          <Section title={t('fire_watch.impairment.clock_title')} testID="fire-impairment-clock">
            <Row label={t('fire_watch.impairment.rolling_label')} value={t('fire_watch.impairment.hours_minutes', { hours: rolling.hours, minutes: rolling.minutes })} />
            <Row label={t('fire_watch.impairment.threshold_label')} value={t('fire_watch.impairment.hours_minutes', { hours: threshold.hours, minutes: threshold.minutes })} />
            <Row label={t('fire_watch.impairment.total_label')} value={t('fire_watch.impairment.hours_minutes', { hours: total.hours, minutes: total.minutes })} />
            <Row label={t('fire_watch.impairment.reaches_threshold')} value={when(view.ReachesThresholdOn)} />
            <Row label={t('fire_watch.impairment.measure_label')} value={t(measureKey(impairment.Measure))} />
          </Section>

          <Section title={t('fire_watch.impairment.details_title')}>
            <Row label={t('fire_watch.impairment.area')} value={impairment.Area} />
            <Row label={t('fire_watch.impairment.tag_number')} value={impairment.TagNumber} />
            <Row label={t('fire_watch.impairment.coordinator')} value={impairment.CoordinatorUserId ? (view.Names[impairment.CoordinatorUserId] ?? null) : null} />
            <Row label={t('fire_watch.impairment.planned_start')} value={when(impairment.PlannedStartOn)} />
            <Row label={t('fire_watch.impairment.started')} value={when(impairment.StartedOn)} />
            <Row label={t('fire_watch.impairment.expected_restore')} value={when(impairment.ExpectedRestoreOn)} />
            <Row label={t('fire_watch.impairment.restored')} value={when(impairment.RestoredOn)} />
          </Section>

          <Section title={t('fire_watch.impairment.systems_title')} testID="fire-impairment-systems">
            {view.Systems.length === 0 ? <Text className="text-typography-600">{t('fire_watch.impairment.no_systems')}</Text> : null}
            {view.Systems.map((system) => (
              <HStack key={system.Id} className="justify-between border-b border-outline-100 py-2">
                <Text className="flex-1 text-typography-900">{system.Label || t(systemTypeKey(system.SystemType))}</Text>
                <Text className="text-sm text-typography-500">{t(systemTypeKey(system.SystemType))}</Text>
              </HStack>
            ))}
          </Section>

          {precautions.length > 0 ? (
            <Section title={t('fire_watch.impairment.precautions_title')}>
              {precautions.map((key) => (
                <Text key={key} className="text-typography-900">
                  • {t(key)}
                </Text>
              ))}
            </Section>
          ) : null}

          <Section title={t('fire_watch.impairment.notifications_title')} testID="fire-impairment-notifications">
            {view.Requirements.length === 0 ? <Text className="text-typography-600">{t('fire_watch.impairment.no_requirements')}</Text> : null}
            {view.Requirements.map((requirement) => (
              <HStack key={`${requirement.Party}-${requirement.Phase}`} className="items-center justify-between py-1">
                <Text className="flex-1 text-typography-900">
                  {t(notificationPartyKey(requirement.Party))} · {requirement.Phase === FireNotificationPhase.Restoration ? t('fire_watch.impairment.phase_restoration') : t('fire_watch.impairment.phase_shut_off')}
                </Text>
                <Badge action={requirement.Done ? 'success' : 'warning'}>
                  <BadgeText>{requirement.Done ? t('fire_watch.impairment.notified', { time: when(requirement.Done.NotifiedOn) ?? '' }) : t('fire_watch.impairment.owed')}</BadgeText>
                </Badge>
              </HStack>
            ))}
          </Section>

          {linkedWatchId ? (
            <Button variant="outline" onPress={() => pushRoutePath(router, fireWatchRoutes.watch(linkedWatchId))} testID="fire-impairment-watch">
              <ButtonText>{t('fire_watch.impairment.open_watch')}</ButtonText>
            </Button>
          ) : null}
        </VStack>
      </ScrollView>
    </View>
  );
}

/** One impairment, read only on phones (edited on the web): its clock against the threshold, systems, precautions and notices owed. */
export default function FireImpairmentDetailScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = readFireWatchParam(params.id);
  const visibility = useFireWatchVisibility();
  const boardError = useFireProtectionStore((state) => state.errors.board ?? null);

  if (!id) {
    return (
      <View style={styles.screen} className="bg-background-50">
        <ScreenHeader title={t('fire_watch.impairment.title')} onBack={() => goBackOr(fireWatchRoutes.list())} />
        <ZeroState isError icon={ShieldAlert} heading={t('fire_watch.impairment.not_found')} testID="fire-impairment-invalid" />
      </View>
    );
  }

  if (visibility === 'hidden' || isFireProtectionUnavailable(boardError)) {
    return (
      <View style={styles.screen} className="bg-background-50">
        <ScreenHeader title={t('fire_watch.impairment.title')} onBack={() => goBackOr(fireWatchRoutes.list())} />
        <ZeroState icon={ShieldAlert} heading={t('fire_watch.unavailable')} description={t('fire_watch.unavailable_help')} testID="fire-impairment-unavailable" />
      </View>
    );
  }

  return <ImpairmentContent id={id} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
});
