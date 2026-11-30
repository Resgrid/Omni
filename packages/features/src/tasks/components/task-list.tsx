import { type QueuedTaskWrite } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { DepartmentTaskSummary } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, Loading, RefreshControl, RefreshFailedNotice, ScrollView, usePullToRefresh, View, ZeroState } from '@resgrid/ui';
import { ListTodo } from 'lucide-react-native';
import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';

import { queuedStateOf } from '../lib/task-format';
import { TaskRow } from './task-row';

export interface TaskListProps {
  rows: readonly DepartmentTaskSummary[];
  /** Queued writes on this device (each row shows its own). */
  queued: Record<string, QueuedTaskWrite>;
  hasMore: boolean;
  isLoading: boolean;
  /** Shown when there are no rows (Refresh beside it). */
  emptyText: string;
  /** The last read failed: an empty list says it could not be read, rows still shown say they may be out of date. */
  loadFailed?: boolean;
  onOpen: (task: DepartmentTaskSummary) => void;
  onRefresh: () => Promise<void>;
  onLoadMore: () => void;
  selectedId?: string | null;
  /** Above the rows (tiles, queued creates), scrolling with them. */
  header?: React.ReactNode;
  /** Room under the last row (a screen with a Fab passes `useFabListPadding()`). */
  bottomPadding?: number;
  testID: string;
}

/**
 * A scrolling list of task rows with pull to refresh (its indicator up until the read settles), a spinner while the first page of an
 * empty list loads, the empty state (with Refresh) only after a read that answered, a failed read's error state or notice (with
 * Retry), and "Load more".
 */
export const TaskList: React.FC<TaskListProps> = ({ rows, queued, hasMore, isLoading, emptyText, loadFailed = false, onOpen, onRefresh, onLoadMore, selectedId = null, header, bottomPadding, testID }) => {
  const { t } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const pull = usePullToRefresh(onRefresh);

  const byTask = useMemo(() => {
    const map = new Map<string, QueuedTaskWrite[]>();

    for (const marker of Object.values(queued)) {
      if (!marker.taskId) continue;
      map.set(marker.taskId, [...(map.get(marker.taskId) ?? []), marker]);
    }

    return map;
  }, [queued]);

  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={bottomPadding === undefined ? styles.content : StyleSheet.flatten([styles.content, { paddingBottom: bottomPadding }])}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
      testID={testID}
    >
      {header}
      {rows.length === 0 && isLoading && !pull.refreshing ? <Loading testID={`${testID}-loading`} /> : null}
      {rows.length > 0 && loadFailed && !isLoading ? <RefreshFailedNotice message={t('tasks.load_failed')} onRetry={onRefresh} testID={`${testID}-refresh-failed`} /> : null}
      {rows.length === 0 && !isLoading && loadFailed ? <ZeroState isError icon={ListTodo} heading={t('tasks.load_failed')} onRetry={onRefresh} testID={`${testID}-failed`} /> : null}
      {rows.length === 0 && !isLoading && !loadFailed ? <ZeroState icon={ListTodo} heading={emptyText} onRetry={onRefresh} testID={`${testID}-empty`} /> : null}
      {rows.map((task) => (
        <TaskRow key={task.Id} task={task} onPress={onOpen} timeZone={timeZone} queued={queuedStateOf(byTask.get(task.Id) ?? [])} selected={task.Id === selectedId} />
      ))}
      {hasMore ? (
        <View style={styles.more}>
          <Button variant="outline" className="min-h-[44px]" isDisabled={isLoading} onPress={onLoadMore} testID={`${testID}-more`}>
            {isLoading ? <ButtonSpinner /> : null}
            <ButtonText>{t('tasks.load_more')}</ButtonText>
          </Button>
        </View>
      ) : null}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1 },
  more: { alignItems: 'center', paddingTop: 8 },
});
