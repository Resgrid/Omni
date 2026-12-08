import { getActiveVariant } from '@resgrid/config';
import { useShiftCoverageStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Loading, ZeroState } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import { CalendarRange } from 'lucide-react-native';
import React from 'react';

import { useCoverageVisibility } from '../hooks/use-coverage-visibility';

export interface CoverageGateProps {
  children: React.ReactNode;
  /** Where a hidden coverage route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const retryAccess = async (): Promise<void> => {
  await useShiftCoverageStore.getState().fetchAccess({ bypassCache: true });
};

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps the coverage route: renders only while coverage is on (Shifts module, Shifts.Coverage, GetCoverageAccess) and the member may read
 * it, waits while that is unknown, and sends the member home when it is off. A member who supervises no shifts is told it is for
 * supervisors (with Refresh: the access is read again, as a new group admin role arrives).
 */
export const CoverageGate: React.FC<CoverageGateProps> = ({ children, homeHref }) => {
  const { t } = useTranslation();
  const visibility = useCoverageVisibility();
  const canView = useShiftCoverageStore((state) => state.access?.CanView === true);
  const accessError = useShiftCoverageStore((state) => state.errors.access ?? null);
  const loadingAccess = useShiftCoverageStore((state) => state.loading.access === true);

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  if (visibility === 'loading') {
    return accessError && !loadingAccess ? <ZeroState isError icon={CalendarRange} heading={t('coverage.load_failed')} onRetry={retryAccess} testID="coverage-gate-failed" /> : <Loading testID="coverage-gate-loading" />;
  }

  if (!canView) {
    return <ZeroState icon={CalendarRange} heading={t('coverage.not_allowed')} description={t('coverage.not_allowed_description')} onRetry={retryAccess} testID="coverage-not-allowed" />;
  }

  return <>{children}</>;
};
