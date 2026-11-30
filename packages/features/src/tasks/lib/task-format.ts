import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import type { DataError, QueuedTaskWrite, TaskBoardFilter, TaskOfflineStep, TaskOnlineStep } from '@resgrid/data';
import { DepartmentTaskAudienceKind, type DepartmentTaskPermissions, DepartmentTaskPriority, DepartmentTaskState, type DepartmentTaskSummary } from '@resgrid/models';

// Pure helpers for the Tasks screens: labels by value, refusal codes, due dates in the department's zone, the board's row
// filters and which actions the server's `Can` flags offer. Nothing here decides what a member may do: the flags do.

/** A state's translation suffix (an unknown value reads as Open). */
const stateName = (state: number): string => {
  switch (state) {
    case DepartmentTaskState.InProgress:
      return 'in_progress';
    case DepartmentTaskState.Blocked:
      return 'blocked';
    case DepartmentTaskState.Done:
      return 'done';
    case DepartmentTaskState.Verified:
      return 'verified';
    case DepartmentTaskState.Cancelled:
      return 'cancelled';
    default:
      return 'open';
  }
};

/** A priority's translation suffix (an unknown value reads as Normal). */
const priorityName = (priority: number): string => {
  switch (priority) {
    case DepartmentTaskPriority.Low:
      return 'low';
    case DepartmentTaskPriority.High:
      return 'high';
    case DepartmentTaskPriority.Urgent:
      return 'urgent';
    default:
      return 'normal';
  }
};

export const TASK_PRIORITIES: readonly number[] = [DepartmentTaskPriority.Low, DepartmentTaskPriority.Normal, DepartmentTaskPriority.High, DepartmentTaskPriority.Urgent];

export const taskStateKey = (state: number): string => `tasks.state.${stateName(state)}`;

export const taskPriorityKey = (priority: number): string => `tasks.priority.${priorityName(priority)}`;

/** Badge colour of a state: work to do, stuck, finished. */
export const taskStateAction = (state: number): 'info' | 'warning' | 'success' | 'muted' => {
  if (state === DepartmentTaskState.Blocked) return 'warning';

  if (state === DepartmentTaskState.Done || state === DepartmentTaskState.Verified) return 'success';

  return state === DepartmentTaskState.Cancelled ? 'muted' : 'info';
};

export const isOpenTaskState = (state: number): boolean => state === DepartmentTaskState.Open || state === DepartmentTaskState.InProgress || state === DepartmentTaskState.Blocked;

/** A due instant (UTC on the wire, sometimes without "Z") in the department's zone; '' when absent or unreadable. */
export const formatTaskDue = (value: string | null | undefined, zoneId: string | null, locale?: string): string =>
  value ? formatUtcInDepartmentTime(value, zoneId, { dateStyle: 'medium', timeStyle: 'short' }, locale) : '';

/** Who the task is for, as the list shows it: the claimer of a shared task, else the audience's label. */
export const taskOwnerLabel = (task: Pick<DepartmentTaskSummary, 'AudienceKind' | 'AudienceLabel' | 'ClaimedByName'>): string =>
  task.AudienceKind !== DepartmentTaskAudienceKind.Person && task.ClaimedByName ? task.ClaimedByName : (task.AudienceLabel ?? '');

const KNOWN_ERROR_CODES = new Set([
  'Conflict',
  'InvalidTransition',
  'NotInAudience',
  'NoteRequired',
  'SeparationOfDuties',
  'SeatRequired',
  'PermissionRequired',
  'WorkforceProRequired',
  'TasksUnavailable',
  'TaskNotFound',
  'ProtectedDataRequired',
  'CategoryNotFound',
  'AudienceNotFound',
  'AudienceNotSupported',
  'TextTooLong',
  'InvalidInput',
  'InvalidFile',
  'PhotoRequired',
  'SignatureRequired',
  'FileNotFound',
  'photo_denied',
  'offline',
  'retry',
]);

