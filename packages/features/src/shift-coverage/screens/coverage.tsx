import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { COVERAGE_DEFAULT_DAYS, useShiftCoverageStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { formatRotationDate } from '@resgrid/features/rotations';
import { shiftRoutes } from '@resgrid/features/shifts/routes';
import { useTranslation } from '@resgrid/i18n';
import { Loading, Pressable, RefreshControl, RefreshFailedNotice, ScrollView, SharedTabs, type TabItem, Text, usePullToRefresh, useRouteTab, View, VStack, ZeroState } from '@resgrid/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { CalendarRange } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { CoverageAlertCard } from '../components/coverage-alert-card';
import { CoverageGate } from '../components/coverage-gate';
import { CoverageNeedCard } from '../components/coverage-need-card';
import { COVERAGE_DAY_CHOICES, groupNeedsByDay, sortAlerts } from '../lib/coverage-format';
import type { CoverageTab } from '../routes';

const TABS: readonly CoverageTab[] = ['short', 'alerts'];

const TAB_KEYS = TABS.map((key) => ({ key }));

const TAB_TITLES: Record<CoverageTab, string> = { short: 'coverage.tab_short', alerts: 'coverage.tab_alerts' };

const DaysChoice: React.FC<{ value: number; onChange: (days: number) => void }> = ({ value, onChange }) => {
  const { t } = useTranslation();

  return (
    <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={t('coverage.days_label')} testID="coverage-days">
      {COVERAGE_DAY_CHOICES.map((days) => (
        <Pressable
          key={days}
          onPress={() => onChange(days)}
          accessibilityRole="radio"
          accessibilityState={{ checked: value === days }}
          accessibilityLabel={t('coverage.days', { count: days })}
          testID={`coverage-days-${days}`}
          className={`mb-2 mr-2 min-h-[44px] justify-center rounded-full border px-4 ${value === days ? 'border-primary-600 bg-primary-100' : 'border-outline-300 bg-background-0'}`}
        >
          <Text className={value === days ? 'font-semibold text-primary-800' : 'text-typography-700'}>{t('coverage.days', { count: days })}</Text>
        </Pressable>
      ))}
    </View>
  );
};

interface CoverageListProps {
  isEmpty: boolean;
  isLoading: boolean;
  loadFailed: boolean;
  emptyText: string;
  onRefresh: () => Promise<void>;
  header: React.ReactNode;
  children?: React.ReactNode;
  testID: string;
}

/** A scrolling list with pull to refresh, a spinner while it first loads, its empty state and a failed read's error state or notice. */
const CoverageList: React.FC<CoverageListProps> = ({ isEmpty, isLoading, loadFailed, emptyText, onRefresh, header, children, testID }) => {
  const { t } = useTranslation();
  const pull = usePullToRefresh(onRefresh);

  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />} testID={testID}>
      {header}
      {isEmpty && isLoading && !pull.refreshing ? <Loading testID={`${testID}-loading`} /> : null}
      {!isEmpty && loadFailed && !isLoading ? <RefreshFailedNotice message={t('coverage.load_failed')} onRetry={onRefresh} testID={`${testID}-refresh-failed`} /> : null}
      {isEmpty && !isLoading && loadFailed ? <ZeroState isError icon={CalendarRange} heading={t('coverage.load_failed')} onRetry={onRefresh} testID={`${testID}-failed`} /> : null}
      {isEmpty && !isLoading && !loadFailed ? <ZeroState icon={CalendarRange} heading={emptyText} onRetry={onRefresh} testID={`${testID}-empty`} /> : null}
      {children}
    </ScrollView>
  );
};

