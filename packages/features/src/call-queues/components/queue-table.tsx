import { useCallsStore, useRoutesStore } from '@resgrid/data';
import { callDestinationText, callDisplayName, callDisplayText, callRouteName, resolvePriority } from '@resgrid/features/calls';
import { useTranslation } from '@resgrid/i18n';
import type { CallResultData } from '@resgrid/models';
import { FlatList, HStack, Pressable, RefreshControl, Text, TypeIcon, useFormFactor, VStack } from '@resgrid/ui';
import React, { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';

export interface QueueColumn {
  key: string;
  titleKey: string;
  /** Relative width on wide screens. */
  flex: number;
  render: (call: CallResultData) => React.ReactNode;
}

export interface QueueTableProps {
  calls: readonly CallResultData[];
  /** Columns after the always-present number and name columns. */
  columns: readonly QueueColumn[];
  onOpenCall: (call: CallResultData) => void;
  renderActions?: (call: CallResultData) => React.ReactNode;
  refreshing: boolean;
  onRefresh: () => void;
  testID: string;
  /** Row testID prefix, e.g. `pending-call-row`. */
  rowTestID: string;
}

/** The call's priority as a coloured dot and its (department or built-in) name. */
export const PriorityCell: React.FC<{ priorityId: number }> = ({ priorityId }) => {
  const { t } = useTranslation();
  const priorities = useCallsStore((state) => state.callPriorities);
  const priority = resolvePriority(priorities, priorityId);
  const label = priority ? (priority.isLabelKey ? t(priority.label) : priority.label) : '-';

  return (
    <HStack space="xs" className="items-center">
      <View style={StyleSheet.flatten([styles.dot, { backgroundColor: priority?.color || '#6b7280' }])} />
      <Text className="flex-1 text-sm text-typography-600" numberOfLines={1}>
        {label}
      </Text>
    </HStack>
  );
};

/** The call type with its icon. */
export const TypeCell: React.FC<{ call: CallResultData }> = ({ call }) => (
  <HStack space="xs" className="items-center">
    <TypeIcon iconUrl={call.TypeIconUrl ?? null} mapIcon={call.TypeMapIcon ?? null} size={16} />
    <Text className="flex-1 text-sm text-typography-600" numberOfLines={1}>
      {call.Type || '-'}
    </Text>
  </HStack>
);

export const TextCell: React.FC<{ value: string | null | undefined; tone?: 'default' | 'accent' }> = ({ value, tone = 'default' }) => (
  <Text className={tone === 'accent' ? 'text-sm font-medium text-primary-600' : 'text-sm text-typography-600'} numberOfLines={1}>
    {value || '-'}
  </Text>
);

/**
 * The call's address (a withheld one shows the protected label, never the wire sentinel), then where it goes — its
 * destination POI or free destination — and the route it runs (Core M0322), when it has them.
 */
export const AddressCell: React.FC<{ call: CallResultData }> = ({ call }) => {
  const { t } = useTranslation();
  const routePlans = useRoutesStore((state) => state.callRoutePlans);
  const destination = callDestinationText(call);
  const route = callRouteName(call, routePlans);

  return (
    <VStack>
      <TextCell value={callDisplayText(call, 'Address', t('data_protection.protected_value'))} />
      {destination ? (
        <Text className="text-xs text-typography-500" numberOfLines={1} testID={`queue-call-destination-${call.CallId}`}>
          {t('calls.destination_to', { destination })}
        </Text>
      ) : null}
      {route ? (
        <Text className="text-xs text-typography-500" numberOfLines={1} testID={`queue-call-route-${call.CallId}`}>
          {t('calls.route_named', { name: route })}
        </Text>
      ) : null}
    </VStack>
  );
};

/**
 * Whether the queue shows stacked cards instead of the table: on phones, and on a portrait tablet, where the fixed
 * number (90) and actions (240) columns leave a 744–834 pt window about 50 pt per flexible column, too little for the
 * type, priority, received time or intake channel. Landscape tablets, desktop and wall boards keep the table.
 */
const useQueueCards = (): boolean => {
  const { isPhone, isTablet, isLandscape } = useFormFactor();

  return isPhone || (isTablet && !isLandscape);
};

/**
 * The queue screens' list (Dispatch baseline tables): a striped table on landscape tablets and desktop consoles — number,
 * name, then the screen's columns and actions — and stacked cards on phones and portrait tablets (`useQueueCards`). Rows
 * open the call; its actions sit beside that button, not inside it, so a screen reader reaches each of them (a pressable is
 * one element to VoiceOver) and none of them also opens the call.
 */
export const QueueTable: React.FC<QueueTableProps> = ({ calls, columns, onOpenCall, renderActions, refreshing, onRefresh, testID, rowTestID }) => {
  const { t } = useTranslation();
  const isCards = useQueueCards();

  const renderRow = useCallback(
    ({ item, index }: { item: CallResultData; index: number }) => {
      const actions = renderActions ? renderActions(item) : null;
      const name = callDisplayName(item, t('data_protection.protected_value'));

      if (isCards) {
        return (
          <View className="mb-2 rounded-xl border border-outline-200 bg-background-0">
            <Pressable onPress={() => onOpenCall(item)} accessibilityRole="button" className="rounded-xl p-3" testID={`${rowTestID}-${item.CallId}`}>
              <Text className="font-bold" numberOfLines={1}>
                {`${item.Number || item.CallId} · ${name}`}
              </Text>
              <VStack space="xs" className="mt-1">
                {columns.map((column) => (
                  <HStack key={column.key} space="sm" className="items-center">
                    <Text className="w-24 text-xs uppercase text-typography-500">{t(column.titleKey)}</Text>
                    <View className="flex-1">{column.render(item)}</View>
                  </HStack>
                ))}
              </VStack>
            </Pressable>
            {actions ? <HStack className="flex-wrap justify-end px-3 pb-3">{actions}</HStack> : null}
          </View>
        );
      }

      return (
        <View className={`flex-row items-center border-b border-outline-100 pr-3 ${index % 2 === 0 ? 'bg-background-0' : 'bg-background-50'}`}>
          <Pressable onPress={() => onOpenCall(item)} accessibilityRole="button" className="flex-1 flex-row items-center py-3 pl-3" testID={`${rowTestID}-${item.CallId}`}>
            <View style={styles.numberCell}>
              <Text className="text-sm font-bold" numberOfLines={1}>
                {item.Number || item.CallId}
              </Text>
            </View>
            <View style={styles.nameCell}>
              <Text className="text-sm font-medium" numberOfLines={1}>
                {name}
              </Text>
            </View>
            {columns.map((column) => (
              <View key={column.key} style={StyleSheet.flatten([styles.cell, { flex: column.flex }])}>
                {column.render(item)}
              </View>
            ))}
          </Pressable>
          {renderActions ? <HStack style={styles.actionsCell}>{actions}</HStack> : null}
        </View>
      );
    },
    [columns, isCards, onOpenCall, renderActions, rowTestID, t]
  );

  return (
    <View className="flex-1 overflow-hidden rounded-lg border border-outline-200" testID={testID}>
      {isCards ? null : (
        <View className="flex-row items-center border-b-2 border-outline-200 bg-background-50 px-3 py-2.5" testID={`${testID}-header`}>
          <Text style={styles.numberCell} className="text-xs font-bold uppercase text-typography-500">
            {t('scheduled_calls.table_number')}
          </Text>
          <Text style={styles.nameCell} className="text-xs font-bold uppercase text-typography-500">
            {t('scheduled_calls.table_name')}
          </Text>
          {columns.map((column) => (
            <Text key={column.key} style={StyleSheet.flatten([styles.cell, { flex: column.flex }])} className="text-xs font-bold uppercase text-typography-500" numberOfLines={1}>
              {t(column.titleKey)}
            </Text>
          ))}
          {renderActions ? (
            <Text style={styles.actionsCell} className="text-xs font-bold uppercase text-typography-500">
              {t('call_queues.actions')}
            </Text>
          ) : null}
        </View>
      )}
      <FlatList
        testID={`${testID}-list`}
        data={calls as CallResultData[]}
        renderItem={renderRow}
        keyExtractor={(item: CallResultData) => item.CallId}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={isCards ? styles.cardList : styles.tableList}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 4 },
  numberCell: { width: 90, paddingRight: 8 },
  nameCell: { flex: 2, paddingRight: 8 },
  cell: { paddingRight: 8 },
  // Wraps when a row has more actions than fit (intake calls add Dismiss as Spam) instead of spilling over the Received column.
  actionsCell: { width: 240, justifyContent: 'flex-end', flexWrap: 'wrap', rowGap: 6 },
  cardList: { padding: 8, paddingBottom: 24 },
  tableList: { paddingBottom: 24 },
});
