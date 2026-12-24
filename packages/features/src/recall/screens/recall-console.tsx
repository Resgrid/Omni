import { useRecallsStore } from '@resgrid/data';
import { ConfirmDialog } from '@resgrid/features/auth-ui';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { type RecallConsoleResultData, RecallKind, type RecallResponseResultData, RecallStatus } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonText, HStack, KeyboardAwareScrollView, Loading, ScreenHeader, showToast, Switch, Text, View, VStack, ZeroState } from '@resgrid/ui';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Siren } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { RecallGate } from '../components/recall-gate';
import { formatRecallMoment, formatRecallUpdated, orderRecallResponses, RECALL_CONSOLE_REFRESH_MS, recallAnswerAction, recallAnswerKey, recallErrorKey, recallKindKey } from '../lib/recall-format';
import { readRecallParam, recallRoutes } from '../routes';

export interface RecallConsoleScreenProps {
  /** Tests and embedding pass the id; the route reads `[id]`. */
  recallId?: number;
}

const Tile: React.FC<{ label: string; value: number; tone?: 'positive' | 'negative' | 'neutral'; testID: string }> = ({ label, value, tone = 'neutral', testID }) => (
  <VStack className="mb-2 mr-2 min-w-[96px] flex-1 rounded-lg border border-outline-100 bg-background-0 p-2" testID={testID}>
    <Text size="xs" className="text-typography-600">
      {label}
    </Text>
    <Text className={`text-2xl font-bold ${tone === 'positive' ? 'text-success-700' : tone === 'negative' ? 'text-error-700' : 'text-typography-900'}`} testID={`${testID}-value`}>
      {String(value)}
    </Text>
  </VStack>
);

const ResponseRow: React.FC<{ response: RecallResponseResultData; kind: number }> = ({ response, kind }) => {
  const { t } = useTranslation();
  const testID = `recall-response-${response.UserId}`;
  const eta = response.EtaMinutes === null || response.EtaMinutes === undefined ? '' : t('recall.eta_minutes', { minutes: response.EtaMinutes });

  return (
    <HStack space="sm" className="mb-2 min-h-[44px] items-center rounded-lg border border-outline-100 bg-background-0 p-3" testID={testID}>
      <VStack className="flex-1">
        <Text size="sm" className="font-medium text-typography-900">
          {response.Name?.trim() || t('recall.unknown_member')}
        </Text>
        {response.OnDeployment ? (
          <Text size="xs" className="text-typography-600">
            {t('recall.on_deployment')}
          </Text>
        ) : null}
      </VStack>
      {eta ? (
        <Text size="sm" className="font-semibold text-success-700" testID={`${testID}-eta`}>
          {eta}
        </Text>
      ) : null}
      <Badge action={recallAnswerAction(response.Answer)} size="sm" testID={`${testID}-answer`}>
        <BadgeText>{t(recallAnswerKey(response.Answer, kind))}</BadgeText>
      </Badge>
    </HStack>
  );
};

const Headcount: React.FC<{ data: RecallConsoleResultData }> = ({ data }) => {
  const { t } = useTranslation();
  const count = data.Headcount;
  const poll = data.Recall.Kind === RecallKind.DeploymentPoll;
  const needed = count.Needed ?? null;

  return (
    <VStack space="xs" testID="recall-headcount">
      <HStack className="flex-wrap">
        {needed === null ? null : <Tile label={t('recall.tile.needed')} value={needed} testID="recall-tile-needed" />}
        <Tile label={t(poll ? 'recall.tile.available' : 'recall.tile.coming')} value={count.Coming} tone="positive" testID="recall-tile-coming" />
        <Tile label={t('recall.tile.cant')} value={count.Cant} tone="negative" testID="recall-tile-cant" />
        <Tile label={t('recall.tile.pending')} value={count.Pending} testID="recall-tile-pending" />
        <Tile label={t('recall.tile.no_answer')} value={count.NoAnswer} testID="recall-tile-no-answer" />
      </HStack>
      {needed === null ? null : count.Short > 0 ? (
        <Text size="sm" className="font-semibold text-warning-700" testID="recall-short">
          {t('recall.short_of', { count: count.Short })}
        </Text>
      ) : (
        <Text size="sm" className="font-semibold text-success-700" testID="recall-target-met">
          {t('recall.target_met')}
        </Text>
      )}
      {count.NotReached > 0 ? (
        <Text size="sm" className="text-error-600" testID="recall-not-reached">
          {t('recall.not_reached', { count: count.NotReached })}
        </Text>
      ) : null}
      {count.Unsent > 0 ? (
        <Text size="sm" className="text-typography-600" testID="recall-unsent">
          {t('recall.unsent', { count: count.Unsent })}
        </Text>
      ) : null}
    </VStack>
  );
};