function CoverageContent() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const timeZone = useDepartmentTimeZone();
  const locale = i18n.language;
  const lookAhead = useShiftCoverageStore((state) => state.lookAhead);
  const isLoading = useShiftCoverageStore((state) => state.loading.lookAhead === true);
  const loadFailed = useShiftCoverageStore((state) => (state.errors.lookAhead ?? null) !== null);
  const [days, setDays] = useState(() => useShiftCoverageStore.getState().lookAheadDays ?? COVERAGE_DEFAULT_DAYS);
  const routeTab = useRouteTab(TAB_KEYS);
  const needDays = useMemo(() => groupNeedsByDay(lookAhead?.Needs ?? []), [lookAhead]);
  const alerts = useMemo(() => sortAlerts(lookAhead?.OpenAlerts ?? []), [lookAhead]);
  // Nothing read yet and no failure to show: the first answer is on its way.
  const firstLoad = isLoading || (lookAhead === null && !loadFailed);

  const load = useCallback(async () => {
    await useShiftCoverageStore.getState().fetchLookAhead(days, { bypassCache: true });
  }, [days]);

  // Every visit (and every new length) reads the look-ahead again: shift days fill and empty all the time.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const open = useCallback((shiftDayId: number) => pushRoutePath(router, shiftRoutes.day(String(shiftDayId))), [router]);
  const range = lookAhead ? t('coverage.range', { from: formatRotationDate(lookAhead.FromDate, locale), to: formatRotationDate(lookAhead.ToDate, locale) }) : '';

  const header = (
    <VStack space="xs" className="mb-2">
      <DaysChoice value={days} onChange={setDays} />
      {range ? (
        <Text size="sm" className="text-typography-600" testID="coverage-range">
          {range}
        </Text>
      ) : null}
    </VStack>
  );

  const shortPanel = (
    <CoverageList isEmpty={needDays.length === 0} isLoading={firstLoad} loadFailed={loadFailed} emptyText={t('coverage.none_short')} onRefresh={load} header={header} testID="coverage-short">
      {needDays.map((day) => (
        <VStack key={day.day} testID={`coverage-day-${day.day}`}>
          <Text size="sm" className="mb-2 mt-3 font-semibold uppercase text-typography-500" accessibilityRole="header">
            {`${formatRotationDate(day.day, locale)} · ${t('coverage.short', { count: day.shortfall })}`}
          </Text>
          {day.needs.map((need) => (
            <CoverageNeedCard key={`${need.ShiftDayId}-${need.Kind}-${need.GroupId ?? 0}-${need.RoleId ?? 0}-${need.PositionId ?? 0}`} need={need} timeZone={timeZone} onOpen={open} />
          ))}
        </VStack>
      ))}
    </CoverageList>
  );

  const alertsPanel = (
    <CoverageList isEmpty={alerts.length === 0} isLoading={firstLoad} loadFailed={loadFailed} emptyText={t('coverage.none_alerts')} onRefresh={load} header={header} testID="coverage-alerts">
      {alerts.map((alert) => (
        <CoverageAlertCard key={alert.AlertId} alert={alert} timeZone={timeZone} onOpen={open} />
      ))}
    </CoverageList>
  );

  const items: TabItem[] = TABS.map((key) => ({
    key,
    title: TAB_TITLES[key],
    badge: key === 'alerts' && alerts.length > 0 ? alerts.length : undefined,
    content: key === 'short' ? shortPanel : alertsPanel,
  }));

  return <SharedTabs tabs={items} activeIndex={routeTab.activeIndex} onChange={routeTab.selectIndex} variant="pills" className="flex-1" tabStyle={styles.tab} />;
}

/**
 * Coverage (Shifts SM4 coverage look-ahead, Responder; `/shifts/look-ahead`): for members who supervise shifts, the shift days of the
 * next 7, 14 or 31 days that are short of a group role, a seat or the minimum on the day (filled of required, how many short, how many
 * members are available), and the open shortfall alerts. Each opens its shift day. Read only and online; hidden while the department's
 * Shifts.Coverage flag is off, and says it is for supervisors to anyone else.
 */
export default function CoverageScreen() {
  return (
    <View style={styles.fill} className="bg-background-50" testID="coverage-screen">
      <CoverageGate>
        <CoverageContent />
      </CoverageGate>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1 },
  tab: { minHeight: 44 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
});
