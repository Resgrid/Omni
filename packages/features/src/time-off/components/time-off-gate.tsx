import { getActiveVariant } from '@resgrid/config';
import { useTimeOffStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Loading, ZeroState } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import { CalendarOff } from 'lucide-react-native';
import React from 'react';

import { useTimeOffVisibility } from '../hooks/use-time-off-visibility';

export interface TimeOffGateProps {
  children: React.ReactNode;
  /** Where a hidden time-off route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const retryTypes = async (): Promise<void> => {
  await useTimeOffStore.getState().fetchTypes();
};

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps every time-off route: renders only while time off is on (Shifts module, Shifts.TimeOff, no 404 from a TimeOff list),
 * waits while that is unknown, and sends a push or deep link home when it is off. The first read failing (offline before it
 * ever answered) offers another try instead of waiting forever.
 */
export const TimeOffGate: React.FC<TimeOffGateProps> = ({ children, homeHref }) => {
  const { t } = useTranslation();
  const visibility = useTimeOffVisibility();
  const typesError = useTimeOffStore((state) => state.errors.types ?? null);
  const loadingTypes = useTimeOffStore((state) => state.loading.types === true);

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  if (visibility === 'loading') {
    return typesError && !loadingTypes ? <ZeroState isError icon={CalendarOff} heading={t('time_off.load_failed')} onRetry={retryTypes} testID="time-off-gate-failed" /> : <Loading testID="time-off-gate-loading" />;
  }

  return <>{children}</>;
};
