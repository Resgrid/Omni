import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useShiftBidsStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { BidRoundSummaryView } from '@resgrid/models';
import { Loading, RefreshControl, RefreshFailedNotice, ScrollView, Text, usePullToRefresh, View, VStack, ZeroState } from '@resgrid/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { Gavel } from 'lucide-react-native';
import React, { useCallback, useMemo } from 'react';
import { StyleSheet } from 'react-native';

import { BidRoundCard } from '../components/bid-round-card';
import { ShiftBidsAccessBanner, ShiftBidsGate } from '../components/shift-bids-gate';
import { shiftBidRoutes } from '../routes';

function ShiftBidsContent() {
  const { t } = useTranslation();
  const router = useRouter();
  const timeZone = useDepartmentTimeZone();
  const rounds = useShiftBidsStore((state) => state.rounds);
  const isLoading = useShiftBidsStore((state) => state.loading.rounds === true);
  const listFailed = useShiftBidsStore((state) => (state.errors.rounds ?? null) !== null);
  // Core orders them: my turn first, then rounds running or about to, then finished ones (newest first).
  const ordered = useMemo(() => rounds ?? [], [rounds]);

  const load = useCallback(async () => {
    const store = useShiftBidsStore.getState();

    await Promise.allSettled([store.fetchAccess({ bypassCache: true }), store.fetchMyRounds({ bypassCache: true })]);
  }, []);

  const pull = usePullToRefresh(load);

  // Turns move on by the minute: every visit reads the rounds again (no polling while the screen is open; pull to refresh).
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const open = useCallback((round: BidRoundSummaryView) => pushRoutePath(router, shiftBidRoutes.turn(round.RoundId)), [router]);

  return (
    <View style={styles.fill} className="bg-background-50" testID="shift-bids-screen">
      <ShiftBidsAccessBanner />
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
        <Text className="mb-3 text-lg font-bold text-typography-900" accessibilityRole="header">
          {t('shift_bids.my_rounds')}
        </Text>
        {/* A refresh that failed over the rounds kept from before: they show, and so does why they may be out of date. */}
        {listFailed && ordered.length > 0 && !isLoading ? <RefreshFailedNotice message={t('shift_bids.load_failed')} onRetry={load} testID="shift-bids-refresh-failed" /> : null}
        {/* A read with nothing to show yet (on focus, a retry) shows progress; the pull's own indicator covers a pull. */}
        {ordered.length === 0 && (isLoading || (rounds === null && !listFailed)) && !pull.refreshing ? <Loading testID="shift-bids-loading" /> : null}
        {ordered.length === 0 && !isLoading && (rounds !== null || listFailed) ? (
          // "No rounds" only from an answer that had none: a read that failed (a server error, offline) offers another try.
          listFailed ? (
            <ZeroState isError icon={Gavel} heading={t('shift_bids.load_failed')} onRetry={load} testID="shift-bids-load-failed" />
          ) : (
            <ZeroState icon={Gavel} heading={t('shift_bids.none')} description={t('shift_bids.none_help')} onRetry={load} testID="shift-bids-empty" />
          )
        ) : null}
        {ordered.length > 0 ? (
          <VStack testID="shift-bids-list">
            {ordered.map((round) => (
              <BidRoundCard key={round.RoundId} round={round} timeZone={timeZone} onOpen={open} />
            ))}
          </VStack>
        ) : null}
      </ScrollView>
    </View>
  );
}

/**
 * My bid rounds (Workforce Pro SM8 bids, Responder): the rounds the member was placed in, their turn first with when it ends, each with
 * its kind, status, the member's place and the round's progress. A round opens the turn screen. Online only: read on every visit.
 */
export default function ShiftBidsScreen() {
  return (
    <ShiftBidsGate>
      <ShiftBidsContent />
    </ShiftBidsGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1 },
});
