import { getActiveVariant } from '@resgrid/config';
import { useCallbackListsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Loading, ZeroState } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import { ListOrdered } from 'lucide-react-native';
import React from 'react';

import { useCallbackListsVisibility } from '../hooks/use-callback-lists-visibility';

export interface CallbackListsGateProps {
  children: React.ReactNode;
  /** Where a hidden callback-lists route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const retryLists = async (): Promise<void> => {
  await useCallbackListsStore.getState().fetchMyLists({ bypassCache: true });
};

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps every callback-lists route: renders only while the Hiring Assistant is on (Shifts module, Workforce.Pro and
 * Workforce.HiringAssistant, no 404 from GetMyLists), waits while that is unknown, and sends a deep link home when it is off. The first
 * read failing offers another try.
 */
export const CallbackListsGate: React.FC<CallbackListsGateProps> = ({ children, homeHref }) => {
  const { t } = useTranslation();
  const visibility = useCallbackListsVisibility();
  const listsError = useCallbackListsStore((state) => state.errors.lists ?? null);
  const loadingLists = useCallbackListsStore((state) => state.loading.lists === true);

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  if (visibility === 'loading') {
    return listsError && !loadingLists ? (
      <ZeroState isError icon={ListOrdered} heading={t('callback_lists.load_failed')} onRetry={retryLists} testID="callback-lists-gate-failed" />
    ) : (
      <Loading testID="callback-lists-gate-loading" />
    );
  }

  return <>{children}</>;
};
