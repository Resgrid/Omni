import { securityStore } from '@resgrid/auth';
import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { type TaskLaneKey, useTasksStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { recordRoutes } from '@resgrid/features/records/routes';
import { useTranslation } from '@resgrid/i18n';
import type { DepartmentTaskRecordWorkItem, DepartmentTaskSummary } from '@resgrid/models';
import {
  Badge,
  BadgeText,
  Button,
  ButtonText,
  Fab,
  HStack,
  Loading,
  Pressable,
  RefreshControl,
  RefreshFailedNotice,
  ScrollView,
  SharedTabs,
  type TabItem,
  Text,
  useFabListPadding,
  useFormFactor,
  usePullToRefresh,
  useRouteTab,
  useThemeColors,
  View,
  VStack,
  ZeroState,
} from '@resgrid/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { ClipboardList, LayoutDashboard, ListTodo, Plus } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { TaskDetailPanel } from '../components/task-detail-panel';
import { TaskList } from '../components/task-list';
import { TasksAccessBanner, TasksGate } from '../components/tasks-gate';
import { formatTaskDue } from '../lib/task-format';
import { taskRoutes } from '../routes';

type MyTasksTab = TaskLaneKey | 'records';

const TABS: readonly MyTasksTab[] = ['mine', 'audiences', 'created', 'records'];
const TAB_KEYS = TABS.map((key) => ({ key }));

const TAB_TITLES: Record<MyTasksTab, string> = { mine: 'tasks.tab_mine', audiences: 'tasks.tab_audiences', created: 'tasks.tab_created', records: 'tasks.tab_records' };

const EMPTY_KEYS: Record<TaskLaneKey, string> = { mine: 'tasks.none_mine', audiences: 'tasks.none_audiences', created: 'tasks.none_created' };

const RecordWorkRow: React.FC<{ item: DepartmentTaskRecordWorkItem; timeZone: string | null; onOpen: (recordId: string) => void }> = ({ item, timeZone, onOpen }) => {
  const { t, i18n } = useTranslation();
  const due = formatTaskDue(item.DueOn, timeZone, i18n.language);

  return (
    <Pressable
      onPress={() => onOpen(item.RecordId)}
      accessibilityRole="button"
      accessibilityLabel={[item.Label, item.Purpose, t('tasks.open_record')].filter(Boolean).join(', ')}
      className="mb-2 min-h-[44px] rounded-xl border border-outline-200 bg-background-0 p-3"
      testID={`task-record-work-${item.AssignmentId}`}
    >
      <VStack space="xs">
        <Text className="font-semibold text-typography-900" numberOfLines={2}>
          {item.Label || t('tasks.record_work_untitled')}
        </Text>
        <Text size="sm" className="text-typography-600">
          {[item.Purpose, due ? t('tasks.due', { date: due }) : ''].filter(Boolean).join(' · ')}
        </Text>
        <Text size="sm" className="text-primary-700">
          {t('tasks.open_record')}
        </Text>
      </VStack>
    </Pressable>
  );
};

function MyTasksContent() {
  const { t } = useTranslation();
  const router = useRouter();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const fabListPadding = useFabListPadding();
  const { isPhone } = useFormFactor();
  const split = !isPhone;
  const access = useTasksStore((state) => state.access);
  const lists = useTasksStore((state) => state.lists);
  const loading = useTasksStore((state) => state.loading);
  const errors = useTasksStore((state) => state.errors);
  const queued = useTasksStore((state) => state.queued);
  const recordWork = useTasksStore((state) => state.recordWork);
  const canManageRight = securityStore((state) => state.rights?.CanManageTasks === true);
  const routeTab = useRouteTab(TAB_KEYS);
  const tab = TABS[routeTab.activeIndex] ?? 'mine';
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const loadTab = useCallback(async (key: MyTasksTab, bypassCache = true) => {
    const store = useTasksStore.getState();

    if (key === 'records') await store.fetchRecordWork({ bypassCache });
    else await store.fetchLane(key, { bypassCache });
  }, []);

  useFocusEffect(
    useCallback(() => {
      void useTasksStore.getState().fetchAccess({ bypassCache: true });
    }, [])
  );

  useEffect(() => {
    void loadTab(tab);
  }, [loadTab, tab]);

  // Writes need the add-on licensed; offline before access ever answered the server re-checks the queued write.
  const canWrite = access ? access.Writable && !access.ReadOnly : true;
  // The board: Manage tasks with a seat (access when read, else the rights); a tablet's supervisor view.
  const canManage = access ? access.CanManage : canManageRight;
  const queuedCreates = useMemo(() => Object.values(queued).filter((marker) => marker.kind === 'create'), [queued]);

  const open = useCallback(
    (task: DepartmentTaskSummary) => {
      if (split) setSelectedId(task.Id);
      else pushRoutePath(router, taskRoutes.detail(task.Id));
    },
    [router, split]
  );

  const openRecord = useCallback((recordId: string) => pushRoutePath(router, recordRoutes.recordDetail(recordId)), [router]);
  const loadRecords = useCallback(() => loadTab('records'), [loadTab]);
  const recordsPull = usePullToRefresh(loadRecords);
  const recordsFailed = (errors.recordWork ?? null) !== null;

  const lanePanel = (key: TaskLaneKey) => (
    <TaskList
      rows={lists[key].items}
      queued={queued}
      hasMore={lists[key].hasMore}
      isLoading={loading[key] === true}
      loadFailed={(errors[key] ?? null) !== null}
      emptyText={t(EMPTY_KEYS[key])}
      onOpen={open}
      onRefresh={() => loadTab(key)}
      onLoadMore={() => void useTasksStore.getState().fetchMoreLane(key)}
      selectedId={selectedId}
      bottomPadding={canWrite ? fabListPadding : undefined}
      header={
        key === 'mine'
          ? queuedCreates.map((marker) => (
              <HStack key={marker.id} className="mb-2 min-h-[44px] items-center rounded-xl border border-dashed border-outline-300 bg-background-0 p-3" space="sm" testID={`task-queued-create-${marker.id}`}>
                <Text className="flex-1 font-semibold text-typography-900" numberOfLines={2}>
                  {marker.title}
                </Text>
                <Badge action={marker.state === 'rejected' ? 'error' : 'warning'} size="sm">
                  <BadgeText>{marker.state === 'rejected' ? t('tasks.not_sent') : t('tasks.waiting_to_send')}</BadgeText>
                </Badge>
              </HStack>
            ))
          : null
      }
      testID={`tasks-${key}`}
    />
  );

  const recordsPanel = (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={canWrite ? StyleSheet.flatten([styles.panel, { paddingBottom: fabListPadding }]) : styles.panel}
      refreshControl={<RefreshControl refreshing={recordsPull.refreshing} onRefresh={recordsPull.onRefresh} />}
      testID="tasks-records"
    >
      <Text size="sm" className="mb-2 text-typography-500">
        {t('tasks.record_work_help')}
      </Text>
      {recordWork.length === 0 && loading.recordWork === true && !recordsPull.refreshing ? <Loading testID="tasks-records-loading" /> : null}
      {recordWork.length > 0 && recordsFailed && loading.recordWork !== true ? <RefreshFailedNotice message={t('tasks.load_failed')} onRetry={loadRecords} testID="tasks-records-refresh-failed" /> : null}
      {recordWork.length === 0 && loading.recordWork !== true && recordsFailed ? <ZeroState isError icon={ClipboardList} heading={t('tasks.load_failed')} onRetry={loadRecords} testID="tasks-records-failed" /> : null}
      {recordWork.length === 0 && loading.recordWork !== true && !recordsFailed ? <ZeroState icon={ClipboardList} heading={t('tasks.none_records')} onRetry={loadRecords} testID="tasks-records-empty" /> : null}
      {recordWork.map((item) => (
        <RecordWorkRow key={item.AssignmentId} item={item} timeZone={timeZone} onOpen={openRecord} />
      ))}
    </ScrollView>
  );

  const tabs: TabItem[] = TABS.map((key) => ({
    key,
    title: TAB_TITLES[key],
    badge: key === 'records' ? recordWork.length : key === 'audiences' ? lists.audiences.total : undefined,
    content: key === 'records' ? recordsPanel : lanePanel(key),
  }));

  return (
    <View style={styles.fill} className="bg-background-50" testID="tasks-screen">
      <TasksAccessBanner />
      {split && canManage ? (
        <HStack className="justify-end px-4 pt-3">
          <Button variant="outline" className="min-h-[44px]" onPress={() => router.push(taskRoutes.board())} accessibilityLabel={t('tasks.board')} testID="tasks-open-board">
            <View>
              <LayoutDashboard size={18} color={colors.icon} />
            </View>
            <ButtonText>{t('tasks.board')}</ButtonText>
          </Button>
        </HStack>
      ) : null}
      <View style={split ? styles.split : styles.fill}>
        <View style={split ? styles.listColumn : styles.fill}>
          <SharedTabs tabs={tabs} activeIndex={routeTab.activeIndex} onChange={routeTab.selectIndex} variant="pills" className="flex-1" tabStyle={styles.tab} />
        </View>
        {split ? (
          <View style={styles.detailColumn} className="border-l border-outline-200 bg-background-0" testID="tasks-split-detail">
            {selectedId ? (
              <ScrollView contentContainerStyle={styles.panel} keyboardShouldPersistTaps="handled">
                <TaskDetailPanel taskId={selectedId} />
              </ScrollView>
            ) : (
              <ZeroState icon={ListTodo} heading={t('tasks.pick_one')} onRetry={() => loadTab(tab)} testID="tasks-split-empty" />
            )}
          </View>
        ) : null}
      </View>
      {canWrite ? (
        <Fab size="lg" placement="bottom right" onPress={() => router.push(taskRoutes.create())} accessibilityLabel={t('tasks.new')} testID="tasks-new">
          <View>
            <Plus size={24} color={colors.textInverse} />
          </View>
        </Fab>
      ) : null}
    </View>
  );
}

/**
 * My tasks (Workforce Pro, Responder): tabs Mine (assigned to me or claimed by me), My audiences (unclaimed in my roles, groups
 * and units), Created by me and Record work (my Records assignments, read only — open the record to work on them). A tablet
 * shows the picked task beside the list and, for a seated manager, the Board. New task (Fab) while the add-on is writable;
 * read only after a lapse. Lists are kept on the device for offline reading; steps queue offline.
 */
export default function MyTasksScreen() {
  return (
    <TasksGate>
      <MyTasksContent />
    </TasksGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  panel: { padding: 16, paddingBottom: 48, flexGrow: 1 },
  split: { flex: 1, flexDirection: 'row' },
  listColumn: { flex: 2, minWidth: 0 },
  detailColumn: { flex: 3, minWidth: 0 },
  tab: { minHeight: 44 },
});
