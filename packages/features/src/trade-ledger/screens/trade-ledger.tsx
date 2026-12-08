import { useTradeLedgerStore } from '@resgrid/data';
import { SharedTabs, type TabItem, useRouteTab, View } from '@resgrid/ui';
import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';

import { DepartmentPanel } from '../components/department-panel';
import { MyLedgerPanel } from '../components/my-ledger-panel';
import { TradeLedgerGate } from '../components/trade-ledger-gate';
import { type TradeLedgerTab, tradeLedgerTabs } from '../lib/trade-ledger-format';

const TAB_TITLES: Record<TradeLedgerTab, string> = {
  mine: 'trade_ledger.tab_mine',
  department: 'trade_ledger.tab_department',
};

function TradeLedgerContent() {
  const access = useTradeLedgerStore((state) => state.access);
  const tabs = useMemo(() => tradeLedgerTabs(access), [access]);
  const tabKeys = useMemo(() => tabs.map((key) => ({ key })), [tabs]);
  const routeTab = useRouteTab(tabKeys);

  // Each panel mounts only while its tab is shown, so a tab reads its ledger when the member opens it.
  const panel = (key: TradeLedgerTab): React.ReactNode => (key === 'department' ? <DepartmentPanel /> : <MyLedgerPanel />);
  const items: TabItem[] = tabs.map((key, index) => ({ key, title: TAB_TITLES[key], content: index === routeTab.activeIndex ? panel(key) : null }));

  return (
    <View style={styles.fill} className="bg-background-50" testID="trade-ledger-screen">
      {items.length > 1 ? (
        <SharedTabs tabs={items} activeIndex={routeTab.activeIndex} onChange={routeTab.selectIndex} variant="pills" className="flex-1" tabStyle={styles.tab} />
      ) : (
        <View style={styles.fill}>{panel(tabs[0] ?? 'mine')}</View>
      )}
    </View>
  );
}

/**
 * Trade ledger (Shifts SM4, Responder; `/shifts/trade-ledger`): the hours the member owes and is owed for traded shifts and, for members
 * with Manage Trade Ledger, the department ledger. Online only; hidden while the department's Shifts.TradeLedger flag is off or the
 * ledger answers 404. Adjustments, reversals and the rules editor stay on the website.
 */
export default function TradeLedgerScreen() {
  return (
    <TradeLedgerGate>
      <TradeLedgerContent />
    </TradeLedgerGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tab: { minHeight: 44 },
});
