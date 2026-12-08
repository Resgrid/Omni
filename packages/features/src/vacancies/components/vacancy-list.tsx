import { useTranslation } from '@resgrid/i18n';
import { Loading, RefreshControl, RefreshFailedNotice, ScrollView, usePullToRefresh, ZeroState } from '@resgrid/ui';
import { CalendarPlus } from 'lucide-react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

export interface VacancyListProps {
  /** Nothing to list (the empty state shows once a read answered). */
  isEmpty: boolean;
  isLoading: boolean;
  /** The last read failed: an empty list says it could not be read, rows still shown say they may be out of date. */
  loadFailed: boolean;
  emptyText: string;
  onRefresh: () => Promise<void>;
  /** Above the rows (help, a filter), scrolling with them. */
  header?: React.ReactNode;
  /** Under the rows (what stays on the website). */
  footer?: React.ReactNode;
  children?: React.ReactNode;
  testID: string;
}

/** A scrolling callbacks list with pull to refresh, a spinner while an empty list loads, the empty state, and a failed read's retry. */
export const VacancyList: React.FC<VacancyListProps> = ({ isEmpty, isLoading, loadFailed, emptyText, onRefresh, header, footer, children, testID }) => {
  const { t } = useTranslation();
  const pull = usePullToRefresh(onRefresh);

  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />} testID={testID}>
      {header}
      {isEmpty && isLoading && !pull.refreshing ? <Loading testID={`${testID}-loading`} /> : null}
      {!isEmpty && loadFailed && !isLoading ? <RefreshFailedNotice message={t('vacancies.load_failed')} onRetry={onRefresh} testID={`${testID}-refresh-failed`} /> : null}
      {isEmpty && !isLoading && loadFailed ? <ZeroState isError icon={CalendarPlus} heading={t('vacancies.load_failed')} onRetry={onRefresh} testID={`${testID}-failed`} /> : null}
      {isEmpty && !isLoading && !loadFailed ? <ZeroState icon={CalendarPlus} heading={emptyText} onRetry={onRefresh} testID={`${testID}-empty`} /> : null}
      {children}
      {footer}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1 },
});
