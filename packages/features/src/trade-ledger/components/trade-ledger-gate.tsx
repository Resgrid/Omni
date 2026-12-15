import { getActiveVariant } from '@resgrid/config';
import { useTradeLedgerStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Loading, ZeroState } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import { ArrowLeftRight } from 'lucide-react-native';
import React from 'react';

import { useTradeLedgerVisibility } from '../hooks/use-trade-ledger-visibility';

export interface TradeLedgerGateProps {
  children: React.ReactNode;
  /** Where a hidden trade ledger route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const retryAccess = async (): Promise<void> => {
  await useTradeLedgerStore.getState().fetchAccess({ bypassCache: true });
};

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps the trade ledger routes: renders only while the ledger is on (Shifts module, Shifts.TradeLedger, GetTradeLedgerAccess), waits while
 * that is unknown, and sends the member home when it is not. The first access read failing offers another try instead of waiting forever.
 */
export const TradeLedgerGate: React.FC<TradeLedgerGateProps> = ({ children, homeHref }) => {
  const { t } = useTranslation();
  const visibility = useTradeLedgerVisibility();
  const accessError = useTradeLedgerStore((state) => state.errors.access ?? null);
  const loadingAccess = useTradeLedgerStore((state) => state.loading.access === true);

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  if (visibility === 'loading') {
    return accessError && !loadingAccess ? (
      <ZeroState isError icon={ArrowLeftRight} heading={t('trade_ledger.load_failed')} onRetry={retryAccess} testID="trade-ledger-gate-failed" />
    ) : (
      <Loading testID="trade-ledger-gate-loading" />
    );
  }

  return <>{children}</>;
};
