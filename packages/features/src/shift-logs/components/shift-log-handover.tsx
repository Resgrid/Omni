import { type ShiftLogCommand, useShiftLogsStore } from '@resgrid/data';
import { useIsOnline } from '@resgrid/features/calls/hooks/use-connectivity';
import { ProtectedLabel } from '@resgrid/features/data-protection';
import { useTranslation } from '@resgrid/i18n';
import { SHIFT_LOG_SUMMARY_MAX_LENGTH, type ShiftLogDetail } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonSpinner, ButtonText, HStack, showToast, Text, Textarea, TextareaInput, useThemeColors, View, VStack } from '@resgrid/ui';
import { CheckCheck, Lock, type LucideIcon, PenLine, Save } from 'lucide-react-native';
import React, { useEffect, useRef, useState } from 'react';

import { formatLogTime, shiftLogErrorCode, shiftLogErrorKey, shiftLogStateAction, shiftLogStateKey } from '../lib/shift-log-format';

export interface ShiftLogHandoverProps {
  detail: ShiftLogDetail;
  timeZone: string | null;
  readOnly: boolean;
}

type HandoverBusy = ShiftLogCommand | 'summary' | null;

const COMMANDS: readonly { key: ShiftLogCommand; flag: 'CanSignHandover' | 'CanAcknowledge' | 'CanFinalize'; icon: LucideIcon; action: 'primary' | 'positive' | 'secondary' }[] = [
  { key: 'sign', flag: 'CanSignHandover', icon: PenLine, action: 'primary' },
  { key: 'acknowledge', flag: 'CanAcknowledge', icon: CheckCheck, action: 'positive' },
  { key: 'finalize', flag: 'CanFinalize', icon: Lock, action: 'secondary' },
];

/**
 * The handover of a log: where it stands, the handover summary (protected: withheld without the ADP grant) and, from the log's Can flags,
 * saving the summary, signing the outgoing handover (an attest of this session: the statement shown is the one signed), acknowledging
 * the incoming one and finalizing. Each is online only.
 */
