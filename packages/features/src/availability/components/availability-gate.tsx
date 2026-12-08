import { getActiveVariant } from '@resgrid/config';
import { useAvailabilityStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Loading, ZeroState } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import { CalendarClock } from 'lucide-react-native';
import React from 'react';

import { useAvailabilityVisibility } from '../hooks/use-availability-visibility';

export interface AvailabilityGateProps {
  children: React.ReactNode;
  /** Where a hidden availability route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const retryAccess = async (): Promise<void> => {
  await useAvailabilityStore.getState().fetchAccess({ bypassCache: true });
};

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps the availability routes: renders only while availability is on (Shifts module, Shifts.Availability, GetAvailabilityAccess),
 * waits while that is unknown, and sends the member home when it is not. The first access read failing offers another try instead of
 * waiting forever.
 */
export const AvailabilityGate: React.FC<AvailabilityGateProps> = ({ children, homeHref }) => {
  const { t } = useTranslation();
  const visibility = useAvailabilityVisibility();
  const accessError = useAvailabilityStore((state) => state.errors.access ?? null);
  const loadingAccess = useAvailabilityStore((state) => state.loading.access === true);

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  if (visibility === 'loading') {
    return accessError && !loadingAccess ? (
      <ZeroState isError icon={CalendarClock} heading={t('availability.load_failed')} onRetry={retryAccess} testID="availability-gate-failed" />
    ) : (
      <Loading testID="availability-gate-loading" />
    );
  }

  return <>{children}</>;
};
