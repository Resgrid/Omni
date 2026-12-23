import { useActiveVariant } from '@resgrid/config';
import { useShiftLogsStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useProtectedReveal } from '@resgrid/features/data-protection';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonSpinner, ButtonText, HStack, KeyboardAwareScrollView, Loading, ScreenHeader, Text, useThemeColors, View, VStack, ZeroState } from '@resgrid/ui';
import { useLocalSearchParams } from 'expo-router';
import { Lock, NotebookPen } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo } from 'react';
import { StyleSheet } from 'react-native';

import { ShiftLogDigest } from '../components/shift-log-digest';
import { ShiftLogEntries } from '../components/shift-log-entries';
import { ShiftLogHandover } from '../components/shift-log-handover';
import { ShiftLogsAccessBanner, ShiftLogsGate } from '../components/shift-logs-gate';
import { formatLogWindow, type ShiftLogTargets } from '../lib/shift-log-format';
import { readShiftLogParam, shiftLogRoutes } from '../routes';

export interface ShiftLogDetailScreenProps {
  /** Defaults to the `id` route param (`/shift-logs/[id]`). */
  logId?: string;
}

function ShiftLogDetailContent({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const variant = useActiveVariant();
  const detail = useShiftLogsStore((state) => state.detailsById[id] ?? null);
  const isLoading = useShiftLogsStore((state) => state.loading.log === true);
  const loadError = useShiftLogsStore((state) => state.errors.log ?? null);
  const readOnly = useShiftLogsStore((state) => state.access?.ReadOnly === true);

  const load = useCallback(async () => {
    await useShiftLogsStore.getState().fetchLog(id, { bypassCache: true });
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Entry text and the summary arrive decrypted only on a request carrying the grant: unlocking reads the log again.
  const { reveal, isRequesting } = useProtectedReveal(() => void load());

  // Where activity lines open here: the module's own screen when this app routes it.
  const targets: ShiftLogTargets = useMemo(
    () => ({
      calls: true,
      units: true,
      checklists: variant.capabilities.checkIn.self,
      tasks: variant.modules.includes('tasks'),
      workOrders: variant.modules.includes('work-orders'),
      fireWatch: variant.modules.includes('fire-watch'),
    }),
    [variant]
  );

  if (!detail) {
    // Only an answer says the log does not exist (404, or no log in the reply): a read that failed (offline, a server error) offers another try.
    const failed = loadError !== null && loadError.status !== 404;

    return (
      <View style={styles.fill} className="bg-background-0">
        <ScreenHeader title={t('shift_logs.log')} onBack={() => goBackOr(shiftLogRoutes.list())} />
        {isLoading ? (
          <Loading testID="shift-log-loading" />
        ) : failed ? (
          <ZeroState isError icon={NotebookPen} heading={t('shift_logs.load_failed')} onRetry={load} testID="shift-log-load-failed" />
        ) : (
          <ZeroState isError icon={NotebookPen} heading={t('shift_logs.errors.LogNotFound')} onRetry={load} testID="shift-log-missing" />
        )}
      </View>
    );
  }

  const log = detail.Log;
  const withheld = detail.SummaryWithheld || (detail.Entries ?? []).some((entry) => entry.TextWithheld);
  const crew = (detail.CrewUserIds ?? []).map((userId) => detail.Names?.[userId] || userId);

  return (
    <View style={styles.fill} className="bg-background-50" testID="shift-log-detail-screen">
      <ScreenHeader title={log.RecordNumber || t('shift_logs.log')} onBack={() => goBackOr(shiftLogRoutes.list())} testID="shift-log-detail-header" />
      <ShiftLogsAccessBanner />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <VStack space="md">
          <VStack space="xs">
            <Text className="text-xl font-bold text-typography-900" accessibilityRole="header">
              {[log.GroupName, log.ShiftName].filter(Boolean).join(' · ') || t('shift_logs.log')}
            </Text>
            <Text className="text-typography-700" testID="shift-log-window">
              {formatLogWindow(log.WindowStartUtc, log.WindowEndUtc, timeZone, i18n.language)}
            </Text>
            {crew.length > 0 ? (
              <Text size="sm" className="text-typography-600" testID="shift-log-crew">
                {t('shift_logs.crew', { names: crew.join(', ') })}
              </Text>
            ) : null}
          </VStack>

          {withheld ? (
            <HStack space="sm" className="items-center rounded-xl border border-outline-200 bg-background-0 p-3" testID="shift-log-protected">
              <View>
                <Lock size={18} color={colors.textMuted} />
              </View>
              <Text size="sm" className="flex-1 text-typography-700">
                {t('shift_logs.protected_prompt')}
              </Text>
              <Button size="sm" className="min-h-[44px]" onPress={() => void reveal()} isDisabled={isRequesting} accessibilityLabel={t('shift_logs.unlock')} testID="shift-log-unlock">
                {isRequesting ? <ButtonSpinner /> : null}
                <ButtonText>{t('shift_logs.unlock')}</ButtonText>
              </Button>
            </HStack>
          ) : null}

          <ShiftLogDigest digest={detail.Activity} title={t('shift_logs.activity')} targets={targets} timeZone={timeZone} testID="shift-log-activity" />
          <ShiftLogDigest digest={detail.OpenTasks} title={t('shift_logs.open_tasks')} targets={targets} timeZone={timeZone} testID="shift-log-open-tasks" />
          <ShiftLogEntries detail={detail} timeZone={timeZone} readOnly={readOnly} />
          <ShiftLogHandover detail={detail} timeZone={timeZone} readOnly={readOnly} />
        </VStack>
      </KeyboardAwareScrollView>
    </View>
  );
}

/**
 * One shift log (Workforce Pro, Responder; `/shift-logs/[id]`): the window and crew, the activity digest (lines open the module's own
 * screen when this app has one), the entries with Add entry (offline-capable), and the handover — summary, sign off, acknowledge,
 * finalize — from the log's Can flags. Protected text is unlocked through the ADP reveal.
 */
export default function ShiftLogDetailScreen({ logId }: ShiftLogDetailScreenProps) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = logId ?? readShiftLogParam(params.id);

  return (
    <ShiftLogsGate>
      {id ? (
        <ShiftLogDetailContent id={id} />
      ) : (
        <View style={styles.fill} className="bg-background-0">
          <ScreenHeader title={t('shift_logs.log')} onBack={() => goBackOr(shiftLogRoutes.list())} />
          <ZeroState isError icon={NotebookPen} heading={t('shift_logs.errors.LogNotFound')} testID="shift-log-invalid" />
        </View>
      )}
    </ShiftLogsGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
});
