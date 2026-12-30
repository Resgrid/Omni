import { useAppLifecycle } from '@resgrid/core/lifecycle/app-lifecycle';
import { useNow } from '@resgrid/core/lifecycle/use-now';
import { spanPastOneDay } from '@resgrid/core/utils/duration';
import { useTranslation } from '@resgrid/i18n';
import type { FireWatchSummary } from '@resgrid/models';
import { Badge, BadgeText, HStack, Pressable, Text, useFormFactor, VStack } from '@resgrid/ui';
import React from 'react';

import { formatCountdown, roundClock, watchKindKey } from '../lib/watch-format';

export interface FireWatchRowProps {
  summary: FireWatchSummary;
  onOpen: (watchId: string) => void;
  testID?: string;
}

/** One watch in a list: title, area and kind, the next round (or how long it is overdue), watchers and what needs the member. */
export const FireWatchRow: React.FC<FireWatchRowProps> = ({ summary, onOpen, testID }) => {
  const { t } = useTranslation();
  const { isActive } = useAppLifecycle();
  const now = useNow(1000, isActive);
  const { isElectron, isDesktop } = useFormFactor();
  const { Watch: watch } = summary;
  const clock = roundClock(watch, now);
  const id = testID ?? `fire-watch-row-${watch.Id}`;

  return (
    <Pressable
      onPress={() => onOpen(watch.Id)}
      accessibilityRole="button"
      accessibilityLabel={watch.Title || t('fire_watch.untitled')}
      className="mb-2 rounded-xl border border-outline-200 bg-background-0 p-3"
      style={{ minHeight: isElectron || isDesktop ? 64 : 56 }}
      testID={id}
    >
      <VStack space="xs">
        <HStack space="sm" className="items-center">
          <Text className="flex-1 font-semibold text-typography-900" numberOfLines={1}>
            {watch.Title || t('fire_watch.untitled')}
          </Text>
          {summary.PendingForMe ? (
            <Badge action="warning" testID={`${id}-pending`}>
              <BadgeText>{t('fire_watch.needs_acceptance')}</BadgeText>
            </Badge>
          ) : summary.Overdue || clock.kind === 'overdue' ? (
            <Badge action="error" testID={`${id}-overdue`}>
              <BadgeText>{t('fire_watch.overdue')}</BadgeText>
            </Badge>
          ) : null}
        </HStack>
        <Text className="text-sm text-typography-600" numberOfLines={1}>
          {[watch.Area, t(watchKindKey(watch.Kind))].filter(Boolean).join(' · ')}
        </Text>
        <Text className={clock.kind === 'overdue' ? 'text-sm font-semibold text-error-600' : 'text-sm text-typography-700'} testID={`${id}-clock`}>
          {clock.kind === 'due_in'
            ? t('fire_watch.next_round_in', { time: formatCountdown(clock.ms) })
            : clock.kind === 'overdue'
              ? t('fire_watch.round_overdue_by', { time: spanPastOneDay(clock.ms, t) ?? formatCountdown(clock.ms) })
              : t('fire_watch.no_round_due')}
        </Text>
        <Text className="text-xs text-typography-500" numberOfLines={1}>
          {summary.Watchers.length > 0 ? t('fire_watch.watchers', { names: summary.Watchers.join(', ') }) : t('fire_watch.no_watcher')}
        </Text>
      </VStack>
    </Pressable>
  );
};
