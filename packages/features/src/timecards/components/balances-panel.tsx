import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useTimecardsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Loading, RefreshFailedNotice, ZeroState } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import { Wallet } from 'lucide-react-native';
import React, { useCallback, useEffect } from 'react';

import { timecardRoutes } from '../routes';
import { TimecardScroll } from './timecard-scroll';
import { TimecardBalances } from './timecard-sections';

/** The member's leave and comp-time banks; a bank opens its ledger. */
export const BalancesPanel: React.FC = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const balances = useTimecardsStore((state) => state.balances);
  const isLoading = useTimecardsStore((state) => state.loading.balances === true);
  const loadFailed = useTimecardsStore((state) => (state.errors.balances ?? null) !== null);

  const load = useCallback(async () => {
    await useTimecardsStore.getState().fetchBalances({ bypassCache: true });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = balances?.Balances ?? [];

  return (
    <TimecardScroll onRefresh={load} testID="timecard-balances-tab">
      {balances === null && isLoading ? <Loading testID="timecard-balances-loading" /> : null}
      {balances !== null && loadFailed && !isLoading ? <RefreshFailedNotice message={t('timecards.balances_load_failed')} onRetry={load} testID="timecard-balances-refresh-failed" /> : null}
      {balances === null && loadFailed && !isLoading ? <ZeroState isError icon={Wallet} heading={t('timecards.balances_load_failed')} onRetry={load} testID="timecard-balances-failed" /> : null}
      {balances !== null && rows.length === 0 ? <ZeroState icon={Wallet} heading={t('timecards.no_balances')} onRetry={load} testID="timecard-balances-empty" /> : null}
      <TimecardBalances balances={rows} onOpen={(balance) => pushRoutePath(router, timecardRoutes.bank(balance.BankId))} testID="timecard-balance" />
    </TimecardScroll>
  );
};
