import { getActiveVariant } from '@resgrid/config';
import { useTimecardsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { HStack, Loading, Text, useThemeColors, View, ZeroState } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import { Clock, Lock, Timer } from 'lucide-react-native';
import React from 'react';

import { useTimecardsVisibility } from '../hooks/use-timecards-visibility';

export interface TimecardsGateProps {
  children: React.ReactNode;
  /** Where a hidden time and pay route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const retryAccess = async (): Promise<void> => {
  await useTimecardsStore.getState().fetchAccess({ bypassCache: true });
};

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps the time and pay routes: renders only while time and pay is offered (module, Workforce.Pro + Workforce.Timecards, TimePay/
 * GetAccess), waits while that is unknown, and sends the member home when it is not. The first access read failing (offline before it
 * ever answered) offers another try instead of waiting forever.
 */
export const TimecardsGate: React.FC<TimecardsGateProps> = ({ children, homeHref }) => {
  const { t } = useTranslation();
  const visibility = useTimecardsVisibility();
  const accessError = useTimecardsStore((state) => state.errors.access ?? null);
  const loadingAccess = useTimecardsStore((state) => state.loading.access === true);

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  if (visibility === 'loading') {
    return accessError && !loadingAccess ? <ZeroState isError icon={Timer} heading={t('timecards.load_failed')} onRetry={retryAccess} testID="timecards-gate-failed" /> : <Loading testID="timecards-gate-loading" />;
  }

  return <>{children}</>;
};

/** Read only after a lapse (GetAccess `ReadOnly`, or a write refused with 402), and the grace notice for department admins. */
export const TimecardsAccessBanner: React.FC = () => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const access = useTimecardsStore((state) => state.access);

  if (access?.ReadOnly) {
    return (
      <HStack space="sm" className="items-center bg-warning-50 px-4 py-3" accessibilityRole="alert" testID="timecards-read-only">
        <View>
          <Lock size={16} color={colors.warning} />
        </View>
        <Text size="sm" className="flex-1 text-typography-800">
          {t('timecards.read_only')}
        </Text>
      </HStack>
    );
  }

  if (access?.InDunningGrace && access.IsDepartmentAdmin) {
    return (
      <HStack space="sm" className="items-center bg-background-100 px-4 py-3" testID="timecards-grace">
        <View>
          <Clock size={16} color={colors.textMuted} />
        </View>
        <Text size="sm" className="flex-1 text-typography-700">
          {t('timecards.grace_notice')}
        </Text>
      </HStack>
    );
  }

  return null;
};
