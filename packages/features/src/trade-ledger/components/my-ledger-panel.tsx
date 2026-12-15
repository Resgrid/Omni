import { useTradeLedgerStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Loading, RefreshFailedNotice, ZeroState } from '@resgrid/ui';
import { ArrowLeftRight } from 'lucide-react-native';
import React, { useCallback, useEffect } from 'react';

import { useForgive } from '../hooks/use-forgive';
import { ForgiveSheet } from './forgive-sheet';
import { LedgerScroll } from './ledger-parts';
import { MemberLedgerView } from './member-ledger-view';

/** My trade ledger: what I owe and am owed for traded shifts, with Forgive on hours owed to me. */
export const MyLedgerPanel: React.FC = () => {
  const { t } = useTranslation();
  const mine = useTradeLedgerStore((state) => state.mine);
  const isLoading = useTradeLedgerStore((state) => state.loading.mine === true);
  const loadError = useTradeLedgerStore((state) => state.errors.mine ?? null);
  const forgive = useForgive();

  const load = useCallback(async () => {
    await useTradeLedgerStore.getState().fetchMine({ bypassCache: true });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!mine) {
    return (
      <LedgerScroll onRefresh={load} testID="trade-ledger-mine">
        {isLoading || loadError === null ? (
          <Loading testID="trade-ledger-mine-loading" />
        ) : (
          <ZeroState isError icon={ArrowLeftRight} heading={t('trade_ledger.load_failed')} onRetry={load} testID="trade-ledger-mine-failed" />
        )}
      </LedgerScroll>
    );
  }

  return (
    <>
      <LedgerScroll onRefresh={load} testID="trade-ledger-mine">
        {loadError !== null && !isLoading ? <RefreshFailedNotice message={t('trade_ledger.load_failed')} onRetry={load} testID="trade-ledger-mine-refresh-failed" /> : null}
        <MemberLedgerView ledger={mine} own onForgive={forgive.open} />
      </LedgerScroll>
      <ForgiveSheet debt={forgive.debt} viewerUserId={mine.UserId} busy={forgive.busy} error={forgive.error} onConfirm={(hours) => void forgive.confirm(hours)} onClose={forgive.close} />
    </>
  );
};
