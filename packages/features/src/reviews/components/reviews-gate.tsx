import { getActiveVariant } from '@resgrid/config';
import { useReviewsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { HStack, Loading, Text, useThemeColors, View, ZeroState } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import { BadgeCheck, Lock } from 'lucide-react-native';
import React from 'react';

import { useReviewsVisibility } from '../hooks/use-reviews-visibility';

export interface ReviewsGateProps {
  children: React.ReactNode;
  /** Where a hidden review route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const retryInbox = async (): Promise<void> => {
  await useReviewsStore.getState().fetchInbox({ bypassCache: true });
};

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps the review routes: renders only while supervisor review is offered (module, Workforce.Pro + Workforce.Reviews, the inbox
 * not answering 404), waits while that is unknown, and sends a link home when it is not. The first inbox read failing (offline
 * before it ever answered) offers another try instead of waiting forever.
 */
export const ReviewsGate: React.FC<ReviewsGateProps> = ({ children, homeHref }) => {
  const { t } = useTranslation();
  const visibility = useReviewsVisibility();
  const inboxError = useReviewsStore((state) => state.errors.inbox ?? null);
  const loadingInbox = useReviewsStore((state) => state.loading.inbox === true);

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  if (visibility === 'loading') {
    return inboxError && !loadingInbox ? <ZeroState isError icon={BadgeCheck} heading={t('reviews.load_failed')} onRetry={retryInbox} testID="reviews-gate-failed" /> : <Loading testID="reviews-gate-loading" />;
  }

  return <>{children}</>;
};

/** Read only after a lapse (a decision refused with 402): the reviews still read, the decisions wait for renewal. */
export const ReviewsReadOnlyBanner: React.FC = () => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const readOnly = useReviewsStore((state) => state.readOnly);

  if (!readOnly) return null;

  return (
    <HStack space="sm" className="items-center bg-warning-50 px-4 py-3" accessibilityRole="alert" testID="reviews-read-only">
      <View>
        <Lock size={16} color={colors.warning} />
      </View>
      <Text size="sm" className="flex-1 text-typography-800">
        {t('reviews.read_only')}
      </Text>
    </HStack>
  );
};
