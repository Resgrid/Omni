import { securityStore } from '@resgrid/auth';
import { getActiveVariant } from '@resgrid/config';
import { useRecallsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Loading, ZeroState } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import { Siren } from 'lucide-react-native';
import React from 'react';

import { useRecallVisibility } from '../hooks/use-recall-visibility';

export interface RecallGateProps {
  children: React.ReactNode;
  /** Start, console: only Start Recall holders (and department admins, who hold it) see what is inside. */
  requiresStartRecall?: boolean;
  /** Where a hidden recall route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const retryMine = async (): Promise<void> => {
  await useRecallsStore.getState().fetchMyRecalls({ bypassCache: true });
};

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps every recall route: renders only while recall is on (Shifts module, Shifts.Recall, no 404 from GetMyRecalls), waits while that is
 * unknown, and sends a push or deep link home when it is off. The start form and console also need Start Recall: without it they say so.
 */
export const RecallGate: React.FC<RecallGateProps> = ({ children, requiresStartRecall = false, homeHref }) => {
  const { t } = useTranslation();
  const visibility = useRecallVisibility();
  const mineError = useRecallsStore((state) => state.errors.mine ?? null);
  const loadingMine = useRecallsStore((state) => state.loading.mine === true);
  const canStart = securityStore((state) => state.rights?.CanStartRecall === true);

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  if (visibility === 'loading') {
    return mineError && !loadingMine ? <ZeroState isError icon={Siren} heading={t('recall.load_failed')} onRetry={retryMine} testID="recall-gate-failed" /> : <Loading testID="recall-gate-loading" />;
  }

  if (requiresStartRecall && !canStart) return <ZeroState isError icon={Siren} heading={t('recall.error.not_allowed')} testID="recall-gate-not-allowed" />;

  return <>{children}</>;
};
