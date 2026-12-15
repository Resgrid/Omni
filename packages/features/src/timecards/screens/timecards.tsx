import { useTimecardsStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { SharedTabs, type TabItem, useRouteTab, View } from '@resgrid/ui';
import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';

import { BalancesPanel } from '../components/balances-panel';
import { MyTimecardPanel } from '../components/my-timecard-panel';
import { TimeClockPanel } from '../components/time-clock-panel';
import { TimecardBoardPanel } from '../components/timecard-board-panel';
import { TimecardsAccessBanner, TimecardsGate } from '../components/timecards-gate';
import { type TimecardTab, timecardTabs } from '../lib/timecard-format';

const TAB_TITLES: Record<TimecardTab, string> = {
  mine: 'timecards.tab_mine',
  clock: 'timecards.tab_clock',
  balances: 'timecards.tab_balances',
  approvals: 'timecards.tab_approvals',
};

function TimecardsContent() {
  const timeZone = useDepartmentTimeZone();
  const access = useTimecardsStore((state) => state.access);
  const tabs = useMemo(() => timecardTabs(access), [access]);
  const tabKeys = useMemo(() => tabs.map((key) => ({ key })), [tabs]);
  const routeTab = useRouteTab(tabKeys);

  // Each panel mounts only while its tab is shown, so a tab reads its data when the member opens it.
  const panel = (key: TimecardTab): React.ReactNode => {
    switch (key) {
      case 'clock':
        return <TimeClockPanel timeZone={timeZone} />;
      case 'balances':
        return <BalancesPanel />;
      case 'approvals':
        return <TimecardBoardPanel />;
      default:
        return <MyTimecardPanel timeZone={timeZone} />;
    }
  };

  const items: TabItem[] = tabs.map((key, index) => ({ key, title: TAB_TITLES[key], content: index === routeTab.activeIndex ? panel(key) : null }));

  return (
    <View style={styles.fill} className="bg-background-50" testID="timecards-screen">
      <TimecardsAccessBanner />
      {items.length > 1 ? (
        <SharedTabs tabs={items} activeIndex={routeTab.activeIndex} onChange={routeTab.selectIndex} variant="pills" className="flex-1" tabStyle={styles.tab} />
      ) : (
        <View style={styles.fill}>{panel(tabs[0] ?? 'mine')}</View>
      )}
    </View>
  );
}

/**
 * Time and pay (Workforce Pro SM7, Responder; `/timecards`): My timecard by pay period, the time clock (when the department uses it),
 * leave and comp-time balances, and Approvals (the period board) for members who approve timecards. Online only; hidden while the
 * department's Workforce.Pro or Workforce.Timecards flag is off or TimePay/GetAccess says time and pay is not offered.
 */
export default function TimecardsScreen() {
  return (
    <TimecardsGate>
      <TimecardsContent />
    </TimecardsGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tab: { minHeight: 44 },
});
