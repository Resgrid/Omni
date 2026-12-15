import { securityStore } from '@resgrid/auth';
import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useRecallsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { RecallStatus } from '@resgrid/models';
import { Fab, SharedTabs, type TabItem, Text, useFabListPadding, useRouteTab, useThemeColors, View } from '@resgrid/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Plus } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { RecallAnswerCard, TokenRecallCard } from '../components/recall-answer-card';
import { RecallGate } from '../components/recall-gate';
import { RecallList, RecallSectionHeader } from '../components/recall-list';
import { RecallRow } from '../components/recall-row';
import { readRecallTokenParam, recallRoutes, type RecallTab } from '../routes';

const ALL_TABS: readonly RecallTab[] = ['mine', 'recalls'];
const MEMBER_TABS: readonly RecallTab[] = ['mine'];

const TAB_TITLES: Record<RecallTab, string> = { mine: 'recall.tab_mine', recalls: 'recall.tab_recalls' };

function RecallContent() {
  const { t } = useTranslation();
  const router = useRouter();
  const colors = useThemeColors();
  const fabListPadding = useFabListPadding();
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const token = readRecallTokenParam(params.token);
  const myRecalls = useRecallsStore((state) => state.myRecalls);
  const recalls = useRecallsStore((state) => state.recalls);
  const loading = useRecallsStore((state) => state.loading);
  const errors = useRecallsStore((state) => state.errors);
  const canStart = securityStore((state) => state.rights?.CanStartRecall === true);
  const tabs = canStart ? ALL_TABS : MEMBER_TABS;
  const tabKeys = useMemo(() => tabs.map((key) => ({ key })), [tabs]);
  const routeTab = useRouteTab(tabKeys);
  const tab = tabs[routeTab.activeIndex] ?? 'mine';
  // The push's token once Core answered for it: its card goes away whatever the outcome.
  const [answeredToken, setAnsweredToken] = useState<string | null>(null);

  const loadMine = useCallback(async () => {
    await useRecallsStore.getState().fetchMyRecalls({ bypassCache: true });
  }, []);

  const loadRecalls = useCallback(async () => {
    await useRecallsStore.getState().fetchRecalls({ bypassCache: true });
  }, []);

  // Every visit reads My recalls again (a recall closes on its own; another device may have answered).
  useFocusEffect(
    useCallback(() => {
      void loadMine();
    }, [loadMine])
  );

  useEffect(() => {
    if (tab === 'recalls') void loadRecalls();
  }, [tab, loadRecalls]);

  const pushed = token && myRecalls ? (myRecalls.find((mine) => mine.Token.trim().toLowerCase() === token) ?? null) : null;
  // The pushed recall first, then the rest as Core lists them.
  const mine = useMemo(() => (myRecalls ? (pushed ? [pushed, ...myRecalls.filter((entry) => entry !== pushed)] : myRecalls) : []), [myRecalls, pushed]);
  const showTokenCard = token !== null && myRecalls !== null && pushed === null && answeredToken !== token;
  const openRecalls = useMemo(() => (recalls ?? []).filter((recall) => recall.Status === RecallStatus.Open), [recalls]);
  const closedRecalls = useMemo(() => (recalls ?? []).filter((recall) => recall.Status !== RecallStatus.Open), [recalls]);

  const open = useCallback((recallId: number) => pushRoutePath(router, recallRoutes.console(recallId)), [router]);

  const mineEmpty = mine.length === 0 && !showTokenCard;

  const minePanel = (
    <RecallList
      isEmpty={mineEmpty}
      isLoading={loading.mine === true || (myRecalls === null && (errors.mine ?? null) === null)}
      loadFailed={(errors.mine ?? null) !== null}
      emptyText={t('recall.no_mine')}
      onRefresh={loadMine}
      bottomPadding={canStart ? fabListPadding : undefined}
      testID="recall-mine"
    >
      {mine.length > 0 ? <RecallSectionHeader title={t('recall.mine_header')} /> : null}
      {showTokenCard && token ? <TokenRecallCard token={token} onAnswered={() => setAnsweredToken(token)} /> : null}
      {mine.map((entry) => (
        <RecallAnswerCard key={entry.Recall.RecallId} mine={entry} highlighted={entry === pushed} />
      ))}
    </RecallList>
  );

  const recallsPanel = (
    <RecallList
      isEmpty={(recalls ?? []).length === 0}
      isLoading={loading.recalls === true || (recalls === null && (errors.recalls ?? null) === null)}
      loadFailed={(errors.recalls ?? null) !== null}
      emptyText={t('recall.no_open')}
      onRefresh={loadRecalls}
      bottomPadding={fabListPadding}
      testID="recall-recalls"
    >
      {(recalls ?? []).length > 0 ? <RecallSectionHeader title={t('recall.open_header')} testID="recall-open-header" /> : null}
      {(recalls ?? []).length > 0 && openRecalls.length === 0 ? (
        <Text size="sm" className="mb-2 text-typography-500">
          {t('recall.no_open')}
        </Text>
      ) : null}
      {openRecalls.map((recall) => (
        <RecallRow key={recall.RecallId} recall={recall} onOpen={open} />
      ))}
      {closedRecalls.length > 0 ? <RecallSectionHeader title={t('recall.recent_header')} testID="recall-recent-header" /> : null}
      {closedRecalls.map((recall) => (
        <RecallRow key={recall.RecallId} recall={recall} onOpen={open} />
      ))}
    </RecallList>
  );

  const items: TabItem[] = tabs.map((key) => ({
    key,
    title: TAB_TITLES[key],
    badge: key === 'mine' && mine.length > 0 ? mine.length : undefined,
    content: key === 'mine' ? minePanel : recallsPanel,
  }));

  return (
    <View style={styles.fill} className="bg-background-50" testID="recall-screen">
      <SharedTabs tabs={items} activeIndex={routeTab.activeIndex} onChange={routeTab.selectIndex} variant="pills" className="flex-1" tabStyle={styles.tab} />
      {canStart ? (
        <Fab size="lg" placement="bottom right" onPress={() => router.push(recallRoutes.create())} accessibilityLabel={t('recall.start_fab')} testID="recall-start">
          <View>
            <Plus size={24} color={colors.textInverse} />
          </View>
        </Fab>
      ) : null}
    </View>
  );
}

/**
 * Recall (Shifts SM5 emergency recall and deployment poll, Responder; `/shifts/recall`): the open recalls waiting for the member's answer
 * (Coming with an ETA, or Can't come; changeable while open) and, for Start Recall holders, open and recently closed recalls (each opens its
 * headcount console) and Start a recall. An `RC:{token}` push opens it with `?token=`. Online only; hidden while Shifts.Recall is off.
 */
export default function RecallScreen() {
  return (
    <RecallGate>
      <RecallContent />
    </RecallGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tab: { minHeight: 44 },
});
