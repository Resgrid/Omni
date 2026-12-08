import { useNetInfo } from '@react-native-community/netinfo';
import { useNow } from '@resgrid/core/lifecycle/use-now';
import { replaceRoutePath } from '@resgrid/core/navigation/route-paths';
import { rosterKey, selectUnitById, useShiftRosterStore, useUnitsStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useStatusContext } from '@resgrid/features/status';
import { useTranslation } from '@resgrid/i18n';
import { isNetInfoOnline } from '@resgrid/offline';
import { type RealtimeEventName, useRealtimeRefetch } from '@resgrid/realtime';
import { Loading, RefreshControl, ScreenHeader, Text, View, ZeroState } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import { CloudOff, Truck, UsersRound } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { ShiftsWorkspaceGate } from '../components/shifts-workspace-gate';
import { UnitCrewRow } from '../components/unit-crew-row';
import { useDepartmentToday } from '../hooks/use-department-today';
import { formatRosterTime } from '../lib/roster-format';
import { splitUnitCrew, unitCrewSegments } from '../lib/unit-crew';

/** A roster change (a member assigned, moved, removed) or a hub rejoin (catch up on what was missed) reads the crew again. */
const CREW_REFRESH_EVENTS: readonly RealtimeEventName[] = ['shiftRosterUpdated', 'eventingHubJoined'];

/** "On now" moves as windows start and end. */
const NOW_TICK_MS = 60_000;

/**
 * The crew on this unit today (Unit app, Shifts SM2 §5.4): who is on the unit now and who comes on later today, from the resolved roster
 * (static crews and positions with this unit) for the department's today (SF-17). Times are in the department's zone and a night shift
 * marks its next-day end (SF-20). A failed read is an error, never an empty crew (SF-13); offline, the last crew read shows with its time.
 */
function UnitCrewContent() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { activeUnitId } = useStatusContext();
  const zoneId = useDepartmentTimeZone();
  const today = useDepartmentToday();
  const rosterWindow = useMemo(() => ({ start: today, end: today }), [today]);
  const key = rosterKey(rosterWindow);
  const roster = useShiftRosterStore((state) => state.rosters[key]);
  const failed = useShiftRosterStore((state) => !!state.failed[key]);
  const readAt = useShiftRosterStore((state) => state.readAt[key]);
  const loading = useShiftRosterStore((state) => state.loading.roster === true);
  const unavailable = useShiftRosterStore((state) => state.availability === 'unavailable');
  const unitName = useUnitsStore((state) => (activeUnitId ? selectUnitById(state, activeUnitId)?.Name : undefined)) ?? null;
  const online = isNetInfoOnline(useNetInfo());
  const now = useNow(NOW_TICK_MS, !!activeUnitId);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback((bypassCache: boolean) => useShiftRosterStore.getState().fetchRoster(rosterWindow, bypassCache ? { bypassCache: true } : undefined), [rosterWindow]);

  useEffect(() => {
    if (activeUnitId) void load(false);
  }, [activeUnitId, load]);

  useRealtimeRefetch(CREW_REFRESH_EVENTS, () => load(true), !!activeUnitId);

  const refresh = useCallback(async () => {
    setRefreshing(true);

    try {
      await load(true);
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const back = useCallback(() => {
    if (router.canGoBack()) router.back();
    else replaceRoutePath(router, '/');
  }, [router]);

  const crew = useMemo(() => splitUnitCrew(unitCrewSegments(roster?.Segments ?? [], activeUnitId), now), [activeUnitId, now, roster]);

  const header = <ScreenHeader title={t('shift_roster.unit_crew_title')} onBack={back} />;

  if (!activeUnitId) {
    return (
      <View className="flex-1 bg-background-50" testID="unit-crew-screen">
        {header}
        <ZeroState icon={Truck} heading={t('shift_roster.unit_crew.no_unit')} description={t('shift_roster.unit_crew.no_unit_description')} testID="unit-crew-no-unit" />
      </View>
    );
  }

  if (!roster) {
    return (
      <View className="flex-1 bg-background-50" testID="unit-crew-screen">
        {header}
        {unavailable ? (
          <ZeroState icon={UsersRound} heading={t('shift_roster.unit_crew.unavailable')} onRetry={refresh} testID="unit-crew-unavailable" />
        ) : failed && !loading ? (
          <ZeroState isError heading={t('shift_roster.load_failed')} description={t('shift_roster.load_failed_description')} onRetry={refresh} testID="unit-crew-error" />
        ) : (
          <Loading testID="unit-crew-loading" />
        )}
      </View>
    );
  }

  const stale = failed || !online;
  const empty = crew.onNow.length === 0 && crew.later.length === 0;

  return (
    <View className="flex-1 bg-background-50" testID="unit-crew-screen">
      {header}
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />} testID="unit-crew-scroll">
        <View className="w-full max-w-[720px] self-center">
          {unitName ? (
            <Text className="mb-1 text-lg font-bold text-typography-900" testID="unit-crew-unit-name">
              {unitName}
            </Text>
          ) : null}
          {stale && readAt ? (
            <View className="mb-3 flex-row items-center rounded-lg border border-warning-300 bg-background-warning p-2" accessibilityRole="alert" testID="unit-crew-stale">
              <CloudOff size={16} color="#b45309" />
              <Text size="sm" className="ml-2 flex-1 text-warning-800">
                {t('shift_roster.stale', { time: formatRosterTime(new Date(readAt).toISOString(), zoneId, i18n.language) })}
              </Text>
            </View>
          ) : null}
          {roster.StaticCrewsOnDuty ? null : (
            <Text size="sm" className="mb-3 text-typography-600" testID="unit-crew-static-not-on-duty">
              {t('shift_roster.unit_crew.static_not_on_duty')}
            </Text>
          )}
          {empty ? (
            <ZeroState icon={UsersRound} heading={t('shift_roster.unit_crew.empty')} description={t('shift_roster.unit_crew.empty_description')} viewClassName="w-full p-6" onRetry={refresh} testID="unit-crew-empty" />
          ) : (
            <>
              <Text className="mb-2 mt-1 font-semibold text-typography-900" accessibilityRole="header" testID="unit-crew-on-now-heading">
                {t('shift_roster.unit_crew.on_now', { count: crew.onNow.length })}
              </Text>
              {crew.onNow.length === 0 ? (
                <Text size="sm" className="mb-3 text-typography-500" testID="unit-crew-on-now-none">
                  {t('shift_roster.unit_crew.none_now')}
                </Text>
              ) : (
                crew.onNow.map((segment) => <UnitCrewRow key={`${segment.UserId}-${segment.StartsOnUtc}`} segment={segment} zoneId={zoneId} />)
              )}
              {crew.later.length > 0 ? (
                <>
                  <Text className="mb-2 mt-3 font-semibold text-typography-900" accessibilityRole="header" testID="unit-crew-later-heading">
                    {t('shift_roster.unit_crew.later_today', { count: crew.later.length })}
                  </Text>
                  {crew.later.map((segment) => (
                    <UnitCrewRow key={`${segment.UserId}-${segment.StartsOnUtc}`} segment={segment} zoneId={zoneId} />
                  ))}
                </>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

/** `/crew` in the Unit app, behind `Shifts.Workspace` (off or unknown sends the member home). */
export default function UnitCrewScreen() {
  return (
    <ShiftsWorkspaceGate>
      <UnitCrewContent />
    </ShiftsWorkspaceGate>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
});
