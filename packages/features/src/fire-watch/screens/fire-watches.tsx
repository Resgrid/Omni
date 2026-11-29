import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useFireProtectionStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import type { FireImpairmentSummary } from '@resgrid/models';
import { Badge, BadgeText, HStack, Loading, Pressable, RefreshControl, ScrollView, SharedTabs, type TabItem, Text, useRouteTab, View, VStack, ZeroState } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import { Flame, ShieldAlert } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { FireWatchRow } from '../components/fire-watch-row';
import { useFireWatchVisibility } from '../hooks/use-fire-watch-visibility';
import { hoursAndMinutes, impairmentKindKey, impairmentStateKey, sortMyWatches } from '../lib/watch-format';
import { fireWatchRoutes } from '../routes';

type FireWatchTab = 'mine' | 'active' | 'impairments';

const TABS: readonly FireWatchTab[] = ['mine', 'active', 'impairments'];
const TAB_KEYS = TABS.map((key) => ({ key }));

const ImpairmentRow: React.FC<{ row: FireImpairmentSummary; onOpen: (id: string) => void }> = ({ row, onOpen }) => {
  const { t } = useTranslation();
  const { Impairment: impairment } = row;
  const rolling = hoursAndMinutes(row.RollingMinutes);

  return (
    <Pressable onPress={() => onOpen(impairment.Id)} accessibilityRole="button" className="mb-2 rounded-xl border border-outline-200 bg-background-0 p-3" testID={`fire-impairment-row-${impairment.Id}`}>
      <VStack space="xs">
        <HStack space="sm" className="items-center">
          <Text className="flex-1 font-semibold text-typography-900" numberOfLines={1}>
            {impairment.Title || t('fire_watch.impairment.untitled')}
          </Text>
          {row.NeedsMeasure ? (
            <Badge action="error">
              <BadgeText>{t('fire_watch.impairment.needs_measure')}</BadgeText>
            </Badge>
          ) : row.OverThreshold ? (
            <Badge action="warning">
              <BadgeText>{t('fire_watch.impairment.over_threshold')}</BadgeText>
            </Badge>
          ) : null}
        </HStack>
        <Text className="text-sm text-typography-600" numberOfLines={1}>
          {[impairment.Area, t(impairmentKindKey(impairment.Kind)), t(impairmentStateKey(impairment.State))].filter(Boolean).join(' · ')}
        </Text>
        <Text className="text-sm text-typography-700">
          {t('fire_watch.impairment.systems_count', { count: row.Systems })} · {t('fire_watch.impairment.rolling', { hours: rolling.hours, minutes: rolling.minutes })}
        </Text>
      </VStack>
    </Pressable>
  );
};

/**
 * "Fire watches" (Industrial ERT G3 FW3, Responder): My watches (assigned or waiting for my acceptance, most urgent first),
 * the department's active watches and the open impairments, read from the device first so they show offline. Shown only
 * while the department has the module (flag on, board not refused with 404 / 402); everything here is read only except a
 * watch's own screen.
 */
