import { useCallsStore, usePersonnelStore, useUnitsStore } from '@resgrid/data';
import { isPersonReleasableFromCall, isUnitDispatchedToCall } from '@resgrid/features/calls';
import { useUnitAlertsByUnit } from '@resgrid/features/unit-status-alerts';
import { useTranslation } from '@resgrid/i18n';
import type { PersonnelInfoResultData, UnitInfoResultData } from '@resgrid/models';
import { FlatList, Text } from '@resgrid/ui';
import { Layers, RefreshCw } from 'lucide-react-native';
import React, { useCallback, useMemo } from 'react';
import { type GestureResponderEvent, StyleSheet, View } from 'react-native';

import { useConsoleStore } from '../hooks/use-console-store';
import { useDashboardViewStore } from '../hooks/use-dashboard-view-store';
import { usePendingPersonnelIds, usePendingUnitIds } from '../hooks/use-pending-resource-ids';
import { type ConsoleCallFilter, filterConsolePersonnel, filterConsoleUnits, isPersonOnCall, isUnitOnCall } from '../lib/console-filters';
import { indexCallsById, unitTransportDestinationMismatch } from '../lib/transport-destination';
import { PanelFrame, PanelIconButton } from './panel-frame';
import { PanelSearch, usePanelQuery } from './panel-search';
import { ConsolePersonnelRow, ConsoleUnitRow, readPressModifiers } from './resource-rows';

type ResourceRow = { kind: 'header'; key: string; title: string } | { kind: 'unit'; key: string; unit: UnitInfoResultData } | { kind: 'person'; key: string; person: PersonnelInfoResultData };

export interface ResourcesPanelProps {
  callFilter: ConsoleCallFilter | null;
  onSelectUnit: (unitId: string) => void;
  onSelectPersonnel: (userId: string) => void;
  onSetUnitStatusForCall?: (unitId: string) => void;
  onSetPersonnelStatusForCall?: (userId: string) => void;
  /** "−" (release from the call) on a unit dispatched to, or a member on, the filtered call; undefined where the member may not release. */
  onReleaseUnitFromCall?: (unitId: string) => void;
  onReleasePersonnelFromCall?: (userId: string) => void;
  /** The rows' details buttons: open the unit's or member's screen. */
  onOpenUnit?: (unitId: string) => void;
  onOpenPersonnel?: (userId: string) => void;
  flex?: number;
  maxHeight?: number;
}