function ConsoleContent({ id }: { id: number }) {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const data = useRecallsStore((state) => state.consolesById[String(id)] ?? null);
  const missing = useRecallsStore((state) => state.missingIds[String(id)] === true);
  const loading = useRecallsStore((state) => state.loading.console === true);
  const failed = useRecallsStore((state) => (state.errors.console ?? null) !== null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [closing, setClosing] = useState(false);
  const [standDown, setStandDown] = useState(true);
  const [busy, setBusy] = useState(false);
  const isOpen = data?.Recall.Status === RecallStatus.Open;
  const emergency = data?.Recall.Kind === RecallKind.Emergency;
  const responses = useMemo(() => orderRecallResponses(data?.Responses ?? []), [data]);

  const load = useCallback(
    async (silent: boolean) => {
      const read = await useRecallsStore.getState().fetchConsole(id, { bypassCache: true, silent });

      if (read) setUpdatedAt(new Date());
    },
    [id]
  );

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load])
  );

  // While the recall is open and the console is on screen, the headcount is read again every 10 seconds (quietly: no spinner).
  useFocusEffect(
    useCallback(() => {
      if (!isOpen) return undefined;
      const timer = setInterval(() => void load(true), RECALL_CONSOLE_REFRESH_MS);

      return () => clearInterval(timer);
    }, [isOpen, load])
  );

  const close = async () => {
    if (busy) return;
    setBusy(true);
    const outcome = await useRecallsStore.getState().closeRecall(id, emergency === true && standDown);

    setBusy(false);
    showToast(outcome.success ? 'success' : 'error', t(outcome.success ? 'recall.closed_message' : recallErrorKey(outcome.error)));

    if (outcome.success || outcome.error !== 'network') setClosing(false);
  };

  const body = (): React.ReactNode => {
    if (!data) {
      return missing ? (
        <ZeroState icon={Siren} heading={t('recall.error.not_found')} onRetry={() => load(false)} testID="recall-console-missing" />
      ) : failed && !loading ? (
        <ZeroState isError icon={Siren} heading={t('recall.load_failed')} onRetry={() => load(false)} testID="recall-console-failed" />
      ) : (
        <Loading testID="recall-console-loading" />
      );
    }

    const recall = data.Recall;
    const closes = formatRecallMoment(recall.ClosesOn, timeZone, i18n.language);
    const closed = formatRecallMoment(recall.ClosedOn, timeZone, i18n.language);
    const audience = [data.GroupName?.trim() || t('recall.whole_department'), data.RoleNames.filter(Boolean).join(', '), recall.IncludeOnDuty ? t('recall.includes_on_duty') : ''].filter(Boolean).join(' · ');

    return (
      <VStack space="md" testID={`recall-console-${recall.RecallId}`}>
        <HStack className="items-center justify-between" space="sm">
          <Badge action={emergency ? 'error' : 'info'} size="md">
            <BadgeText>{t(recallKindKey(recall.Kind))}</BadgeText>
          </Badge>
          <Badge action={isOpen ? 'success' : 'muted'} size="md" testID="recall-console-status">
            <BadgeText>{t(isOpen ? 'recall.status.open' : 'recall.status.closed')}</BadgeText>
          </Badge>
        </HStack>
        {recall.Message?.trim() ? (
          <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header">
            {recall.Message.trim()}
          </Text>
        ) : null}
        {recall.ReportTo?.trim() ? <Text className="text-typography-800">{t('recall.report_to_value', { place: recall.ReportTo.trim() })}</Text> : null}
        {data.DeploymentName?.trim() ? <Text className="text-typography-800">{data.DeploymentName.trim()}</Text> : null}
        <Text size="sm" className="text-typography-600" testID="recall-console-audience">
          {[audience, t('recall.recipients', { count: recall.Recipients })].join(' · ')}
        </Text>
        <Text size="sm" className="text-typography-600">
          {[formatRecallMoment(recall.StartedOn, timeZone, i18n.language), closed ? t('recall.closed_at', { time: closed }) : closes ? t('recall.closes_at', { time: closes }) : t('recall.closes_never')]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <Headcount data={data} />
        {updatedAt ? (
          <Text size="xs" className="text-typography-500" testID="recall-console-updated">
            {[t('recall.last_updated', { time: formatRecallUpdated(updatedAt, timeZone, i18n.language) }), isOpen ? t('recall.auto_refresh') : ''].filter(Boolean).join(' · ')}
          </Text>
        ) : null}
        {isOpen ? (
          <Button action="negative" variant="outline" className="min-h-[44px]" onPress={() => setClosing(true)} testID="recall-console-close">
            <ButtonText>{t('recall.close_button')}</ButtonText>
          </Button>
        ) : null}
        <Text className="mt-2 text-lg font-semibold text-typography-900" accessibilityRole="header">
          {t('recall.responses_header')}
        </Text>
        {responses.map((response) => (
          <ResponseRow key={response.UserId} response={response} kind={recall.Kind} />
        ))}
      </VStack>
    );
  };

  return (
    <View style={styles.fill} className="bg-background-50" testID="recall-console-screen">
      <ScreenHeader title={t('recall.console_title')} onBack={() => goBackOr(recallRoutes.list())} testID="recall-console-header" />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {body()}
      </KeyboardAwareScrollView>
      <ConfirmDialog
        isOpen={closing}
        title={t('recall.close_button')}
        message={t('recall.close_confirm')}
        confirmLabel={t('recall.close_button')}
        cancelLabel={t('recall.cancel')}
        onConfirm={() => void close()}
        onCancel={() => setClosing(false)}
        destructive
        isBusy={busy}
        testID="recall-close-confirm"
      >
        {emergency ? (
          <HStack className="min-h-[44px] items-center justify-between" space="sm">
            <Text size="sm" className="flex-1 text-typography-800">
              {t('recall.stand_down_label')}
            </Text>
            <Switch value={standDown} onValueChange={setStandDown} isDisabled={busy} accessibilityLabel={t('recall.stand_down_label')} aria-label={t('recall.stand_down_label')} testID="recall-close-stand-down" />
          </HStack>
        ) : null}
      </ConfirmDialog>
    </View>
  );
}

/**
 * A recall's headcount console (`/shifts/recall/[id]`, Start Recall): the message and who was asked, the needed / coming / can't / waiting /
 * no answer counts with how many are still short, who could not be reached, every answer with its ETA, read again every 10 seconds while
 * open and on screen, and Close (an emergency recall can send a stand-down to those coming). Online only.
 */
export default function RecallConsoleScreen({ recallId }: RecallConsoleScreenProps) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = recallId ?? readRecallParam(params.id);

  return (
    <RecallGate requiresStartRecall>
      {id ? (
        <ConsoleContent id={id} />
      ) : (
        <View style={styles.fill} className="bg-background-0">
          <ScreenHeader title={t('recall.console_title')} onBack={() => goBackOr(recallRoutes.list())} />
          <ZeroState isError icon={Siren} heading={t('recall.error.not_found')} testID="recall-console-invalid" />
        </View>
      )}
    </RecallGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
});
