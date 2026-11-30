// @resgrid/features/tasks — Workforce Pro Tasks on the phone and tablet (shifts plan §11.4 SM10a; Workforce.Pro + Workforce.Tasks,
// rights TasksOffered). My tasks (mine, my audiences, created by me, record work), a task with the steps its `Can` flags offer,
// New task (self by default; others for a seated manager) and the supervisor board. Claim, start, block, complete, comment and
// create go through the outbox (offline-capable); the other steps are online. Route files:
//   export { MyTasksScreen as default } from '@resgrid/features/tasks';
// Re-exported through one statement.
import { TaskActions, type TaskActionsProps } from './components/task-actions';
import { TaskChoiceChips, type TaskChoiceChipsProps, type TaskChoiceOption } from './components/task-choice-chips';
import { TaskDetailPanel, type TaskDetailPanelProps } from './components/task-detail-panel';
import { TaskList, type TaskListProps } from './components/task-list';
import { TaskRow, type TaskRowProps } from './components/task-row';
import { TasksAccessBanner, TasksGate, type TasksGateProps } from './components/tasks-gate';
import { type TasksVisibility, tasksVisibility, type TasksVisibilityInput, useTasksVisibility } from './hooks/use-tasks-visibility';
import {
  availableTaskActions,
  BOARD_FILTERS,
  filterBoardRows,
  formatTaskDue,
  isOpenTaskState,
  queuedStateOf,
  TASK_ACTIONS,
  TASK_PRIORITIES,
  type TaskActionKey,
  type TaskActionSpec,
  taskErrorCode,
  taskErrorKey,
  taskOwnerLabel,
  taskPriorityKey,
  taskStateAction,
  taskStateKey,
} from './lib/task-format';
import { tasksNav } from './nav';
import { readTaskParam, TASK_ROUTE_PATTERNS, taskRoutes } from './routes';
import { default as MyTasksScreen } from './screens/my-tasks';
import { default as NewTaskScreen } from './screens/new-task';
import { default as TaskBoardScreen } from './screens/task-board';
import { default as TaskDetailScreen, type TaskDetailScreenProps } from './screens/task-detail';

export {
  availableTaskActions,
  BOARD_FILTERS,
  filterBoardRows,
  formatTaskDue,
  isOpenTaskState,
  MyTasksScreen,
  NewTaskScreen,
  queuedStateOf,
  readTaskParam,
  TASK_ACTIONS,
  TASK_PRIORITIES,
  TASK_ROUTE_PATTERNS,
  type TaskActionKey,
  TaskActions,
  type TaskActionSpec,
  type TaskActionsProps,
  TaskBoardScreen,
  TaskChoiceChips,
  type TaskChoiceChipsProps,
  type TaskChoiceOption,
  TaskDetailPanel,
  type TaskDetailPanelProps,
  TaskDetailScreen,
  type TaskDetailScreenProps,
  taskErrorCode,
  taskErrorKey,
  TaskList,
  type TaskListProps,
  taskOwnerLabel,
  taskPriorityKey,
  taskRoutes,
  TaskRow,
  type TaskRowProps,
  TasksAccessBanner,
  TasksGate,
  type TasksGateProps,
  tasksNav,
  taskStateAction,
  taskStateKey,
  type TasksVisibility,
  tasksVisibility,
  type TasksVisibilityInput,
  useTasksVisibility,
};