/** Units and personnel in one list ("Single list" view toggle, Dispatch baseline ResourcesPanel). */
export const ResourcesPanel: React.FC<ResourcesPanelProps> = ({
  callFilter,
  onSelectUnit,
  onSelectPersonnel,
  onSetUnitStatusForCall,
  onSetPersonnelStatusForCall,
  onReleaseUnitFromCall,
  onReleasePersonnelFromCall,
  onOpenUnit,
  onOpenPersonnel,
  flex,
  maxHeight,
}) => {
  const { t } = useTranslation();
  const units = useUnitsStore((state) => state.unitInfos);
  const personnel = usePersonnelStore((state) => state.personnel);
  const availableOnly = useDashboardViewStore((state) => state.availableOnly);
  const showExternal = useDashboardViewStore((state) => state.showExternal);
  const selectedUnitId = useConsoleStore((state) => state.selectedUnitId);
  const selectedPersonnelId = useConsoleStore((state) => state.selectedPersonnelId);
  const isSelectionMode = useConsoleStore((state) => state.isSelectionMode);
  const selectedUnitIds = useConsoleStore((state) => state.selectedUnitIds);
  const pendingUnits = usePendingUnitIds();
  const pendingPeople = usePendingPersonnelIds();
  const timers = useUnitAlertsByUnit();
  // A unit taking a patient somewhere other than its call's destination is flagged here as in the units panel.
  const calls = useCallsStore((state) => state.calls);
  const callsById = useMemo(() => indexCallsById(calls), [calls]);
  const [query, setQuery] = usePanelQuery('resources');

  const rows = useMemo<ResourceRow[]>(() => {
    const options = { query, availableOnly, showExternal, callFilter };
    const unitRows = filterConsoleUnits(units, options).map<ResourceRow>((unit) => ({ kind: 'unit', key: `u-${unit.UnitId}`, unit }));
    const personRows = filterConsolePersonnel(personnel, options).map<ResourceRow>((person) => ({ kind: 'person', key: `p-${person.UserId}`, person }));

    return [
      ...(unitRows.length > 0 ? [{ kind: 'header' as const, key: 'h-units', title: t('dispatch.units') }, ...unitRows] : []),
      ...(personRows.length > 0 ? [{ kind: 'header' as const, key: 'h-personnel', title: t('dispatch.personnel') }, ...personRows] : []),
    ];
  }, [availableOnly, callFilter, personnel, query, showExternal, t, units]);

  const count = rows.filter((row) => row.kind !== 'header').length;
  const selectedSet = useMemo(() => new Set(selectedUnitIds), [selectedUnitIds]);
  const visibleUnitIds = useMemo(() => rows.flatMap((row) => (row.kind === 'unit' ? [row.unit.UnitId] : [])), [rows]);

  const handleUnitPress = useCallback(
    (unitId: string, event?: GestureResponderEvent) => {
      const store = useConsoleStore.getState();
      const modifiers = readPressModifiers(event);

      if (modifiers.isRangeSelect) store.selectUnitRange(visibleUnitIds, unitId);
      else if (store.isSelectionMode) store.toggleUnitInSelection(unitId);
      else if (modifiers.isMultiSelect) store.startSelection([unitId]);
      else onSelectUnit(unitId);
    },
    [onSelectUnit, visibleUnitIds]
  );

  const renderItem = useCallback(
    ({ item }: { item: ResourceRow }) => {
      if (item.kind === 'header') return <Text className="mb-1 mt-2 text-xs font-semibold uppercase text-typography-500">{item.title}</Text>;

      if (item.kind === 'unit') {
        const timer = timers.get(item.unit.UnitId);

        return (
          <ConsoleUnitRow
            unit={item.unit}
            isSelected={isSelectionMode ? selectedSet.has(item.unit.UnitId) : selectedUnitId === item.unit.UnitId}
            isOnCall={isUnitOnCall(item.unit, callFilter)}
            isSelectionMode={isSelectionMode}
            hasPendingStatus={pendingUnits.has(item.unit.UnitId)}
            onPress={handleUnitPress}
            onLongPress={(unitId) => (useConsoleStore.getState().isSelectionMode ? useConsoleStore.getState().toggleUnitInSelection(unitId) : useConsoleStore.getState().startSelection([unitId]))}
            onOpen={isSelectionMode ? undefined : onOpenUnit}
            onSetStatusForCall={callFilter && !isSelectionMode ? onSetUnitStatusForCall : undefined}
            onReleaseFromCall={callFilter && !isSelectionMode && isUnitDispatchedToCall(item.unit, callFilter.dispatches) ? onReleaseUnitFromCall : undefined}
            timerLevel={timer?.alert.level}
            timerAcknowledgement={timer?.acknowledgementState}
            timerSeconds={timer?.alert.secondsInStatus}
            callDestinationMismatch={unitTransportDestinationMismatch(item.unit, callsById)}
          />
        );
      }

      return (
        <ConsolePersonnelRow
          person={item.person}
          isSelected={selectedPersonnelId === item.person.UserId}
          isOnCall={isPersonOnCall(item.person, callFilter)}
          hasPendingStatus={pendingPeople.has(item.person.UserId)}
          onPress={onSelectPersonnel}
          onOpen={onOpenPersonnel}
          onSetStatusForCall={callFilter ? onSetPersonnelStatusForCall : undefined}
          onReleaseFromCall={callFilter && isPersonReleasableFromCall(item.person, callFilter) ? onReleasePersonnelFromCall : undefined}
        />
      );
    },
    [
      callFilter,
      callsById,
      handleUnitPress,
      isSelectionMode,
      onOpenPersonnel,
      onOpenUnit,
      onReleasePersonnelFromCall,
      onReleaseUnitFromCall,
      onSelectPersonnel,
      onSetPersonnelStatusForCall,
      onSetUnitStatusForCall,
      pendingPeople,
      pendingUnits,
      selectedPersonnelId,
      selectedSet,
      selectedUnitId,
      timers,
    ]
  );

  return (
    <PanelFrame
      title={callFilter ? t('dispatch_console.resources_on_call') : t('dispatch_console.resources')}
      icon={Layers}
      iconColor="#0ea5e9"
      cardKey="resources"
      count={count}
      flex={flex}
      maxHeight={maxHeight}
      testID="resources-panel"
      right={
        <PanelIconButton
          icon={RefreshCw}
          onPress={() => {
            void useUnitsStore.getState().fetchUnitInfos({ bypassCache: true });
            void usePersonnelStore.getState().fetchPersonnel({ bypassCache: true });
          }}
          accessibilityLabel={t('common.refresh')}
          testID="resources-refresh"
        />
      }
    >
      <PanelSearch value={query} onChange={setQuery} placeholder={t('dispatch_console.search_resources')} testID="resources-search" />
      <FlatList
        nestedScrollEnabled
        testID="resources-list"
        data={rows}
        renderItem={renderItem}
        keyExtractor={(item: ResourceRow) => item.key}
        getItemType={(item: ResourceRow) => item.kind}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text className="text-center text-sm text-typography-500">{t('dispatch_console.no_resources')}</Text>
          </View>
        }
      />
    </PanelFrame>
  );
};

const styles = StyleSheet.create({
  list: { padding: 8 },
  empty: { padding: 24, alignItems: 'center' },
});
