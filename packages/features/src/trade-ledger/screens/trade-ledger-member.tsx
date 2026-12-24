import { useTradeLedgerStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useTranslation } from '@resgrid/i18n';
import { Loading, RefreshFailedNotice, ScreenHeader, View, ZeroState } from '@resgrid/ui';
import { useLocalSearchParams } from 'expo-router';
import { ArrowLeftRight } from 'lucide-react-native';
import React, { useCallback, useEffect } from 'react';
import { StyleSheet } from 'react-native';

import { ForgiveSheet } from '../components/forgive-sheet';
import { LedgerScroll } from '../components/ledger-parts';
import { MemberLedgerView } from '../components/member-ledger-view';
import { TradeLedgerGate } from '../components/trade-ledger-gate';
import { useForgive } from '../hooks/use-forgive';
import { readTradeLedgerParam, tradeLedgerRoutes } from '../routes';

export interface TradeLedgerMemberScreenProps {
  /** Defaults to the `id` route param (`/shifts/trade-ledger/member/[id]`). */
  userId?: string;
}

function MemberContent({ userId }: { userId: string }) {
  const { t } = useTranslation();
  const ledger = useTradeLedgerStore((state) => state.membersById[userId] ?? null);
  const missing = useTradeLedgerStore((state) => state.missingMemberIds[userId] === true);
  const isLoading = useTradeLedgerStore((state) => state.loading.member === true);
  const loadError = useTradeLedgerStore((state) => state.errors.member ?? null);
  const forgive = useForgive();

  const load = useCallback(async () => {
    await useTradeLedgerStore.getState().fetchMember(userId, { bypassCache: true });
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!ledger) {
    // Only a 404 says the member is not the manager's to see: a read that failed (offline, a server error) offers another try.
    return (
      <View style={styles.fill} className="bg-background-0">
        <ScreenHeader title={t('trade_ledger.title')} onBack={() => goBackOr(tradeLedgerRoutes.list())} />
        {isLoading && !missing ? (
          <Loading testID="trade-ledger-member-loading" />
        ) : missing ? (
          <ZeroState isError icon={ArrowLeftRight} heading={t('trade_ledger.member_missing')} onRetry={load} testID="trade-ledger-member-missing" />
        ) : loadError !== null ? (
          <ZeroState isError icon={ArrowLeftRight} heading={t('trade_ledger.load_failed')} onRetry={load} testID="trade-ledger-member-failed" />
        ) : (
          <Loading testID="trade-ledger-member-loading" />
        )}
      </View>
    );
  }

  return (
    <View style={styles.fill} className="bg-background-50" testID="trade-ledger-member-screen">
      <ScreenHeader title={ledger.Name || t('trade_ledger.member')} onBack={() => goBackOr(tradeLedgerRoutes.list())} testID="trade-ledger-member-header" />
      <LedgerScroll onRefresh={load} testID="trade-ledger-member-scroll">
        {loadError !== null && !isLoading ? <RefreshFailedNotice message={t('trade_ledger.load_failed')} onRetry={load} testID="trade-ledger-member-refresh-failed" /> : null}
        <MemberLedgerView ledger={ledger} own={false} onForgive={forgive.open} />
      </LedgerScroll>
      <ForgiveSheet debt={forgive.debt} viewerUserId={null} busy={forgive.busy} error={forgive.error} onConfirm={(hours) => void forgive.confirm(hours)} onClose={forgive.close} />
    </View>
  );
}

/**
 * One member's trade ledger (Shifts SM4, Responder; `/shifts/trade-ledger/member/[id]`), as a ledger manager opens it from the department
 * ledger: the member's totals, hours owed each way with Forgive on their behalf, balances, history and the rules.
 */
export default function TradeLedgerMemberScreen({ userId }: TradeLedgerMemberScreenProps) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = userId ?? readTradeLedgerParam(params.id);

  return (
    <TradeLedgerGate>
      {id ? (
        <MemberContent userId={id} />
      ) : (
        <View style={styles.fill} className="bg-background-0">
          <ScreenHeader title={t('trade_ledger.title')} onBack={() => goBackOr(tradeLedgerRoutes.list())} />
          <ZeroState isError icon={ArrowLeftRight} heading={t('trade_ledger.member_missing')} testID="trade-ledger-member-invalid" />
        </View>
      )}
    </TradeLedgerGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
