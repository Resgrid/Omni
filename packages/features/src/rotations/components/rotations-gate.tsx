import { getActiveVariant } from '@resgrid/config';
import { useRotationsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Loading, ZeroState } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import { UsersRound } from 'lucide-react-native';
import React from 'react';

import { useRotationsVisibility } from '../hooks/use-rotations-visibility';

export interface RotationsGateProps {
  children: React.ReactNode;
  /** Where a hidden rotations route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const retryAccess = async (): Promise<void> => {
  await useRotationsStore.getState().fetchAccess({ bypassCache: true });
};

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps the rotation routes: renders only while rotations are on (Shifts module, Shifts.Rotations, GetRotationAccess), waits while that
 * is unknown, and sends the member home when they are not. The first access read failing offers another try instead of waiting forever.
 */
export const RotationsGate: React.FC<RotationsGateProps> = ({ children, homeHref }) => {
  const { t } = useTranslation();
  const visibility = useRotationsVisibility();
  const accessError = useRotationsStore((state) => state.errors.access ?? null);
  const loadingAccess = useRotationsStore((state) => state.loading.access === true);

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  if (visibility === 'loading') {
    return accessError && !loadingAccess ? <ZeroState isError icon={UsersRound} heading={t('rotations.load_failed')} onRetry={retryAccess} testID="rotations-gate-failed" /> : <Loading testID="rotations-gate-loading" />;
  }

  return <>{children}</>;
};
