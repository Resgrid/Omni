import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { type AvailabilityDayRange, useAvailabilityStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { addRotationDays, rotationToday } from '@resgrid/features/rotations';
import { useTranslation } from '@resgrid/i18n';
import { AVAILABILITY_MAX_TEAM_DAYS } from '@resgrid/models';
import { DateTimeField, Fab, HStack, SharedTabs, type TabItem, Text, useFabListPadding, useRouteTab, useThemeColors, View, VStack } from '@resgrid/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { Plus } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { AvailabilityGate } from '../components/availability-gate';
import { AvailabilityList, AvailabilitySectionHeader } from '../components/availability-list';
import { AvailabilityWindowCard } from '../components/availability-window-card';
import { StandbyCard } from '../components/standby-card';
import { TeamAvailabilityDay } from '../components/team-availability-day';
import { sectionWindows } from '../lib/availability-format';
import { availabilityRoutes, type AvailabilityTab } from '../routes';

const SUPERVISOR_TABS: readonly AvailabilityTab[] = ['mine', 'team'];
const MEMBER_TABS: readonly AvailabilityTab[] = ['mine'];

const TAB_TITLES: Record<AvailabilityTab, string> = { mine: 'availability.tab_mine', team: 'availability.tab_team' };

/** The default team view: today and the 13 days after (Core's own default). */
const TEAM_DAYS = 14;

/** Days from..to counted (both ends), or 0 when to is before from. */
const daySpan = (from: string, to: string): number => {
  let days = 0;

  for (let date = from; date <= to && days <= AVAILABILITY_MAX_TEAM_DAYS; date = addRotationDays(date, 1)) days++;

  return days;
};

function AvailabilityContent() {
  const { t } = useTranslation();
  const router = useRouter();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const fabListPadding = useFabListPadding();
  const access = useAvailabilityStore((state) => state.access);
  const windows = useAvailabilityStore((state) => state.windows);
  const teamDays = useAvailabilityStore((state) => state.teamDays);
  const loading = useAvailabilityStore((state) => state.loading);
  const errors = useAvailabilityStore((state) => state.errors);
  const tabs = access?.CanSupervise === true ? SUPERVISOR_TABS : MEMBER_TABS;
  const tabKeys = useMemo(() => tabs.map((key) => ({ key })), [tabs]);
  const routeTab = useRouteTab(tabKeys);
  const tab = tabs[routeTab.activeIndex] ?? 'mine';
  const today = rotationToday(timeZone);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(() => addRotationDays(today, TEAM_DAYS - 1));
  const span = daySpan(from, to);
  const rangeProblem = span === 0 ? 'availability.team.end_before_start' : span > AVAILABILITY_MAX_TEAM_DAYS ? 'availability.team.range_too_long' : null;
  const range: AvailabilityDayRange | null = useMemo(() => (rangeProblem ? null : { from, to }), [from, to, rangeProblem]);
  const now = new Date();
  const sections = sectionWindows(windows ?? [], now);

  const loadMine = useCallback(async () => {
    await useAvailabilityStore.getState().fetchMine({ bypassCache: true });
  }, []);

  const loadTeam = useCallback(async () => {
    if (range) await useAvailabilityStore.getState().fetchTeam(range, { bypassCache: true });
  }, [range]);

  // Every visit reads my windows again (an edit screen or the web may have changed them).
  useFocusEffect(
    useCallback(() => {
      void loadMine();
    }, [loadMine])
  );

  useEffect(() => {
    if (tab === 'team') void loadTeam();
  }, [tab, loadTeam]);

  const open = useCallback((windowId: number) => pushRoutePath(router, availabilityRoutes.edit(windowId)), [router]);
  const mineEmpty = sections.weekly.length === 0 && sections.once.length === 0;

  const minePanel = (
    <AvailabilityList
      isEmpty={mineEmpty}
      isLoading={loading.mine === true || (windows === null && (errors.mine ?? null) === null)}
      loadFailed={(errors.mine ?? null) !== null}
      emptyText={t('availability.none_mine')}
      emptyDescription={t('availability.none_mine_description')}
      onRefresh={loadMine}
      header={windows === null ? null : <StandbyCard windows={windows} timeZone={timeZone} now={now} />}
      bottomPadding={fabListPadding}
      testID="availability-mine"
    >
      {sections.weekly.length > 0 ? <AvailabilitySectionHeader title={t('availability.section.weekly')} testID="availability-weekly" /> : null}
      {sections.weekly.map((entry) => (
        <AvailabilityWindowCard key={entry.MemberAvailabilityId} entry={entry} timeZone={timeZone} onOpen={open} />
      ))}
      {sections.once.length > 0 ? <AvailabilitySectionHeader title={t('availability.section.once')} testID="availability-once" /> : null}
      {sections.once.map((entry) => (
        <AvailabilityWindowCard key={entry.MemberAvailabilityId} entry={entry} timeZone={timeZone} onOpen={open} />
      ))}
    </AvailabilityList>
  );

  const teamPanel = (
    <AvailabilityList
      isEmpty={(teamDays ?? []).length === 0}
      isLoading={loading.team === true}
      loadFailed={(errors.team ?? null) !== null}
      emptyText={t('availability.team.none')}
      onRefresh={loadTeam}
      header={
        <VStack space="xs" className="mb-2" testID="availability-team-range">
          <HStack space="sm">
            <View style={styles.rangeField}>
              <DateTimeField mode="date" label={t('availability.team.from')} value={from} onChange={setFrom} clearable={false} timeZone={timeZone} testID="availability-team-from" />
            </View>
            <View style={styles.rangeField}>
              <DateTimeField mode="date" label={t('availability.team.to')} value={to} onChange={setTo} clearable={false} timeZone={timeZone} testID="availability-team-to" />
            </View>
          </HStack>
          {rangeProblem ? (
            <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="availability-team-range-problem">
              {t(rangeProblem, { days: AVAILABILITY_MAX_TEAM_DAYS })}
            </Text>
          ) : null}
        </VStack>
      }
      testID="availability-team"
    >
      {(teamDays ?? []).map((day) => (
        <TeamAvailabilityDay key={day.Date} day={day} timeZone={timeZone} />
      ))}
    </AvailabilityList>
  );

  const items: TabItem[] = tabs.map((key) => ({ key, title: TAB_TITLES[key], content: key === 'mine' ? minePanel : teamPanel }));

  return (
    <View style={styles.fill} className="bg-background-50" testID="availability-screen">
      {tabs.length > 1 ? <SharedTabs tabs={items} activeIndex={routeTab.activeIndex} onChange={routeTab.selectIndex} variant="pills" className="flex-1" tabStyle={styles.tab} /> : minePanel}
      {tab === 'mine' ? (
        <Fab size="lg" placement="bottom right" onPress={() => router.push(availabilityRoutes.create())} accessibilityLabel={t('availability.add')} testID="availability-new">
          <View>
            <Plus size={24} color={colors.textInverse} />
          </View>
        </Fab>
      ) : null}
    </View>
  );
}

/**
 * My availability (Shifts SM4, Responder; `/shifts/availability`): stand-by now (go on stand-by for a few hours, or end it), the weekly
 * windows and the one-off windows still ahead, each opening its edit screen, and Add. Supervisors also get the read-only team view: each
 * day of a range with who is available, unavailable, preferring or on stand-by. Online only; hidden while the department's
 * Shifts.Availability flag is off. Labor classes and segment adjustments are managed on the web.
 */
export default function AvailabilityScreen() {
  return (
    <AvailabilityGate>
      <AvailabilityContent />
    </AvailabilityGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tab: { minHeight: 44 },
  rangeField: { flex: 1 },
});
