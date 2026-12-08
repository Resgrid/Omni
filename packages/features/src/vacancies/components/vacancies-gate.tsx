import { getActiveVariant } from '@resgrid/config';
import { useVacanciesStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Loading, ZeroState } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import { CalendarPlus } from 'lucide-react-native';
import React from 'react';

import { useVacanciesVisibility } from '../hooks/use-vacancies-visibility';

export interface VacanciesGateProps {
  children: React.ReactNode;
  /** Where a hidden callbacks route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const retryOffers = async (): Promise<void> => {
  await useVacanciesStore.getState().fetchMyOffers({ bypassCache: true });
};

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps every callbacks route: renders only while callbacks are on (Shifts module, Shifts.Vacancies, no 404 from GetMyOffers), waits
 * while that is unknown, and sends a push or deep link home when they are off. The first read failing offers another try.
 */
export const VacanciesGate: React.FC<VacanciesGateProps> = ({ children, homeHref }) => {
  const { t } = useTranslation();
  const visibility = useVacanciesVisibility();
  const offersError = useVacanciesStore((state) => state.errors.offers ?? null);
  const loadingOffers = useVacanciesStore((state) => state.loading.offers === true);

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  if (visibility === 'loading') {
    return offersError && !loadingOffers ? (
      <ZeroState isError icon={CalendarPlus} heading={t('vacancies.load_failed')} onRetry={retryOffers} testID="vacancies-gate-failed" />
    ) : (
      <Loading testID="vacancies-gate-loading" />
    );
  }

  return <>{children}</>;
};
