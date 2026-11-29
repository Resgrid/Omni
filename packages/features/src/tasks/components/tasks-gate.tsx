import { getActiveVariant } from '@resgrid/config';
import { useTasksStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { HStack, Loading, Text, useThemeColors, View, ZeroState } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import { Clock, ListTodo, Lock } from 'lucide-react-native';
import React from 'react';

import { useTasksVisibility } from '../hooks/use-tasks-visibility';

export interface TasksGateProps {
  children: React.ReactNode;
  /** Where a hidden Tasks route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const retryAccess = async (): Promise<void> => {
  await useTasksStore.getState().fetchAccess({ bypassCache: true });
};

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps every Tasks route: renders only while Tasks is offered (module, Workforce.Pro + Workforce.Tasks, rights `TasksOffered`,
 * Tasks/GetAccess), waits while that is unknown, and sends a push or deep link home when it is not. The first access read
 * failing (offline before it ever answered) offers another try instead of waiting forever.
 */
export const TasksGate: React.FC<TasksGateProps> = ({ children, homeHref }) => {
  const { t } = useTranslation();
  const visibility = useTasksVisibility();
  const accessError = useTasksStore((state) => state.errors.access ?? null);
  const loadingAccess = useTasksStore((state) => state.loading.access === true);

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  if (visibility === 'loading') {
    return accessError && !loadingAccess ? <ZeroState isError icon={ListTodo} heading={t('tasks.load_failed')} onRetry={retryAccess} testID="tasks-gate-failed" /> : <Loading testID="tasks-gate-loading" />;
  }

  return <>{children}</>;
};

/**
 * The module's state above a Tasks screen: read only after a lapse (Tasks/GetAccess `ReadOnly`, or a write refused with 402),
 * and for department admins the payment grace notice while the add-on is still writable.
 */
export const TasksAccessBanner: React.FC = () => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const access = useTasksStore((state) => state.access);

  if (access?.ReadOnly) {
    return (
      <HStack space="sm" className="items-center bg-warning-50 px-4 py-3" accessibilityRole="alert" testID="tasks-read-only">
        <View>
          <Lock size={16} color={colors.warning} />
        </View>
        <Text size="sm" className="flex-1 text-typography-800">
          {t('tasks.read_only')}
        </Text>
      </HStack>
    );
  }

  if (access?.InDunningGrace && access.IsDepartmentAdmin) {
    return (
      <HStack space="sm" className="items-center bg-background-100 px-4 py-3" testID="tasks-grace">
        <View>
          <Clock size={16} color={colors.textMuted} />
        </View>
        <Text size="sm" className="flex-1 text-typography-700">
          {t('tasks.grace_notice')}
        </Text>
      </HStack>
    );
  }

  return null;
};
