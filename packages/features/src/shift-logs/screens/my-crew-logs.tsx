import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useShiftLogsStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { ShiftLogSummary } from '@resgrid/models';
import { Badge, BadgeText, HStack, Loading, Pressable, RefreshControl, RefreshFailedNotice, ScrollView, Text, usePullToRefresh, useThemeColors, View, VStack, ZeroState } from '@resgrid/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronRight, NotebookPen } from 'lucide-react-native';
import React, { useCallback, useMemo } from 'react';
import { StyleSheet } from 'react-native';

import { ShiftLogsAccessBanner, ShiftLogsGate } from '../components/shift-logs-gate';
import { formatLogWindow, shiftLogStateAction, shiftLogStateKey } from '../lib/shift-log-format';
import { shiftLogRoutes } from '../routes';

const LogRow: React.FC<{ log: ShiftLogSummary; timeZone: string | null; onOpen: (log: ShiftLogSummary) => void }> = ({ log, timeZone, onOpen }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const title = [log.GroupName, log.ShiftName].filter(Boolean).join(' · ') || log.RecordNumber || t('shift_logs.log');
  const window = formatLogWindow(log.WindowStartUtc, log.WindowEndUtc, timeZone, i18n.language);

  return (
    <Pressable
      onPress={() => onOpen(log)}
      accessibilityRole="button"
      accessibilityLabel={[title, window, t(shiftLogStateKey(log.State))].filter(Boolean).join(', ')}
      className="mb-2 min-h-[44px] rounded-xl border border-outline-200 bg-background-0 p-3"
      testID={`shift-log-row-${log.Id}`}
    >
      <HStack space="sm" className="items-center">
        <VStack className="flex-1" space="xs">
          <HStack space="sm" className="items-center">
            <Text className="flex-1 font-semibold text-typography-900" numberOfLines={2}>
              {title}
            </Text>
            <Badge action={shiftLogStateAction(log.State)} size="sm">
              <BadgeText>{t(shiftLogStateKey(log.State))}</BadgeText>
            </Badge>
          </HStack>
          <Text size="sm" className="text-typography-600">
            {[log.RecordNumber, window].filter(Boolean).join(' · ')}
          </Text>
          <Text size="sm" className="text-typography-500">
            {t('shift_logs.crew_count', { count: log.CrewCount })}
          </Text>
        </VStack>
        <View>
          <ChevronRight size={18} color={colors.icon} />
        </View>
      </HStack>
    </Pressable>
  );
};

function MyCrewLogsContent() {
  const { t } = useTranslation();
  const router = useRouter();
  const timeZone = useDepartmentTimeZone();
  const logs = useShiftLogsStore((state) => state.logs);
  const isLoading = useShiftLogsStore((state) => state.loading.logs === true);
  const listFailed = useShiftLogsStore((state) => (state.errors.logs ?? null) !== null);

  const load = useCallback(async () => {
    const store = useShiftLogsStore.getState();

    await Promise.allSettled([store.fetchAccess({ bypassCache: true }), store.fetchLogs({ bypassCache: true })]);
  }, []);

  const pull = usePullToRefresh(load);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const current = useMemo(() => logs.filter((log) => log.IsCurrent), [logs]);
  const recent = useMemo(() => logs.filter((log) => !log.IsCurrent), [logs]);
  const open = useCallback((log: ShiftLogSummary) => pushRoutePath(router, shiftLogRoutes.detail(log.Id)), [router]);

  return (
    <View style={styles.fill} className="bg-background-50" testID="shift-logs-screen">
      <ShiftLogsAccessBanner />
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
        {/* A refresh that failed over the logs kept from before: they show, and so does why they may be out of date. */}
        {listFailed && logs.length > 0 && !isLoading ? <RefreshFailedNotice message={t('shift_logs.load_failed')} onRetry={load} testID="shift-logs-refresh-failed" /> : null}
        {/* A read of an empty list (on focus, a retry) shows progress; the pull's own indicator covers a pull. */}
        {logs.length === 0 && isLoading && !pull.refreshing ? <Loading testID="shift-logs-loading" /> : null}
        {logs.length === 0 && !isLoading ? (
          // "No logs" only from an answer that had none: a read that failed (a server error, offline) offers another try.
          listFailed ? (
            <ZeroState isError icon={NotebookPen} heading={t('shift_logs.load_failed')} onRetry={load} testID="shift-logs-load-failed" />
          ) : (
            <ZeroState icon={NotebookPen} heading={t('shift_logs.none')} description={t('shift_logs.none_help')} onRetry={load} testID="shift-logs-empty" />
          )
        ) : null}
        {current.length > 0 ? (
          <VStack className="mb-4" testID="shift-logs-current">
            <Text className="mb-2 text-sm font-semibold uppercase text-typography-600" accessibilityRole="header">
              {t('shift_logs.current')}
            </Text>
            {current.map((log) => (
              <LogRow key={log.Id} log={log} timeZone={timeZone} onOpen={open} />
            ))}
          </VStack>
        ) : null}
        {recent.length > 0 ? (
          <VStack testID="shift-logs-recent">
            <Text className="mb-2 text-sm font-semibold uppercase text-typography-600" accessibilityRole="header">
              {t('shift_logs.recent')}
            </Text>
            {recent.map((log) => (
              <LogRow key={log.Id} log={log} timeZone={timeZone} onOpen={open} />
            ))}
          </VStack>
        ) : null}
      </ScrollView>
    </View>
  );
}

/**
 * My crew's log (Workforce Pro shift log and handover, Responder): the current and recent logs of the crews and groups the member
 * belongs to, each opening the log with its activity, entries and handover. Kept on the device for offline reading.
 */
export default function MyCrewLogsScreen() {
  return (
    <ShiftLogsGate>
      <MyCrewLogsContent />
    </ShiftLogsGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1 },
});
