import { useTranslation } from '@resgrid/i18n';
import { DepartmentTaskPriority, type DepartmentTaskSummary } from '@resgrid/models';
import { Badge, BadgeText, HStack, Pressable, Text, useThemeColors, VStack } from '@resgrid/ui';
import { ChevronRight, TriangleAlert } from 'lucide-react-native';
import React from 'react';
import { View } from 'react-native';

import { formatTaskDue, taskOwnerLabel, taskPriorityKey, taskStateAction, taskStateKey } from '../lib/task-format';

export interface TaskRowProps {
  task: DepartmentTaskSummary;
  onPress: (task: DepartmentTaskSummary) => void;
  timeZone: string | null;
  /** A write on this task waits to be sent (or was refused). */
  queued?: 'queued' | 'rejected' | null;
  /** Picked in a split view. */
  selected?: boolean;
}

/** One task in a list: title, state, number, priority (high and urgent flagged), owner, due date (department time) and overdue. */
export const TaskRow: React.FC<TaskRowProps> = React.memo(({ task, onPress, timeZone, queued = null, selected = false }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const urgent = task.Priority >= DepartmentTaskPriority.High;
  const due = formatTaskDue(task.DueOn, timeZone, i18n.language);
  const owner = taskOwnerLabel(task);
  const details = [task.DisplayNumber, t(taskPriorityKey(task.Priority)), owner, due ? t('tasks.due', { date: due }) : ''].filter((part) => !!part);

  return (
    <Pressable
      onPress={() => onPress(task)}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={[task.Title, t(taskStateKey(task.State)), ...details, task.Overdue ? t('tasks.overdue') : ''].filter(Boolean).join(', ')}
      testID={`task-row-${task.Id}`}
      className={selected ? 'mb-2 min-h-[44px] rounded-xl border border-primary-500 bg-background-0 p-3' : 'mb-2 min-h-[44px] rounded-xl border border-outline-200 bg-background-0 p-3'}
    >
      <HStack className="items-center" space="sm">
        <VStack className="flex-1" space="xs">
          <HStack className="items-center" space="sm">
            <Text className="flex-1 font-semibold text-typography-900" numberOfLines={2}>
              {task.Title}
            </Text>
            <Badge action={taskStateAction(task.State)} size="sm">
              <BadgeText>{t(taskStateKey(task.State))}</BadgeText>
            </Badge>
          </HStack>
          <HStack className="flex-wrap items-center" space="xs">
            {urgent ? (
              <View testID={`task-urgent-${task.Id}`}>
                <TriangleAlert size={14} color={task.Priority >= DepartmentTaskPriority.Urgent ? colors.error : colors.warning} />
              </View>
            ) : null}
            <Text size="sm" className="flex-1 text-typography-600">
              {details.join(' · ')}
            </Text>
          </HStack>
          {task.Overdue || task.OwnerInactive || task.AwaitingVerification || queued ? (
            <HStack className="flex-wrap" space="xs">
              {task.Overdue ? (
                <Badge action="error" size="sm" testID={`task-overdue-${task.Id}`}>
                  <BadgeText>{t('tasks.overdue')}</BadgeText>
                </Badge>
              ) : null}
              {task.OwnerInactive ? (
                <Badge action="warning" size="sm">
                  <BadgeText>{t('tasks.needs_owner')}</BadgeText>
                </Badge>
              ) : null}
              {task.AwaitingVerification ? (
                <Badge action="info" size="sm">
                  <BadgeText>{t('tasks.awaiting_verification')}</BadgeText>
                </Badge>
              ) : null}
              {queued ? (
                <Badge action={queued === 'rejected' ? 'error' : 'warning'} size="sm" testID={`task-queued-${task.Id}`}>
                  <BadgeText>{queued === 'rejected' ? t('tasks.not_sent') : t('tasks.waiting_to_send')}</BadgeText>
                </Badge>
              ) : null}
            </HStack>
          ) : null}
        </VStack>
        <View>
          <ChevronRight size={18} color={colors.icon} />
        </View>
      </HStack>
    </Pressable>
  );
});

TaskRow.displayName = 'TaskRow';
