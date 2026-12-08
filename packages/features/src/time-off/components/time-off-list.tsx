import { useTranslation } from '@resgrid/i18n';
import { Loading, RefreshControl, RefreshFailedNotice, ScrollView, Text, usePullToRefresh, ZeroState } from '@resgrid/ui';
import { CalendarOff } from 'lucide-react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

export interface TimeOffListProps {
  /** Nothing to list (the empty state shows once a read answered). */
  isEmpty: boolean;
  isLoading: boolean;
  /** The last read failed: an empty list says it could not be read, rows still shown say they may be out of date. */
  loadFailed: boolean;
  emptyText: string;
  onRefresh: () => Promise<void>;
  /** Above the rows (a date range), scrolling with them. */
  header?: React.ReactNode;
  /** Room under the last row (a screen with a Fab passes `useFabListPadding()`). */
  bottomPadding?: number;
  children?: React.ReactNode;
  testID: string;
}

/**
 * A scrolling time-off list with pull to refresh, a spinner while an empty list loads, the empty state (with Refresh) only after
 * a read that answered, and a failed read's error state or notice (with Retry).
 */
export const TimeOffList: React.FC<TimeOffListProps> = ({ isEmpty, isLoading, loadFailed, emptyText, onRefresh, header, bottomPadding, children, testID }) => {
  const { t } = useTranslation();
  const pull = usePullToRefresh(onRefresh);

  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={bottomPadding === undefined ? styles.content : StyleSheet.flatten([styles.content, { paddingBottom: bottomPadding }])}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
      testID={testID}
    >
      {header}
      {isEmpty && isLoading && !pull.refreshing ? <Loading testID={`${testID}-loading`} /> : null}
      {!isEmpty && loadFailed && !isLoading ? <RefreshFailedNotice message={t('time_off.load_failed')} onRetry={onRefresh} testID={`${testID}-refresh-failed`} /> : null}
      {isEmpty && !isLoading && loadFailed ? <ZeroState isError icon={CalendarOff} heading={t('time_off.load_failed')} onRetry={onRefresh} testID={`${testID}-failed`} /> : null}
      {isEmpty && !isLoading && !loadFailed ? <ZeroState icon={CalendarOff} heading={emptyText} onRetry={onRefresh} testID={`${testID}-empty`} /> : null}
      {children}
    </ScrollView>
  );
};

/** A list section's heading (Upcoming, Past, a day). */
export const TimeOffSectionHeader: React.FC<{ title: string; testID?: string }> = ({ title, testID }) => (
  <Text size="sm" className="mb-2 mt-3 font-semibold uppercase text-typography-500" accessibilityRole="header" testID={testID}>
    {title}
  </Text>
);

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1 },
});
