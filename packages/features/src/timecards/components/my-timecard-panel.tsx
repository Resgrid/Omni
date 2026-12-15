import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { timePayErrorCode, useTimecardsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonText, HStack, Loading, RefreshFailedNotice, useThemeColors, View, VStack, ZeroState } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight, Timer } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';

import { adjacentPeriodDates } from '../lib/timecard-format';
import { timecardRoutes } from '../routes';
import { TimecardScroll } from './timecard-scroll';
import { TimecardView } from './timecard-view';

/** Why there is no card for the period, as a translation key: no seat, pay not set up, or a read that failed. */
const missingKey = (code: string): string => {
  switch (code) {
    case 'SeatRequired':
      return 'timecards.no_seat';
    case 'PayNotConfigured':
      return 'timecards.not_configured';
    case 'TimecardNotFound':
      return 'timecards.no_card';
    default:
      return 'timecards.load_failed';
  }
};

export interface MyTimecardPanelProps {
  timeZone: string | null;
}

/** My timecard: the current pay period's card (built on first open), with Previous and Next period and back to the current one. */
export const MyTimecardPanel: React.FC<MyTimecardPanelProps> = ({ timeZone }) => {
  const { t } = useTranslation();
  const router = useRouter();
  const colors = useThemeColors();
  // The period shown, by any date in it (department local yyyy-MM-dd); null is the current period.
  const [date, setDate] = useState<string | null>(null);
  const myDate = useTimecardsStore((state) => state.myDate);
  const detail = useTimecardsStore((state) => (state.myCardId && state.myDate === date ? (state.cardsById[state.myCardId] ?? null) : null));
  const isLoading = useTimecardsStore((state) => state.loading.mine === true);
  const loadError = useTimecardsStore((state) => state.errors.mine ?? null);

  const load = useCallback(async () => {
    await useTimecardsStore.getState().fetchMyTimecard(date, { bypassCache: true });
  }, [date]);

  useEffect(() => {
    void load();
  }, [load]);

  const adjacent = detail ? adjacentPeriodDates(detail.Timecard) : null;
  const answered = myDate === date && !isLoading;

  const nav = (
    <HStack space="sm" className="mb-3 items-center" testID="timecard-period-nav">
      <Button
        size="sm"
        variant="outline"
        action="secondary"
        className="min-h-[44px]"
        onPress={() => (adjacent?.previous ? setDate(adjacent.previous) : undefined)}
        isDisabled={!adjacent?.previous}
        accessibilityLabel={t('timecards.previous_period')}
        testID="timecard-previous"
      >
        <View>
          <ChevronLeft size={16} color={colors.text} />
        </View>
        <ButtonText>{t('timecards.previous')}</ButtonText>
      </Button>
      <View className="flex-1 items-center">
        {date !== null ? (
          <Button size="sm" variant="link" className="min-h-[44px]" onPress={() => setDate(null)} testID="timecard-current">
            <ButtonText>{t('timecards.current_period')}</ButtonText>
          </Button>
        ) : null}
      </View>
      <Button
        size="sm"
        variant="outline"
        action="secondary"
        className="min-h-[44px]"
        onPress={() => (adjacent?.next ? setDate(adjacent.next) : undefined)}
        isDisabled={!adjacent?.next}
        accessibilityLabel={t('timecards.next_period')}
        testID="timecard-next"
      >
        <ButtonText>{t('timecards.next')}</ButtonText>
        <View>
          <ChevronRight size={16} color={colors.text} />
        </View>
      </Button>
    </HStack>
  );

  if (!detail) {
    const code = timePayErrorCode(loadError);
    // No seat, pay not set up or no card for the period are answers, not failures: only a failed read says to try again.
    const failed = loadError !== null && code !== 'SeatRequired' && code !== 'PayNotConfigured' && code !== 'TimecardNotFound';

    return (
      <TimecardScroll onRefresh={load} testID="timecard-mine">
        {date !== null ? nav : null}
        {!answered ? <Loading testID="timecard-mine-loading" /> : <ZeroState isError={failed} icon={Timer} heading={t(missingKey(loadError ? code : 'TimecardNotFound'))} onRetry={load} testID="timecard-mine-missing" />}
      </TimecardScroll>
    );
  }

  return (
    <TimecardScroll onRefresh={load} testID="timecard-mine">
      {nav}
      {loadError !== null && !isLoading ? <RefreshFailedNotice message={t('timecards.load_failed')} onRetry={load} testID="timecard-mine-refresh-failed" /> : null}
      <VStack>
        <TimecardView detail={detail} timeZone={timeZone} onReload={load} onOpenBank={(balance) => pushRoutePath(router, timecardRoutes.bank(balance.BankId))} />
      </VStack>
    </TimecardScroll>
  );
};
