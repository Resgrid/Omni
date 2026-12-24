import { isRedactedValue } from '@resgrid/auth';
import { formatUtcInDepartmentTime, sortByUtcTime } from '@resgrid/core/utils/dates';
import { downloadTimeOffFile, useTimeOffStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui';
import { ProtectedLabel } from '@resgrid/features/data-protection';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { FileList } from '@resgrid/features/protocols';
import { useTranslation } from '@resgrid/i18n';
import { type TimeOffRequestDetailResultData, TimeOffRequestState } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonSpinner, ButtonText, HStack, KeyboardAwareScrollView, Loading, ScreenHeader, Text, View, VStack, ZeroState } from '@resgrid/ui';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { CalendarOff } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { TimeOffAttach } from '../components/time-off-attach';
import { TimeOffConfirmSheet } from '../components/time-off-confirm-sheet';
import { TimeOffGate } from '../components/time-off-gate';
import { memberActionsFor, timeOffActionKey, TimeOffTypeDot } from '../components/time-off-row';
import { type TimeOffActionKind, useTimeOffAction } from '../hooks/use-time-off-action';
import { formatTimeOffDates, formatTimeOffHours, timeOffHistoryKey, timeOffStateAction, timeOffStateKey, timeOffTypeLabel } from '../lib/time-off-format';
import { readTimeOffParam, timeOffRoutes } from '../routes';

export interface TimeOffDetailScreenProps {
  /** Defaults to the `id` route param (`/shifts/time-off/[id]`, a deep link or a list row). */
  requestId?: number;
}

const MOMENT: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };

const Field: React.FC<{ label: string; children: React.ReactNode; testID?: string }> = ({ label, children, testID }) => (
  <VStack space="xs" testID={testID}>
    <Text size="sm" className="font-semibold uppercase text-typography-600">
      {label}
    </Text>
    {children}
  </VStack>
);

/** Private text: the value, or the protected label when Advanced Data Protection withheld it ("REDACTED" is never shown). */
const PrivateText: React.FC<{ value: string; testID: string }> = ({ value, testID }) =>
  isRedactedValue(value) ? (
    <ProtectedLabel size="sm" testID={`${testID}-protected`} />
  ) : (
    <Text className="text-typography-800" testID={testID}>
      {value}
    </Text>
  );

