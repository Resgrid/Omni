import { getActiveVariant } from '@resgrid/config';
import { useShiftLogsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { HStack, Loading, Text, useThemeColors, View, ZeroState } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import { Clock, Lock, NotebookPen } from 'lucide-react-native';
import React from 'react';

import { useShiftLogsVisibility } from '../hooks/use-shift-logs-visibility';

export interface ShiftLogsGateProps {
  children: React.ReactNode;
  /** Where a hidden shift log route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const retryAccess = async (): Promise<void> => {
  await useShiftLogsStore.getState().fetchAccess({ bypassCache: true });
};

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps the shift log routes: renders only while shift logs are offered (module, Workforce.Pro + Workforce.ShiftLog, ShiftLogs/
 * GetAccess), waits while that is unknown, and sends a link home when it is not. The first access read failing (offline before it
 * ever answered) offers another try instead of waiting forever.
 */
export const ShiftLogsGate: React.FC<ShiftLogsGateProps> = ({ children, homeHref }) => {
  const { t } = useTranslation();
  const visibility = useShiftLogsVisibility();
  const accessError = useShiftLogsStore((state) => state.errors.access ?? null);
  const loadingAccess = useShiftLogsStore((state) => state.loading.access === true);

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  if (visibility === 'loading') {
    return accessError && !loadingAccess ? (
      <ZeroState isError icon={NotebookPen} heading={t('shift_logs.load_failed')} onRetry={retryAccess} testID="shift-logs-gate-failed" />
    ) : (
      <Loading testID="shift-logs-gate-loading" />
    );
  }

  return <>{children}</>;
};

/** Read only after a lapse (GetAccess `ReadOnly`, or a write refused with 402), and the grace notice for department admins. */
export const ShiftLogsAccessBanner: React.FC = () => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const access = useShiftLogsStore((state) => state.access);

  if (access?.ReadOnly) {
    return (
      <HStack space="sm" className="items-center bg-warning-50 px-4 py-3" accessibilityRole="alert" testID="shift-logs-read-only">
        <View>
          <Lock size={16} color={colors.warning} />
        </View>
        <Text size="sm" className="flex-1 text-typography-800">
          {t('shift_logs.read_only')}
        </Text>
      </HStack>
    );
  }

  if (access?.InDunningGrace && access.IsDepartmentAdmin) {
    return (
      <HStack space="sm" className="items-center bg-background-100 px-4 py-3" testID="shift-logs-grace">
        <View>
          <Clock size={16} color={colors.textMuted} />
        </View>
        <Text size="sm" className="flex-1 text-typography-700">
          {t('shift_logs.grace_notice')}
        </Text>
      </HStack>
    );
  }

  return null;
};
