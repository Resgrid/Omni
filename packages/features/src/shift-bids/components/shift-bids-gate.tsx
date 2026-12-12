import { getActiveVariant } from '@resgrid/config';
import { useShiftBidsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { HStack, Loading, Text, useThemeColors, View, ZeroState } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import { Clock, Gavel, Lock } from 'lucide-react-native';
import React from 'react';

import { useShiftBidsVisibility } from '../hooks/use-shift-bids-visibility';

export interface ShiftBidsGateProps {
  children: React.ReactNode;
  /** Where a hidden bids route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const retryAccess = async (): Promise<void> => {
  await useShiftBidsStore.getState().fetchAccess({ bypassCache: true });
};

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps the bids routes: renders only while bids are offered (module, Workforce.Pro + Workforce.Bids, ShiftBids/GetAccess), waits while
 * that is unknown, and sends the member home when it is not (a `BT:` push for a department that turned bids off lands home too). The first
 * access read failing (offline before it ever answered) offers another try instead of waiting forever.
 */
export const ShiftBidsGate: React.FC<ShiftBidsGateProps> = ({ children, homeHref }) => {
  const { t } = useTranslation();
  const visibility = useShiftBidsVisibility();
  const accessError = useShiftBidsStore((state) => state.errors.access ?? null);
  const loadingAccess = useShiftBidsStore((state) => state.loading.access === true);

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  if (visibility === 'loading') {
    return accessError && !loadingAccess ? <ZeroState isError icon={Gavel} heading={t('shift_bids.load_failed')} onRetry={retryAccess} testID="shift-bids-gate-failed" /> : <Loading testID="shift-bids-gate-loading" />;
  }

  return <>{children}</>;
};

/** Read only after a lapse (GetAccess `ReadOnly`, or a pick refused with 402), and the grace notice for department admins. */
export const ShiftBidsAccessBanner: React.FC = () => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const access = useShiftBidsStore((state) => state.access);

  if (access?.ReadOnly) {
    return (
      <HStack space="sm" className="items-center bg-warning-50 px-4 py-3" accessibilityRole="alert" testID="shift-bids-read-only">
        <View>
          <Lock size={16} color={colors.warning} />
        </View>
        <Text size="sm" className="flex-1 text-typography-800">
          {t('shift_bids.read_only')}
        </Text>
      </HStack>
    );
  }

  if (access?.InDunningGrace && access.IsDepartmentAdmin) {
    return (
      <HStack space="sm" className="items-center bg-background-100 px-4 py-3" testID="shift-bids-grace">
        <View>
          <Clock size={16} color={colors.textMuted} />
        </View>
        <Text size="sm" className="flex-1 text-typography-700">
          {t('shift_bids.grace_notice')}
        </Text>
      </HStack>
    );
  }

  return null;
};