export const ShiftLogHandover: React.FC<ShiftLogHandoverProps> = ({ detail, timeZone, readOnly }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const isOnline = useIsOnline();
  const log = detail.Log;
  const [summary, setSummary] = useState(detail.HandoverSummary ?? '');
  const [busy, setBusy] = useState<HandoverBusy>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const can = detail.Can;
  const nameOf = (userId: string | null | undefined): string => (userId ? (detail.Names?.[userId] ?? '') : '');
  const offered = readOnly ? [] : COMMANDS.filter((command) => can[command.flag]);
  const canEditSummary = !readOnly && can.CanEditSummary && !detail.SummaryWithheld;
  const savedSummary = detail.HandoverSummary ?? '';
  // Typed but not saved: signing saves it first, so the signed handover holds the summary on the screen.
  const summaryDirty = canEditSummary && summary.trim() !== savedSummary.trim();
  // The summary the editor last took from the log.
  const synced = useRef(savedSummary);

  // A newer copy of the log (someone else saved, or a save answered) replaces what is typed only while nothing new was typed: text
  // typed while a save was out stays.
  useEffect(() => {
    const previous = synced.current;

    synced.current = savedSummary;
    setSummary((current) => (current === previous ? savedSummary : current));
  }, [savedSummary]);

  const run = async (key: Exclude<HandoverBusy, null>, work: () => Promise<boolean>, doneKey: string) => {
    setBusy(key);
    setErrorCode(null);

    try {
      if (await work()) showToast('success', t(doneKey));
      else setErrorCode(shiftLogErrorCode(useShiftLogsStore.getState().actionError));
    } finally {
      setBusy(null);
    }
  };

  const command = (key: ShiftLogCommand) =>
    run(
      key,
      async () => {
        const store = useShiftLogsStore.getState();

        // Signing attests the handover as shown: an unsaved summary is saved first, and a refused save signs nothing.
        if (key === 'sign' && summaryDirty && !(await store.saveSummary(log.Id, summary))) return false;

        return store.runCommand(log.Id, key, key === 'sign' ? t('shift_logs.sign_statement') : null);
      },
      `shift_logs.done.${key}`
    );

  return (
    <VStack space="sm" className="rounded-xl border border-outline-200 bg-background-0 p-3" testID="shift-log-handover">
      <HStack space="sm" className="items-center">
        <Text className="flex-1 font-semibold text-typography-900" accessibilityRole="header">
          {t('shift_logs.handover')}
        </Text>
        <Badge action={shiftLogStateAction(log.State)} testID="shift-log-state">
          <BadgeText>{t(shiftLogStateKey(log.State))}</BadgeText>
        </Badge>
      </HStack>
      {log.HandoverSignedOn ? (
        <Text size="sm" className="text-typography-700" testID="shift-log-signed">
          {t('shift_logs.signed_by', { name: nameOf(log.HandoverSignedByUserId) || t('shift_logs.someone'), date: formatLogTime(log.HandoverSignedOn, timeZone, i18n.language) })}
        </Text>
      ) : null}
      {log.AcknowledgedOn ? (
        <Text size="sm" className="text-typography-700" testID="shift-log-acknowledged">
          {t('shift_logs.acknowledged_by', { name: nameOf(log.AcknowledgedByUserId) || t('shift_logs.someone'), date: formatLogTime(log.AcknowledgedOn, timeZone, i18n.language) })}
        </Text>
      ) : null}

      {errorCode ? (
        <Text accessibilityRole="alert" className="text-error-600" testID="shift-log-handover-error">
          {t(shiftLogErrorKey(errorCode))}
        </Text>
      ) : null}

      <Text size="sm" className="font-semibold uppercase text-typography-600">
        {t('shift_logs.summary')}
      </Text>
      {detail.SummaryWithheld ? (
        <ProtectedLabel size="sm" testID="shift-log-summary-protected" />
      ) : canEditSummary ? (
        <VStack space="xs">
          {/* Locked while Sign saves and signs: the summary the handover attests is the one on the screen when it is signed. */}
          <Textarea isReadOnly={busy === 'sign'}>
            <TextareaInput
              value={summary}
              onChangeText={setSummary}
              placeholder={t('shift_logs.summary_hint')}
              accessibilityLabel={t('shift_logs.summary')}
              maxLength={SHIFT_LOG_SUMMARY_MAX_LENGTH}
              testID="shift-log-summary-input"
            />
          </Textarea>
          <Button
            variant="outline"
            className="min-h-[44px] self-start"
            onPress={() => void run('summary', () => useShiftLogsStore.getState().saveSummary(log.Id, summary), 'shift_logs.done.summary')}
            isDisabled={busy !== null || !isOnline || !summaryDirty}
            accessibilityLabel={t('shift_logs.save_summary')}
            testID="shift-log-summary-save"
          >
            {busy === 'summary' ? (
              <ButtonSpinner />
            ) : (
              <View>
                <Save size={16} color={colors.icon} />
              </View>
            )}
            <ButtonText>{t('shift_logs.save_summary')}</ButtonText>
          </Button>
        </VStack>
      ) : (
        <Text className={detail.HandoverSummary ? 'text-typography-800' : 'text-typography-500'} testID="shift-log-summary">
          {detail.HandoverSummary || t('shift_logs.summary_none')}
        </Text>
      )}

      {can.CanSignHandover && !readOnly ? (
        <Text size="sm" className="text-typography-600" testID="shift-log-sign-statement">
          {t('shift_logs.sign_statement')}
        </Text>
      ) : null}
      {offered.length > 0 ? (
        <View className="flex-row flex-wrap" testID="shift-log-commands">
          {offered.map((item) => {
            const Icon = item.icon;

            return (
              <Button
                key={item.key}
                action={item.action}
                variant={item.action === 'secondary' ? 'outline' : 'solid'}
                className="mb-2 mr-2 min-h-[44px]"
                onPress={() => void command(item.key)}
                isDisabled={busy !== null || !isOnline}
                accessibilityLabel={t(`shift_logs.command.${item.key}`)}
                testID={`shift-log-${item.key}`}
              >
                {busy === item.key ? (
                  <ButtonSpinner />
                ) : (
                  <View>
                    <Icon size={18} color={item.action === 'secondary' ? colors.icon : colors.textInverse} />
                  </View>
                )}
                <ButtonText>{t(`shift_logs.command.${item.key}`)}</ButtonText>
              </Button>
            );
          })}
        </View>
      ) : null}
      {!isOnline && (offered.length > 0 || canEditSummary) ? (
        <Text size="sm" className="text-typography-500" testID="shift-log-handover-offline">
          {t('shift_logs.online_only')}
        </Text>
      ) : null}
    </VStack>
  );
};
