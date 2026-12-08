import { useTranslation } from '@resgrid/i18n';
import { Loading, RefreshControl, RefreshFailedNotice, ScrollView, Text, usePullToRefresh, ZeroState } from '@resgrid/ui';
import { Siren } from 'lucide-react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

export interface RecallListProps {
  /** Nothing to list (the empty state shows once a read answered). */
  isEmpty: boolean;
  isLoading: boolean;
  /** The last read failed: an empty list says it could not be read, rows still shown say they may be out of date. */
  loadFailed: boolean;
  emptyText: string;
  onRefresh: () => Promise<void>;
  /** Room under the last row (a screen with a Fab passes `useFabListPadding()`). */
  bottomPadding?: number;
  children?: React.ReactNode;
  testID: string;
}

/** A scrolling recall list with pull to refresh, a spinner while an empty list loads, the empty state, and a failed read's retry. */
export const RecallList: React.FC<RecallListProps> = ({ isEmpty, isLoading, loadFailed, emptyText, onRefresh, bottomPadding, children, testID }) => {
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
      {isEmpty && isLoading && !pull.refreshing ? <Loading testID={`${testID}-loading`} /> : null}
      {!isEmpty && loadFailed && !isLoading ? <RefreshFailedNotice message={t('recall.load_failed')} onRetry={onRefresh} testID={`${testID}-refresh-failed`} /> : null}
      {isEmpty && !isLoading && loadFailed ? <ZeroState isError icon={Siren} heading={t('recall.load_failed')} onRetry={onRefresh} testID={`${testID}-failed`} /> : null}
      {isEmpty && !isLoading && !loadFailed ? <ZeroState icon={Siren} heading={emptyText} onRetry={onRefresh} testID={`${testID}-empty`} /> : null}
      {children}
    </ScrollView>
  );
};

/** A list section's heading (open, closed recently). */
export const RecallSectionHeader: React.FC<{ title: string; testID?: string }> = ({ title, testID }) => (
  <Text size="sm" className="mb-2 mt-3 font-semibold uppercase text-typography-500" accessibilityRole="header" testID={testID}>
    {title}
  </Text>
);

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1 },
});