const DetailBody: React.FC<{ detail: TimeOffRequestDetailResultData }> = ({ detail }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const locale = i18n.language;
  const types = useTimeOffStore((state) => state.types);
  const action = useTimeOffAction();
  const [pending, setPending] = useState<TimeOffActionKind | null>(null);
  const id = detail.TimeOffRequestId;
  const dates = formatTimeOffDates(detail, timeZone, locale);
  const typeLabel = timeOffTypeLabel(t, detail.TypeName);
  const history = useMemo(() => sortByUtcTime(detail.History ?? [], (step) => step.OccurredOn), [detail.History]);

  const files = useMemo(
    () =>
      detail.SeesDetails ? (detail.Files ?? []).map((file) => ({ id: String(file.TimeOffRequestFileId), name: file.FileName || t('time_off.detail.document'), type: file.ContentType ?? null, size: file.Size })) : [],
    [detail.Files, detail.SeesDetails, t]
  );

  // A type that needs a document before approval (read from the department's types; the request does not say).
  const type = detail.TimeOffTypeId ? types.find((candidate) => candidate.TimeOffTypeId === detail.TimeOffTypeId) : undefined;
  const documentRequired = type?.RequiresDocumentation === true && !detail.HasDocument && detail.State === TimeOffRequestState.Pending;
  const memberActions = memberActionsFor(detail);

  useEffect(() => {
    if (useTimeOffStore.getState().types.length === 0) void useTimeOffStore.getState().fetchTypes();
  }, []);

  const confirm = async (note: string) => {
    if (!pending) return;
    const outcome = await action.run(pending, id, note);

    if (outcome.success || outcome.refusal !== 'network') setPending(null);
  };

  return (
    <VStack space="lg" testID="time-off-detail">
      <VStack space="xs">
        <HStack space="sm" className="items-center">
          <TimeOffTypeDot color={detail.TypeColor} />
          <Text className="flex-1 text-xl font-semibold text-typography-900" testID="time-off-detail-type-label">
            {detail.MemberName ? `${detail.MemberName} · ${typeLabel}` : typeLabel}
          </Text>
        </HStack>
        <HStack space="sm" className="flex-wrap items-center">
          <Badge action={timeOffStateAction(detail.State)} size="sm" testID="time-off-detail-state">
            <BadgeText>{t(timeOffStateKey(detail.State))}</BadgeText>
          </Badge>
          {detail.DecidedOn ? (
            <Text size="xs" className="text-typography-500">
              {t('time_off.detail.decided_on', { date: formatUtcInDepartmentTime(detail.DecidedOn, timeZone, MOMENT, locale) })}
            </Text>
          ) : null}
        </HStack>
      </VStack>

      <Field label={t('time_off.detail.dates')} testID="time-off-detail-dates">
        <Text className="text-typography-800">{dates}</Text>
        <Text size="sm" className="text-typography-600">
          {[t('time_off.hours', { hours: formatTimeOffHours(detail.Hours, locale) }), detail.ShiftDays > 0 ? t('time_off.shift_days', { count: detail.ShiftDays }) : ''].filter(Boolean).join(' · ')}
        </Text>
      </Field>

      {detail.SeesDetails ? (
        <Field label={t('time_off.detail.type')} testID="time-off-detail-type">
          <Text className="text-typography-800">{typeLabel}</Text>
        </Field>
      ) : null}

      {detail.SeesDetails && detail.Reason ? (
        <Field label={t('time_off.detail.reason')}>
          <PrivateText value={detail.Reason} testID="time-off-detail-reason" />
        </Field>
      ) : null}

      {detail.CanApprove ? (
        <VStack space="sm" testID="time-off-detail-decide">
          {detail.DecidesOutsideChain ? (
            <Text size="sm" className="rounded-lg bg-background-warning p-3 text-warning-800" accessibilityRole="alert" testID="time-off-detail-outside-chain">
              {t('time_off.detail.outside_chain_warning')}
            </Text>
          ) : null}
          <HStack space="sm">
            {(['approve', 'deny'] as const).map((kind) => (
              <Button
                key={kind}
                action={kind === 'approve' ? 'positive' : 'negative'}
                variant={kind === 'approve' ? 'solid' : 'outline'}
                className="min-h-[44px] flex-1"
                isDisabled={action.busy !== null}
                onPress={() => setPending(kind)}
                accessibilityLabel={t(timeOffActionKey(kind))}
                testID={`time-off-detail-${kind}`}
              >
                {action.busy === kind ? <ButtonSpinner /> : null}
                <ButtonText>{t(timeOffActionKey(kind))}</ButtonText>
              </Button>
            ))}
          </HStack>
        </VStack>
      ) : null}

      {memberActions.length > 0 ? (
        <HStack space="sm" className="flex-wrap" testID="time-off-detail-member-actions">
          {memberActions.map((kind) => (
            <Button
              key={kind}
              variant="outline"
              action={kind === 'end_early' ? 'secondary' : 'negative'}
              className="mb-2 min-h-[44px]"
              isDisabled={action.busy !== null}
              onPress={() => setPending(kind)}
              accessibilityLabel={t(timeOffActionKey(kind))}
              testID={`time-off-detail-${kind}`}
            >
              {action.busy === kind ? <ButtonSpinner /> : null}
              <ButtonText>{t(timeOffActionKey(kind))}</ButtonText>
            </Button>
          ))}
        </HStack>
      ) : null}

      {detail.CanAttach ? <TimeOffAttach requestId={id} required={documentRequired} /> : null}

      {detail.SeesDetails ? (
        <Field label={t('time_off.detail.files')} testID="time-off-detail-files">
          {files.length > 0 ? (
            <FileList files={files} download={(fileId) => downloadTimeOffFile(fileId)} testID="time-off-detail-file-list" />
          ) : (
            <Text size="sm" className="text-typography-500">
              {t('time_off.detail.no_files')}
            </Text>
          )}
        </Field>
      ) : null}

      {history.length > 0 ? (
        <Field label={t('time_off.detail.history')} testID="time-off-detail-history">
          {history.map((step, index) => (
            <VStack key={`${step.Outcome}-${step.OccurredOn}-${index}`} space="xs" className="border-l-2 border-outline-200 pb-2 pl-3" testID={`time-off-history-${index}`}>
              <HStack space="sm" className="flex-wrap items-center">
                <Text size="sm" className="font-medium text-typography-900">
                  {t(timeOffHistoryKey(step.Outcome))}
                </Text>
                {step.OutsideChain ? (
                  <Badge action="warning" size="sm" testID={`time-off-history-outside-${index}`}>
                    <BadgeText>{t('time_off.detail.outside_chain')}</BadgeText>
                  </Badge>
                ) : null}
              </HStack>
              <Text size="xs" className="text-typography-500">
                {[step.ActorName, formatUtcInDepartmentTime(step.OccurredOn, timeZone, MOMENT, locale)].filter(Boolean).join(' · ')}
              </Text>
              {step.Note ? <PrivateText value={step.Note} testID={`time-off-history-note-${index}`} /> : null}
            </VStack>
          ))}
        </Field>
      ) : null}

      <TimeOffConfirmSheet
        action={pending}
        subject={detail.MemberName ? `${detail.MemberName} · ${dates}` : dates}
        outsideChain={detail.DecidesOutsideChain}
        busy={action.busy !== null}
        onConfirm={(note) => void confirm(note)}
        onClose={() => setPending(null)}
      />
    </VStack>
  );
};

