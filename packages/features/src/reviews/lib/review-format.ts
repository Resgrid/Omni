import { decodeUriComponentOrNull } from '@resgrid/core/utils/route-ids';
import type { DataError } from '@resgrid/data';
import { checklistsRoutes } from '@resgrid/features/checklists/routes';
import { fireWatchRoutes } from '@resgrid/features/fire-watch/routes';
import { shiftRoutes } from '@resgrid/features/shifts/routes';
import { taskRoutes } from '@resgrid/features/tasks/routes';
import { workOrderRoutes } from '@resgrid/features/work-orders/routes';
import { ChecklistReviewActionKind, ChecklistReviewState, type ReviewInboxItem, ReviewInboxLane } from '@resgrid/models';

// Pure helpers for My reviews and a run's review panel: labels by value, refusal codes and where each inbox item opens in this
// app. Nothing here decides what a member may do: the review's Can flags and each module's own screen do.

/** A lane's translation suffix (an unknown lane reads as approval requests: handled on the web). */
const laneName = (lane: number): string => {
  switch (lane) {
    case ReviewInboxLane.ChecklistRuns:
      return 'checklist_runs';
    case ReviewInboxLane.TaskVerification:
      return 'task_verification';
    case ReviewInboxLane.RecordsReviews:
      return 'records_reviews';
    case ReviewInboxLane.WorkOrdersAwaitingClose:
      return 'work_orders_awaiting_close';
    case ReviewInboxLane.TrainingSubmissions:
      return 'training_submissions';
    case ReviewInboxLane.ShiftLogs:
      return 'shift_logs';
    case ReviewInboxLane.TradeApprovals:
      return 'trade_approvals';
    case ReviewInboxLane.FireWatchCloseOuts:
      return 'fire_watch_close_outs';
    default:
      return 'approval_requests';
  }
};

export const reviewLaneKey = (lane: number): string => `reviews.lane.${laneName(lane)}`;

const stateName = (state: number): string => {
  switch (state) {
    case ChecklistReviewState.Acknowledged:
      return 'acknowledged';
    case ChecklistReviewState.Returned:
      return 'returned';
    case ChecklistReviewState.Approved:
      return 'approved';
    default:
      return 'pending';
  }
};

export const reviewStateKey = (state: number): string => `reviews.state.${stateName(state)}`;

export const reviewStateAction = (state: number): 'info' | 'warning' | 'success' => {
  if (state === ChecklistReviewState.Returned) return 'warning';

  return state === ChecklistReviewState.Pending ? 'info' : 'success';
};

const actionName = (kind: number): string => {
  switch (kind) {
    case ChecklistReviewActionKind.Acknowledged:
      return 'acknowledged';
    case ChecklistReviewActionKind.Returned:
      return 'returned';
    case ChecklistReviewActionKind.Approved:
      return 'approved';
    case ChecklistReviewActionKind.Reminded:
      return 'reminded';
    case ChecklistReviewActionKind.Escalated:
      return 'escalated';
    case ChecklistReviewActionKind.CorrectionLinked:
      return 'correction_linked';
    case ChecklistReviewActionKind.Overdue:
      return 'overdue';
    default:
      return 'requested';
  }
};

export const reviewActionKey = (kind: number): string => `reviews.action_kind.${actionName(kind)}`;

const KNOWN_ERROR_CODES = new Set([
  'Conflict',
  'ReviewClosed',
  'ReviewNotReturned',
  'ReviewNotFound',
  'ReviewsUnavailable',
  'WorkforceProRequired',
  'PermissionRequired',
  'SeatRequired',
  'SeparationOfDuties',
  'SubmitterOnly',
  'NoteRequired',
  'SignatureRequired',
  'SignatureUnavailable',
  'SignatureInvalid',
  'ProtectedDataRequired',
  'TooMany',
  'TextTooLong',
  'offline',
  'retry',
]);

/** A refusal as one of Core's stable codes (`department_task_<Code>`, as Tasks), or `offline` / `retry`. */
export const reviewErrorCode = (error: DataError | null | undefined): string => {
  if (!error) return 'retry';

  if (error.code === 'network' || error.code === 'timeout') return 'offline';

  if (error.problemType === 'protected_data_required') return 'ProtectedDataRequired';
  const fromType = error.problemType?.startsWith('department_task_') ? error.problemType.slice('department_task_'.length) : null;

  if (fromType && KNOWN_ERROR_CODES.has(fromType)) return fromType;

  if (error.status === 402) return 'WorkforceProRequired';

  if (error.status === 409) return 'Conflict';

  return 'retry';
};

export const reviewErrorKey = (code: string): string => `reviews.errors.${KNOWN_ERROR_CODES.has(code) ? code : 'retry'}`;

const COMPLETION_PATH = /\/Checklists\/CompletionDetail\/([^/?#]+)/i;

/** The completion id of a checklist-run inbox item (its id is the review's; the run is in its web path). */
export const completionIdOf = (item: Pick<ReviewInboxItem, 'Path'>): string | null => {
  const match = item.Path ? COMPLETION_PATH.exec(item.Path) : null;

  // A malformed escape in a server path makes the item unopenable here, never breaks the screen.
  return match?.[1] ? decodeUriComponentOrNull(match[1]) : null;
};

/** What this app has of each module an inbox lane links to (the variant's routes). */
export interface ReviewTargets {
  checklists: boolean;
  tasks: boolean;
  workOrders: boolean;
  shifts: boolean;
  fireWatch: boolean;
}

/**
 * Where an inbox item opens in this app: the module's own screen when the app has it, else null (it is handled on the web:
 * records, training, shift logs, approval requests, or a module this app does not ship).
 */
export const reviewItemRoute = (item: ReviewInboxItem, targets: ReviewTargets): string | null => {
  switch (item.Lane) {
    case ReviewInboxLane.ChecklistRuns: {
      const completionId = completionIdOf(item);

      return targets.checklists && completionId ? checklistsRoutes.openRun(completionId) : null;
    }

    case ReviewInboxLane.TaskVerification:
      return targets.tasks ? taskRoutes.detail(item.Id) : null;
    case ReviewInboxLane.WorkOrdersAwaitingClose:
      return targets.workOrders ? workOrderRoutes.detail(item.Id) : null;
    case ReviewInboxLane.TradeApprovals:
      return targets.shifts ? shiftRoutes.list('approvals') : null;
    case ReviewInboxLane.FireWatchCloseOuts:
      return targets.fireWatch ? fireWatchRoutes.watch(item.Id) : null;
    default:
      return null;
  }
};

/** The checklist reviews a batch may acknowledge: clean runs only (Core skips any with a failed item). */
export const batchableReviewIds = (items: readonly ReviewInboxItem[]): string[] => items.flatMap((item) => (item.Lane === ReviewInboxLane.ChecklistRuns && item.FailedItemCount === 0 ? [item.Id] : []));
