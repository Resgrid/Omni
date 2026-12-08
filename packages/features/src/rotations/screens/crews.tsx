import { useAuthStore } from '@resgrid/auth';
import { useRotationsStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { Loading, RefreshControl, RefreshFailedNotice, ScrollView, usePullToRefresh, View, VStack, ZeroState } from '@resgrid/ui';
import { UsersRound } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo } from 'react';
import { StyleSheet } from 'react-native';

import { CrewCard } from '../components/crew-card';
import { ReliefDaysSection } from '../components/relief-days-section';
import { RotationsGate } from '../components/rotations-gate';
import { addRotationDays, myReliefDays, RELIEF_DAYS_AHEAD, reliefShiftIds, reliefTimeOffTypeNames, rotationToday } from '../lib/rotation-format';

function CrewsContent() {
  const { t } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const userId = useAuthStore((state) => state.userId);
  const crews = useRotationsStore((state) => state.crews);
  const isLoading = useRotationsStore((state) => state.loading.crews === true);
  const loadError = useRotationsStore((state) => state.errors.crews ?? null);
  const reliefDays = useRotationsStore((state) => state.reliefDays);
  const reliefFailed = useRotationsStore((state) => (state.errors.reliefDays ?? null) !== null && state.loading.reliefDays !== true);
  const shiftRotations = useRotationsStore((state) => state.shiftRotationsById);
  const timeOffTypes = useMemo(() => reliefTimeOffTypeNames(shiftRotations), [shiftRotations]);
  const today = rotationToday(timeZone);
  const range = useMemo(() => ({ from: today, to: addRotationDays(today, RELIEF_DAYS_AHEAD - 1) }), [today]);
  const mine = useMemo(() => myReliefDays(reliefDays, userId, today), [reliefDays, userId, today]);
  // Relief days that could not be read at all (a failed refresh keeps the ones on screen).
  const reliefUnread = reliefFailed && reliefDays === null;

  const loadRelief = useCallback(async () => {
    const store = useRotationsStore.getState();
    const days = await store.fetchReliefDays(range, { bypassCache: true });

    // Each shift the member has a relief day on, once, for its relief rules' time-off type (a failed read only leaves the type out).
    await Promise.all(reliefShiftIds(myReliefDays(days, userId, range.from)).map((shiftId) => store.fetchShiftRotation(shiftId, { bypassCache: true })));
  }, [range, userId]);

  const load = useCallback(async () => {
    await Promise.all([useRotationsStore.getState().fetchCrews({ bypassCache: true }), loadRelief()]);
  }, [loadRelief]);

  const pull = usePullToRefresh(load);

  useEffect(() => {
    void load();
  }, [load]);

  const body = (): React.ReactNode => {
    if (!crews) {
      return isLoading || loadError === null ? <Loading testID="rotations-crews-loading" /> : <ZeroState isError icon={UsersRound} heading={t('rotations.load_failed')} onRetry={load} testID="rotations-crews-failed" />;
    }

    return (
      <>
        {loadError !== null && !isLoading ? <RefreshFailedNotice message={t('rotations.load_failed')} onRetry={load} testID="rotations-crews-refresh-failed" /> : null}
        {crews.length === 0 ? (
          <ZeroState icon={UsersRound} heading={t('rotations.crews_empty')} description={t('rotations.crews_empty_description')} onRetry={load} testID="rotations-crews-empty" />
        ) : (
          crews.map((crew) => <CrewCard key={`${crew.ShiftId}-${crew.Crew}`} crew={crew} />)
        )}
        <ReliefDaysSection days={mine} crews={crews} failed={reliefUnread} onRetry={loadRelief} timeOffTypes={timeOffTypes} />
      </>
    );
  };

  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />} testID="rotations-crews">
      <VStack space="md">{body()}</VStack>
    </ScrollView>
  );
}

/**
 * Crews (Shifts SM3 rotations, Responder; `/shifts/crews`): each crew bound to a shift with its pattern, whether it is on duty now, works
 * today or is off, its next work day and member count, and the member's own relief days (with the time-off type each is booked as). Read
 * only and online; hidden while the department's Shifts.Rotations flag is off or GetRotationAccess answers 404. Patterns, bindings and
 * relief rules are managed on the web.
 */
export default function CrewsScreen() {
  return (
    <View style={styles.fill} className="bg-background-50" testID="rotations-crews-screen">
      <RotationsGate>
        <CrewsContent />
      </RotationsGate>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
});
