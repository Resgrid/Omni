import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { type TaskBoardFilter, useTasksStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useTranslation } from '@resgrid/i18n';
import type { DepartmentTaskBoardCounts, DepartmentTaskSummary } from '@resgrid/models';
import { Pressable, ScreenHeader, ScrollView, Text, useFormFactor, View, ZeroState } from '@resgrid/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { LayoutDashboard, ListTodo } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { TaskDetailPanel } from '../components/task-detail-panel';
import { TaskList } from '../components/task-list';
import { TasksAccessBanner, TasksGate } from '../components/tasks-gate';
import { BOARD_FILTERS, filterBoardRows } from '../lib/task-format';
import { taskRoutes } from '../routes';

const COUNT_OF: Record<Exclude<TaskBoardFilter, 'all'>, keyof DepartmentTaskBoardCounts> = {
  open: 'Open',
  overdue: 'Overdue',
  blocked: 'Blocked',
  needsOwner: 'NeedsOwner',
  awaitingVerification: 'AwaitingVerification',
};

const FILTER_KEYS: Record<Exclude<TaskBoardFilter, 'all'>, string> = {
  open: 'tasks.board_tile.open',
  overdue: 'tasks.board_tile.overdue',
  blocked: 'tasks.board_tile.blocked',
  needsOwner: 'tasks.board_tile.needs_owner',
  awaitingVerification: 'tasks.board_tile.awaiting_verification',
};

/** The board tiles: a count each, pressed to show its tasks (pressed again for all open work). */
const BoardTiles: React.FC<{ counts: DepartmentTaskBoardCounts | null; filter: TaskBoardFilter; onPick: (filter: TaskBoardFilter) => void }> = ({ counts, filter, onPick }) => {
  const { t } = useTranslation();

  return (
    <View style={styles.tiles} testID="task-board-tiles">
      {BOARD_FILTERS.map((key) => {
        if (key === 'all') return null;
        const selected = filter === key;
        const count = counts ? counts[COUNT_OF[key]] : null;
        const alert = (key === 'overdue' || key === 'needsOwner') && (count ?? 0) > 0;

        return (
          <Pressable
            key={key}
            onPress={() => onPick(selected ? 'all' : key)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`${t(FILTER_KEYS[key])}: ${count ?? '-'}`}
            className={
              selected ? 'mb-2 mr-2 min-h-[44px] min-w-[120px] rounded-xl border border-primary-600 bg-primary-50 p-3' : 'mb-2 mr-2 min-h-[44px] min-w-[120px] rounded-xl border border-outline-200 bg-background-0 p-3'
            }
            testID={`task-board-tile-${key}`}
          >
            <Text className={alert ? 'text-2xl font-bold text-error-600' : 'text-2xl font-bold text-typography-900'}>{count ?? '-'}</Text>
            <Text size="sm" className="text-typography-600">
              {t(FILTER_KEYS[key])}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};

function TaskBoardContent() {
  const { t } = useTranslation();
  const router = useRouter();
  const { isPhone } = useFormFactor();
  const split = !isPhone;
  const access = useTasksStore((state) => state.access);
  const board = useTasksStore((state) => state.lists.board);
  const filter = useTasksStore((state) => state.boardFilter);
  const counts = useTasksStore((state) => state.counts);
  const queued = useTasksStore((state) => state.queued);
  const isLoading = useTasksStore((state) => state.loading.board === true);
  const loadFailed = useTasksStore((state) => (state.errors.board ?? null) !== null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const load = useCallback(async (next?: TaskBoardFilter) => {
    const store = useTasksStore.getState();

    await Promise.allSettled([store.fetchBoard(next, { bypassCache: true }), store.fetchBoardCounts({ bypassCache: true })]);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const rows = useMemo(() => filterBoardRows(board.items, filter), [board.items, filter]);

  const open = useCallback(
    (task: DepartmentTaskSummary) => {
      if (split) setSelectedId(task.Id);
      else pushRoutePath(router, taskRoutes.detail(task.Id));
    },
    [router, split]
  );

  // The board is for seated managers (Manage tasks); a lapse leaves it read only and Core refuses it for anyone else.
  if (access && !access.CanManage && !access.ReadOnly) {
    return (
      <View style={styles.fill} className="bg-background-50">
        <ScreenHeader title={t('tasks.board')} onBack={() => goBackOr(taskRoutes.list())} />
        <ZeroState icon={LayoutDashboard} heading={t('tasks.board_managers_only')} onRetry={() => load()} testID="task-board-not-allowed" />
      </View>
    );
  }

  return (
    <View style={styles.fill} className="bg-background-50" testID="task-board-screen">
      <ScreenHeader title={t('tasks.board')} onBack={() => goBackOr(taskRoutes.list())} testID="task-board-header" />
      <TasksAccessBanner />
      <View style={split ? styles.split : styles.fill}>
        <View style={split ? styles.listColumn : styles.fill}>
          <TaskList
            rows={rows}
            queued={queued}
            hasMore={board.hasMore}
            isLoading={isLoading}
            loadFailed={loadFailed}
            emptyText={t('tasks.board_empty')}
            onOpen={open}
            onRefresh={() => load()}
            onLoadMore={() => void useTasksStore.getState().fetchMoreBoard()}
            selectedId={selectedId}
            header={<BoardTiles counts={counts} filter={filter} onPick={(next) => void load(next)} />}
            testID="task-board-list"
          />
        </View>
        {split ? (
          <View style={styles.detailColumn} className="border-l border-outline-200 bg-background-0" testID="task-board-detail">
            {selectedId ? (
              <ScrollView contentContainerStyle={styles.panel} keyboardShouldPersistTaps="handled">
                <TaskDetailPanel taskId={selectedId} />
              </ScrollView>
            ) : (
              <ZeroState icon={ListTodo} heading={t('tasks.pick_one')} onRetry={() => load()} testID="task-board-pick" />
            )}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/**
 * The supervisor board (Workforce Pro, Manage tasks with a seat; laid out for tablets): the tiles — open, overdue, blocked,
 * needs an owner, awaiting verification — drill through to their tasks, with the picked task beside the list on a tablet.
 */
export default function TaskBoardScreen() {
  return (
    <TasksGate>
      <TaskBoardContent />
    </TasksGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  panel: { padding: 16, paddingBottom: 48, flexGrow: 1 },
  split: { flex: 1, flexDirection: 'row' },
  listColumn: { flex: 2, minWidth: 0 },
  detailColumn: { flex: 3, minWidth: 0 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
});
