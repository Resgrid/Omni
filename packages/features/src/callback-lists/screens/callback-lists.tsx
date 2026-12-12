import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useCallbackListsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Loading, RefreshControl, RefreshFailedNotice, ScrollView, Text, usePullToRefresh, View, ZeroState } from '@resgrid/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { ListOrdered } from 'lucide-react-native';
import React, { useCallback } from 'react';
import { StyleSheet } from 'react-native';

import { CallbackListsGate } from '../components/callback-lists-gate';
import { CallbackPositionCard } from '../components/callback-position-card';
import { OfferHistoryRow } from '../components/offer-history-row';
import { callbackListRoutes } from '../routes';

const SectionTitle: React.FC<{ title: string }> = ({ title }) => (
  <Text className="mb-2 mt-5 text-lg font-semibold text-typography-900" accessibilityRole="header">
    {title}
  </Text>
);

interface SectionStateProps {
  /** Rows to show (null until read). */
  count: number | null;
  isLoading: boolean;
  loadFailed: boolean;
  emptyText: string;
  onRetry: () => Promise<void>;
  testID: string;
  children: React.ReactNode;
}

/** A section's rows, its spinner while the first read is out, its empty state, or a failed read's retry. */
const SectionState: React.FC<SectionStateProps> = ({ count, isLoading, loadFailed, emptyText, onRetry, testID, children }) => {
  const { t } = useTranslation();

  if (count !== null && count > 0) {
    return (
      <>
        {loadFailed && !isLoading ? <RefreshFailedNotice message={t('callback_lists.load_failed')} onRetry={onRetry} testID={`${testID}-refresh-failed`} /> : null}
        {children}
      </>
    );
  }

  if (isLoading || (count === null && !loadFailed)) return <Loading testID={`${testID}-loading`} />;

  return loadFailed ? (
    <ZeroState isError icon={ListOrdered} heading={t('callback_lists.load_failed')} onRetry={onRetry} testID={`${testID}-failed`} />
  ) : (
    <ZeroState icon={ListOrdered} heading={emptyText} onRetry={onRetry} testID={`${testID}-empty`} />
  );
};

function CallbackListsContent() {
  const { t } = useTranslation();
  const router = useRouter();
  const myLists = useCallbackListsStore((state) => state.myLists);
  const history = useCallbackListsStore((state) => state.history);
  const loading = useCallbackListsStore((state) => state.loading);
  const errors = useCallbackListsStore((state) => state.errors);

  const loadLists = useCallback(async () => {
    await useCallbackListsStore.getState().fetchMyLists({ bypassCache: true });
  }, []);

  const loadHistory = useCallback(async () => {
    await useCallbackListsStore.getState().fetchHistory({ bypassCache: true });
  }, []);

  const loadAll = useCallback(async () => {
    await Promise.all([loadLists(), loadHistory()]);
  }, [loadLists, loadHistory]);

  // Every visit reads both again: a place moves with every offer the department makes.
  useFocusEffect(
    useCallback(() => {
      void loadAll();
    }, [loadAll])
  );

  const pull = usePullToRefresh(loadAll);
  const open = useCallback((callbackListId: number) => pushRoutePath(router, callbackListRoutes.detail(callbackListId)), [router]);

  return (
    <View style={styles.fill} className="bg-background-50" testID="callback-lists-screen">
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />} testID="callback-lists-scroll">
        <Text size="sm" className="text-typography-600">
          {t('callback_lists.help')}
        </Text>
        <SectionTitle title={t('callback_lists.my_lists')} />
        <SectionState
          count={myLists?.length ?? null}
          isLoading={loading.lists === true}
          loadFailed={(errors.lists ?? null) !== null}
          emptyText={t('callback_lists.no_lists')}
          onRetry={loadLists}
          testID="callback-lists-mine"
        >
          {(myLists ?? []).map((position) => (
            <CallbackPositionCard key={position.CallbackListId} position={position} onOpen={open} />
          ))}
        </SectionState>
        <SectionTitle title={t('callback_lists.history')} />
        <SectionState
          count={history?.length ?? null}
          isLoading={loading.history === true}
          loadFailed={(errors.history ?? null) !== null}
          emptyText={t('callback_lists.no_history')}
          onRetry={loadHistory}
          testID="callback-lists-history"
        >
          {(history ?? []).map((item) => (
            <OfferHistoryRow key={item.CallbackListChargeId} item={item} />
          ))}
        </SectionState>
        <Text size="xs" className="mt-4 text-typography-500" testID="callback-lists-web-note">
          {t('callback_lists.manage_on_web')}
        </Text>
      </ScrollView>
    </View>
  );
}

/**
 * Callback lists (Workforce Pro SM6 Hiring Assistant, Responder; `/shifts/callback-lists`): the member's own place on each ranking list
 * ("3 of 12", or exempt), tier, hours this period and when the period started, then their offer history (each past offer or forced
 * hire with the list it came from, what became of it, what was charged and their own place when it was made). Never another member's
 * place. Online only; hidden while Workforce.Pro or Workforce.HiringAssistant is off. The lists are set up and run on the website.
 */
export default function CallbackListsScreen() {
  return (
    <CallbackListsGate>
      <CallbackListsContent />
    </CallbackListsGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1 },
});
