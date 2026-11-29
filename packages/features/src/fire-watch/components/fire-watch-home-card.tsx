import { useAppLifecycle } from '@resgrid/core/lifecycle/app-lifecycle';
import { useNow } from '@resgrid/core/lifecycle/use-now';
import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useFireProtectionStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonText, useThemeColors } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import { Flame } from 'lucide-react-native';
import React from 'react';
import { View } from 'react-native';

import { useFireWatchVisibility } from '../hooks/use-fire-watch-visibility';
import { holdsWatch } from '../lib/round-reminders';
import { roundClock } from '../lib/watch-format';
import { fireWatchRoutes } from '../routes';

/** How often the card re-checks for a round that fell due. */
const OVERDUE_CHECK_MS = 30_000;

export interface FireWatchHomeCardProps {
  testID?: string;
}

/**
 * The member home's "Fire watches" entry: shown while the member holds or is offered a watch, with what needs them (an
 * acceptance, an overdue round). Hidden where the module is not available.
 */
export const FireWatchHomeCard: React.FC<FireWatchHomeCardProps> = ({ testID = 'home-fire-watches' }) => {
  const { t } = useTranslation();
  const router = useRouter();
  const colors = useThemeColors();
  const visibility = useFireWatchVisibility();
  const myWatches = useFireProtectionStore((state) => state.myWatches);
  const { isActive } = useAppLifecycle();
  // A round falls due while the home screen is open: the count follows the clock, not only the last sync.
  const now = useNow(OVERDUE_CHECK_MS, isActive);

  if (visibility !== 'visible' || myWatches.length === 0) return null;
  const pending = myWatches.filter((summary) => summary.PendingForMe).length;
  const overdue = myWatches.filter((summary) => holdsWatch(summary) && (summary.Overdue || roundClock(summary.Watch, now).kind === 'overdue')).length;
  const detail = pending > 0 ? t('fire_watch.home_pending', { count: pending }) : overdue > 0 ? t('fire_watch.home_overdue', { count: overdue }) : null;
  const label = `${t('fire_watch.title')} (${myWatches.length})${detail ? ` · ${detail}` : ''}`;

  return (
    <Button variant="outline" action={pending > 0 || overdue > 0 ? 'negative' : 'primary'} onPress={() => pushRoutePath(router, fireWatchRoutes.list())} accessibilityLabel={label} testID={testID}>
      <View>
        <Flame size={16} color={pending > 0 || overdue > 0 ? colors.error : colors.primary} />
      </View>
      <ButtonText>{label}</ButtonText>
    </Button>
  );
};