/** A refusal as one of Core's stable codes (`department_task_<Code>`), or `offline` / `retry`. */
export const taskErrorCode = (error: DataError | null | undefined): string => {
  if (!error) return 'retry';

  if (error.code === 'network' || error.code === 'timeout') return 'offline';

  if (error.problemType === 'protected_data_required') return 'ProtectedDataRequired';
  const fromType = error.problemType?.startsWith('department_task_') ? error.problemType.slice('department_task_'.length) : null;

  if (fromType && KNOWN_ERROR_CODES.has(fromType)) return fromType;

  if (error.status === 402) return 'WorkforceProRequired';

  if (error.status === 409) return 'Conflict';

  return 'retry';
};

export const taskErrorKey = (code: string): string => `tasks.errors.${KNOWN_ERROR_CODES.has(code) ? code : 'retry'}`;

/** The board's narrowing of the rows a filter loaded (the board query cannot ask for these). */
export const filterBoardRows = (rows: readonly DepartmentTaskSummary[], filter: TaskBoardFilter): DepartmentTaskSummary[] => {
  if (filter === 'needsOwner') return rows.filter((row) => row.OwnerInactive);

  if (filter === 'awaitingVerification') return rows.filter((row) => row.AwaitingVerification);

  return [...rows];
};

export const BOARD_FILTERS: readonly TaskBoardFilter[] = ['open', 'overdue', 'blocked', 'needsOwner', 'awaitingVerification'];

export type TaskActionKey = TaskOfflineStep | TaskOnlineStep;

export interface TaskActionSpec {
  key: TaskActionKey;
  /** The `Can` flag that offers it. */
  flag: keyof DepartmentTaskPermissions;
  /** Asks for a note first: `required` must have one. */
  note: 'none' | 'optional' | 'required';
  /** Goes through the outbox (works offline). */
  offline: boolean;
  tone: 'primary' | 'positive' | 'secondary' | 'negative';
}

/** Every step, in the order the buttons show. */
export const TASK_ACTIONS: readonly TaskActionSpec[] = [
  { key: 'claim', flag: 'CanClaim', note: 'none', offline: true, tone: 'primary' },
  { key: 'start', flag: 'CanStart', note: 'none', offline: true, tone: 'primary' },
  { key: 'complete', flag: 'CanComplete', note: 'optional', offline: true, tone: 'positive' },
  { key: 'unblock', flag: 'CanUnblock', note: 'none', offline: false, tone: 'primary' },
  { key: 'block', flag: 'CanBlock', note: 'optional', offline: true, tone: 'secondary' },
  { key: 'verify', flag: 'CanVerify', note: 'none', offline: false, tone: 'positive' },
  { key: 'return', flag: 'CanReturn', note: 'required', offline: false, tone: 'secondary' },
  { key: 'release', flag: 'CanRelease', note: 'none', offline: false, tone: 'secondary' },
  { key: 'reopen', flag: 'CanReopen', note: 'optional', offline: false, tone: 'secondary' },
  { key: 'cancel', flag: 'CanCancel', note: 'optional', offline: false, tone: 'negative' },
];

/** The actions the server's flags offer now; a category that requires a completion note makes Complete's note required. */
export const availableTaskActions = (can: DepartmentTaskPermissions | null | undefined, completionNoteRequired = false): TaskActionSpec[] =>
  can ? TASK_ACTIONS.flatMap((action) => (can[action.flag] !== true ? [] : [action.key === 'complete' && completionNoteRequired ? { ...action, note: 'required' as const } : action])) : [];

/** The "waiting to send" / "not sent" line for a task's queued writes (refused wins). */
export const queuedStateOf = (markers: readonly QueuedTaskWrite[]): 'queued' | 'rejected' | null => {
  if (markers.length === 0) return null;

  return markers.some((marker) => marker.state === 'rejected') ? 'rejected' : 'queued';
};

/** A route parameter as a task id (first value, trimmed), or null. */
export const firstParam = (value: string | string[] | null | undefined): string | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  return raw === '' || raw === 'undefined' || raw === 'null' ? null : raw;
};
