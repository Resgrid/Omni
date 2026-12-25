import { replaceRoutePath } from '@resgrid/core/navigation/route-paths';
import { type RecallFailureCode, usePersonnelStore, useRecallsStore } from '@resgrid/data';
import { ConfirmDialog } from '@resgrid/features/auth-ui';
import { useUnsavedChanges } from '@resgrid/features/auth-ui/hooks/use-unsaved-changes';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { ShiftChoiceChips } from '@resgrid/features/vacancies';
import { useTranslation } from '@resgrid/i18n';
import { RECALL_LIMITS, type StartRecallInput } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, HStack, Input, InputField, KeyboardAwareScrollView, ScreenHeader, showToast, Switch, Text, Textarea, TextareaInput, View, VStack } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { RecallGate } from '../components/recall-gate';
import { parseNeededCount, RECALL_EXTRA_CHANNELS, recallChannels, recallErrorKey } from '../lib/recall-format';
import { recallRoutes } from '../routes';

/** The start form, checked: the input Core takes, or the refusal Core would give. */
type BuiltRecall = { ok: true; input: StartRecallInput } | { ok: false; problem: RecallFailureCode };

/** The whole department in the group chips. */
const WHOLE_DEPARTMENT = 'all';

/** Personnel filter options carry groups as `G:{id}` and roles as `R:{id}` (Core GetPersonnelFilterOptions). */
const optionsOf = (options: readonly { Id: string; Type: string; Name: string }[], type: 'Groups' | 'Roles', prefix: 'G:' | 'R:') =>
  options.flatMap((option) => (option.Type === type && option.Id.startsWith(prefix) && /^\d+$/.test(option.Id.slice(2)) ? [{ value: option.Id.slice(2), label: option.Name }] : []));

const Label: React.FC<{ text: string; help?: string }> = ({ text, help }) => (
  <VStack>
    <Text size="sm" className="font-medium text-typography-800">
      {text}
    </Text>
    {help ? (
      <Text size="xs" className="text-typography-500">
        {help}
      </Text>
    ) : null}
  </VStack>
);

const SwitchRow: React.FC<{ label: string; value: boolean; onChange: (value: boolean) => void; isDisabled: boolean; testID: string }> = ({ label, value, onChange, isDisabled, testID }) => (
  <HStack className="min-h-[44px] items-center justify-between" space="sm">
    <Text size="sm" className="flex-1 text-typography-800">
      {label}
    </Text>
    <Switch value={value} onValueChange={onChange} isDisabled={isDisabled} accessibilityLabel={label} aria-label={label} testID={testID} />
  </HStack>
);

