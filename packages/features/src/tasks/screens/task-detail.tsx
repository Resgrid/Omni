import { useTasksStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useTranslation } from '@resgrid/i18n';
import { KeyboardAwareScrollView, ScreenHeader, View, ZeroState } from '@resgrid/ui';
import { useLocalSearchParams } from 'expo-router';
import { ListTodo } from 'lucide-react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { TaskDetailPanel } from '../components/task-detail-panel';
import { TasksAccessBanner, TasksGate } from '../components/tasks-gate';
import { readTaskParam, taskRoutes } from '../routes';

export interface TaskDetailScreenProps {
  /** Defaults to the `id` route param (`/tasks/[id]`, a deep link or a list row). */
  taskId?: string;
}

function TaskDetailContent({ id }: { id: string }) {
  const { t } = useTranslation();
  const number = useTasksStore((state) => state.detailsById[id]?.Task.DisplayNumber ?? null);

  return (
    <View style={styles.fill} className="bg-background-0" testID="task-detail-screen">
      <ScreenHeader title={number || t('tasks.task')} onBack={() => goBackOr(taskRoutes.list())} testID="task-detail-header" />
      <TasksAccessBanner />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TaskDetailPanel taskId={id} />
      </KeyboardAwareScrollView>
    </View>
  );
}

/**
 * One task (Workforce Pro, Responder; deep link `/tasks/[id]`): what it is, where it stands, the steps its `Can` flags offer,
 * comments and the timeline. A protected department's private text is unlocked through the ADP reveal.
 */
export default function TaskDetailScreen({ taskId }: TaskDetailScreenProps) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = taskId ?? readTaskParam(params.id);

  return (
    <TasksGate>
      {id ? (
        <TaskDetailContent id={id} />
      ) : (
        <View style={styles.fill} className="bg-background-0">
          <ScreenHeader title={t('tasks.task')} onBack={() => goBackOr(taskRoutes.list())} />
          <ZeroState isError icon={ListTodo} heading={t('tasks.errors.TaskNotFound')} testID="task-invalid" />
        </View>
      )}
    </TasksGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
});