function TimeOffDetailContent({ id }: { id: number }) {
  const { t } = useTranslation();
  const detail = useTimeOffStore((state) => state.detailsById[String(id)] ?? null);
  const missing = useTimeOffStore((state) => state.missingIds[String(id)] === true);
  const loading = useTimeOffStore((state) => state.loading.detail === true);
  const failed = useTimeOffStore((state) => (state.errors.detail ?? null) !== null);

  const load = useCallback(async () => {
    await useTimeOffStore.getState().fetchRequest(id);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return (
    <View style={styles.fill} className="bg-background-0" testID="time-off-detail-screen">
      <ScreenHeader title={t('time_off.detail.title')} onBack={() => goBackOr(timeOffRoutes.list())} testID="time-off-detail-header" />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {detail ? (
          <DetailBody detail={detail} />
        ) : missing ? (
          <ZeroState icon={CalendarOff} heading={t('time_off.detail.not_found')} onRetry={load} testID="time-off-detail-missing" />
        ) : failed && !loading ? (
          <ZeroState isError icon={CalendarOff} heading={t('time_off.load_failed')} onRetry={load} testID="time-off-detail-failed" />
        ) : (
          <Loading testID="time-off-detail-loading" />
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

/**
 * One time-off request (deep link `/shifts/time-off/[id]`): its dates and state, the type and reason only for whoever may see
 * them (the member, their approvers, Approve Time Off holders; D14), documents, the history, Approve / Deny (with the audited
 * warning when outside the member's approvers), and the member's Withdraw / Cancel / End early. Online only.
 */
export default function TimeOffDetailScreen({ requestId }: TimeOffDetailScreenProps) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = requestId ?? readTimeOffParam(params.id);

  return (
    <TimeOffGate>
      {id ? (
        <TimeOffDetailContent id={id} />
      ) : (
        <View style={styles.fill} className="bg-background-0">
          <ScreenHeader title={t('time_off.detail.title')} onBack={() => goBackOr(timeOffRoutes.list())} />
          <ZeroState isError icon={CalendarOff} heading={t('time_off.detail.not_found')} testID="time-off-detail-invalid" />
        </View>
      )}
    </TimeOffGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
});