export default function FireWatchesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const visibility = useFireWatchVisibility();
  const myWatches = useFireProtectionStore((state) => state.myWatches);
  const board = useFireProtectionStore((state) => state.board);
  const impairments = useFireProtectionStore((state) => state.impairments);
  const boardError = useFireProtectionStore((state) => state.errors.board ?? null);
  const mineError = useFireProtectionStore((state) => state.errors.mine ?? null);
  const impairmentsError = useFireProtectionStore((state) => state.errors.impairments ?? null);
  const loadingBoard = useFireProtectionStore((state) => state.loading.board === true);
  const [refreshing, setRefreshing] = useState(false);
  const routeTab = useRouteTab(TAB_KEYS);

  const load = useCallback(async () => {
    const store = useFireProtectionStore.getState();

    await store.fetchBoard({ bypassCache: true });

    if (useFireProtectionStore.getState().availability !== 'available') return;
    await Promise.allSettled([store.fetchMyWatches({ bypassCache: true }), store.fetchImpairments({ bypassCache: true })]);
  }, []);

  useEffect(() => {
    if (visibility === 'visible') void load();
  }, [load, visibility]);

  const refresh = useCallback(async () => {
    setRefreshing(true);

    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const mine = useMemo(() => sortMyWatches(myWatches), [myWatches]);
  const active = useMemo(() => sortMyWatches(board?.Watches ?? []), [board]);
  const openWatch = useCallback((id: string) => pushRoutePath(router, fireWatchRoutes.watch(id)), [router]);
  const openImpairment = useCallback((id: string) => pushRoutePath(router, fireWatchRoutes.impairment(id)), [router]);

  if (visibility === 'hidden') return <ZeroState icon={Flame} heading={t('fire_watch.unavailable')} description={t('fire_watch.unavailable_help')} testID="fire-watches-unavailable" />;

  if (visibility === 'loading') {
    // The board never answered on this device yet: offline, show why and offer another try.
    return boardError && !loadingBoard ? <ZeroState isError icon={Flame} heading={t('fire_watch.load_failed')} onRetry={load} testID="fire-watches-load-failed" /> : <Loading />;
  }

  const panel = (key: FireWatchTab, content: React.ReactNode) => (
    <ScrollView contentContainerStyle={styles.panel} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />} testID={`fire-watches-${key}`}>
      {content}
    </ScrollView>
  );

  const counts = board ? (
    <HStack space="sm" className="mb-3 flex-wrap" testID="fire-watches-counts">
      <Text className="text-sm text-typography-600">{t('fire_watch.counts.impaired_systems', { count: board.ImpairedSystems })}</Text>
      <Text className="text-sm text-typography-600">· {t('fire_watch.counts.over_threshold', { count: board.OverThreshold })}</Text>
      <Text className="text-sm text-typography-600">· {t('fire_watch.counts.overdue', { count: board.OverdueWatches })}</Text>
      {board.WatchesWithoutWatcher > 0 ? <Text className="text-sm font-semibold text-error-600">· {t('fire_watch.counts.without_watcher', { count: board.WatchesWithoutWatcher })}</Text> : null}
    </HStack>
  ) : null;

  const tabs: TabItem[] = [
    {
      key: 'mine',
      title: 'fire_watch.tab_mine',
      badge: mine.filter((summary) => summary.PendingForMe || summary.Overdue).length,
      badgeVariant: 'critical',
      content: panel(
        'mine',
        // A read that failed with nothing on the device is not "no watches".
        mine.length === 0 && mineError ? (
          <ZeroState isError icon={Flame} heading={t('fire_watch.load_failed')} onRetry={load} testID="fire-watches-mine-load-failed" />
        ) : mine.length === 0 ? (
          <ZeroState icon={Flame} heading={t('fire_watch.none_mine')} description={t('fire_watch.none_mine_help')} onRetry={load} testID="fire-watches-mine-empty" />
        ) : (
          mine.map((summary) => <FireWatchRow key={summary.Watch.Id} summary={summary} onOpen={openWatch} />)
        )
      ),
    },
    {
      key: 'active',
      title: 'fire_watch.tab_active',
      content: panel(
        'active',
        <>
          {counts}
          {active.length === 0 ? (
            <ZeroState icon={Flame} heading={t('fire_watch.none_active')} onRetry={load} testID="fire-watches-active-empty" />
          ) : (
            active.map((summary) => <FireWatchRow key={summary.Watch.Id} summary={summary} onOpen={openWatch} />)
          )}
        </>
      ),
    },
    {
      key: 'impairments',
      title: 'fire_watch.tab_impairments',
      badge: impairments.filter((row) => row.NeedsMeasure).length,
      badgeVariant: 'critical',
      content: panel(
        'impairments',
        <>
          <Text className="mb-2 text-sm text-typography-500">{t('fire_watch.impairment.read_only')}</Text>
          {impairments.length === 0 && impairmentsError ? (
            <ZeroState isError icon={ShieldAlert} heading={t('fire_watch.load_failed')} onRetry={load} testID="fire-impairments-load-failed" />
          ) : impairments.length === 0 ? (
            <ZeroState icon={ShieldAlert} heading={t('fire_watch.impairment.none')} onRetry={load} testID="fire-impairments-empty" />
          ) : (
            impairments.map((row) => <ImpairmentRow key={row.Impairment.Id} row={row} onOpen={openImpairment} />)
          )}
        </>
      ),
    },
  ];

  return (
    <View style={styles.screen} className="bg-background-50" testID="fire-watches-screen">
      <SharedTabs tabs={tabs} activeIndex={routeTab.activeIndex} onChange={routeTab.selectIndex} variant="pills" className="flex-1" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  panel: { padding: 16, paddingBottom: 32, flexGrow: 1 },
});