function StartRecallForm() {
  const { t } = useTranslation();
  const router = useRouter();
  const filterOptions = usePersonnelStore((state) => state.filterOptions);
  const [message, setMessage] = useState('');
  const [reportTo, setReportTo] = useState('');
  const [group, setGroup] = useState(WHOLE_DEPARTMENT);
  const [roles, setRoles] = useState<string[]>([]);
  const [needed, setNeeded] = useState('');
  const [channels, setChannels] = useState({ sms: true, voice: false, email: false });
  const [includeOnDuty, setIncludeOnDuty] = useState(false);
  const [problem, setProblem] = useState<RecallFailureCode | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const groupOptions = useMemo(() => [{ value: WHOLE_DEPARTMENT, label: t('recall.whole_department') }, ...optionsOf(filterOptions, 'Groups', 'G:')], [filterOptions, t]);
  const roleOptions = useMemo(() => optionsOf(filterOptions, 'Roles', 'R:'), [filterOptions]);

  useEffect(() => {
    void usePersonnelStore.getState().getPersonnelFilterOptions();
  }, []);

  const toggleRole = (value: string) => setRoles((current) => (current.includes(value) ? current.filter((role) => role !== value) : current.length < RECALL_LIMITS.maxRoles ? [...current, value] : current));

  /** The input Core takes, or the refusal it would give (checked here first so a bad form never sends). */
  const build = (): BuiltRecall => {
    const text = message.trim();
    const count = parseNeededCount(needed);

    if (text === '' || text.length > RECALL_LIMITS.messageLength) return { ok: false, problem: 'invalid_message' };

    if (reportTo.trim().length > RECALL_LIMITS.reportToLength) return { ok: false, problem: 'invalid_report_to' };

    if (count === undefined) return { ok: false, problem: 'invalid_needed' };

    return {
      ok: true,
      input: {
        Message: text,
        ReportTo: reportTo.trim() || null,
        GroupId: group === WHOLE_DEPARTMENT ? null : Number(group),
        RoleIds: roles.map(Number),
        NeededCount: count,
        Channels: recallChannels(channels),
        IncludeOnDuty: includeOnDuty,
      },
    };
  };

  const review = () => {
    const built = build();

    setProblem(built.ok ? null : built.problem);

    if (built.ok) setConfirming(true);
  };

  const unsaved = useUnsavedChanges(message.trim() !== '' || reportTo.trim() !== '' || needed !== '' || roles.length > 0);

  const start = async () => {
    const built = build();

    if (!built.ok || busy) return;

    setBusy(true);
    const outcome = await useRecallsStore.getState().startRecall(built.input);

    setBusy(false);
    setConfirming(false);

    if (!outcome.success) {
      setProblem(outcome.error);
      showToast('error', t(recallErrorKey(outcome.error)));

      return;
    }

    showToast('success', outcome.sent < outcome.recipients ? t('recall.started_sending', { sent: outcome.sent, count: outcome.recipients }) : t('recall.started', { count: outcome.recipients }));

    unsaved.release();

    if (outcome.recallId !== null) replaceRoutePath(router, recallRoutes.console(outcome.recallId));
    else goBackOr(recallRoutes.list());
  };

  return (
    <View style={styles.fill} className="bg-background-0" testID="start-recall-screen">
      {unsaved.dialog}
      <ScreenHeader title={t('recall.start_title')} onBack={() => goBackOr(recallRoutes.list())} testID="start-recall-header" />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <VStack space="lg">
          <Text size="sm" className="text-typography-600">
            {t('recall.start_help')}
          </Text>
          <VStack space="xs">
            <Label text={t('recall.message_label')} help={t('recall.message_help')} />
            <Textarea size="md" isInvalid={problem === 'invalid_message'} isDisabled={busy}>
              <TextareaInput value={message} onChangeText={setMessage} maxLength={RECALL_LIMITS.messageLength} accessibilityLabel={t('recall.message_label')} testID="start-recall-message" />
            </Textarea>
          </VStack>
          <VStack space="xs">
            <Label text={t('recall.report_to_label')} help={t('recall.report_to_help')} />
            <Input isInvalid={problem === 'invalid_report_to'} isDisabled={busy}>
              <InputField
                value={reportTo}
                onChangeText={setReportTo}
                maxLength={RECALL_LIMITS.reportToLength}
                accessibilityLabel={t('recall.report_to_label')}
                aria-label={t('recall.report_to_label')}
                testID="start-recall-report-to"
              />
            </Input>
          </VStack>
          <VStack space="xs">
            <Label text={t('recall.group_label')} />
            <ShiftChoiceChips options={groupOptions} selected={[group]} onToggle={setGroup} isDisabled={busy} accessibilityLabel={t('recall.group_label')} testID="start-recall-group" />
          </VStack>
          {roleOptions.length > 0 ? (
            <VStack space="xs">
              <Label text={t('recall.roles_label')} help={t('recall.roles_help')} />
              <ShiftChoiceChips options={roleOptions} selected={roles} onToggle={toggleRole} multiple isDisabled={busy} accessibilityLabel={t('recall.roles_label')} testID="start-recall-roles" />
            </VStack>
          ) : null}
          <VStack space="xs">
            <Label text={t('recall.needed_label')} help={t('recall.needed_help')} />
            <Input isInvalid={problem === 'invalid_needed'} isDisabled={busy}>
              <InputField
                value={needed}
                onChangeText={setNeeded}
                keyboardType="number-pad"
                maxLength={5}
                accessibilityLabel={t('recall.needed_label')}
                aria-label={t('recall.needed_label')}
                testID="start-recall-needed"
              />
            </Input>
          </VStack>
          <VStack space="xs">
            <Label text={t('recall.channels_label')} help={t('recall.channels_help')} />
            {RECALL_EXTRA_CHANNELS.map((channel) => (
              <SwitchRow
                key={channel.id}
                label={t(channel.key)}
                value={channels[channel.id]}
                onChange={(value) => setChannels((current) => ({ ...current, [channel.id]: value }))}
                isDisabled={busy}
                testID={`start-recall-channel-${channel.id}`}
              />
            ))}
          </VStack>
          <SwitchRow label={t('recall.include_on_duty')} value={includeOnDuty} onChange={setIncludeOnDuty} isDisabled={busy} testID="start-recall-on-duty" />
          <Text size="xs" className="text-typography-500">
            {t('recall.emergency_cost_note')}
          </Text>
          {problem ? (
            <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="start-recall-problem">
              {t(recallErrorKey(problem))}
            </Text>
          ) : null}
          <Button action="negative" className="min-h-[44px]" onPress={review} isDisabled={busy} accessibilityState={{ disabled: busy, busy }} testID="start-recall-submit">
            {busy ? <ButtonSpinner /> : null}
            <ButtonText>{t('recall.start_button')}</ButtonText>
          </Button>
        </VStack>
      </KeyboardAwareScrollView>
      <ConfirmDialog
        isOpen={confirming}
        title={t('recall.start_title')}
        message={t('recall.start_confirm')}
        confirmLabel={t('recall.start_button')}
        cancelLabel={t('recall.cancel')}
        onConfirm={() => void start()}
        onCancel={() => setConfirming(false)}
        destructive
        isBusy={busy}
        testID="start-recall-confirm"
      />
    </View>
  );
}

/**
 * Start an emergency recall (`/shifts/recall/new`, Start Recall): the message, where to report, a group or the whole department, roles,
 * the number needed, text / voice / email on top of push, and members on duty too; confirmed before it is sent, then its console opens.
 * An emergency recall ignores quiet hours and caps. Deployment polls start on the website.
 */
export default function StartRecallScreen() {
  return (
    <RecallGate requiresStartRecall>
      <StartRecallForm />
    </RecallGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
});
