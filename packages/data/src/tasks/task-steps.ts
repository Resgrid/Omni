import { parseUtcMs } from '@resgrid/core/utils/dates';
import { type DepartmentTaskDetail, DepartmentTaskEventKind, type DepartmentTaskPermissions, DepartmentTaskState, type DepartmentTaskSummary } from '@resgrid/models';

/**
 * The task steps a member can take offline (shifts plan §11.4 Omni): they go through the outbox, ordered per task, each at the
 * revision the member last saw. Every other step (release, unblock, verify, return, cancel, reopen, reassign, edit) is online.
 */
export type TaskOfflineStep = 'claim' | 'start' | 'block' | 'complete';

/** The online-only steps (each a POST with the revision read, answered with the summary). */
export type TaskOnlineStep = 'release' | 'unblock' | 'verify' | 'return' | 'cancel' | 'reopen';

export type TaskStep = TaskOfflineStep | TaskOnlineStep;

export const TASK_OFFLINE_STEPS: readonly TaskOfflineStep[] = ['claim', 'start', 'block', 'complete'];

/** A queued step: the task, the step, the revision the member acted on and the note (block reason, completion note). */
export interface TaskStepPayload {
  taskId: string;
  step: TaskOfflineStep;
  revision: number;
  note?: string | null;
}

export interface TaskCommentPayload {
  taskId: string;
  note: string;
}

/**
 * How far the server's clock may run behind the device's when matching a replayed write against the timeline (a step applied by
 * an earlier attempt is stamped after the member queued it, give or take the clocks).
 */
export const TASK_REPLAY_CLOCK_SKEW_MS = 5 * 60_000;

const TARGET_STATE: Record<TaskOfflineStep, number> = {
  claim: DepartmentTaskState.InProgress,
  start: DepartmentTaskState.InProgress,
  block: DepartmentTaskState.Blocked,
  complete: DepartmentTaskState.Done,
};

/** The timeline kinds a step writes (an unclaimed shared task's Start is recorded as Claimed). */
const STEP_EVENT_KINDS: Record<TaskOfflineStep, readonly number[]> = {
  claim: [DepartmentTaskEventKind.Claimed],
  start: [DepartmentTaskEventKind.Started, DepartmentTaskEventKind.Claimed],
  block: [DepartmentTaskEventKind.Blocked],
  complete: [DepartmentTaskEventKind.Completed],
};

export const NO_TASK_PERMISSIONS: DepartmentTaskPermissions = {
  CanClaim: false,
  CanRelease: false,
  CanStart: false,
  CanBlock: false,
  CanUnblock: false,
  CanComplete: false,
  CanVerify: false,
  CanReturn: false,
  CanCancel: false,
  CanReopen: false,
  CanReassign: false,
  CanEdit: false,
  CanComment: false,
};

/** The row as the server will hold it once the step lands: its state, owner and the next revision (every step bumps it by one). */
export function summaryAfterStep(summary: DepartmentTaskSummary, step: TaskOfflineStep, userId: string, displayName?: string | null): DepartmentTaskSummary {
  const next: DepartmentTaskSummary = { ...summary, State: TARGET_STATE[step], Revision: summary.Revision + 1 };

  if (step === 'claim' || (step === 'start' && !summary.ClaimedByUserId)) {
    next.ClaimedByUserId = userId;
    next.ClaimedByName = displayName ?? summary.ClaimedByName ?? null;
  }

  if (step === 'complete') next.Overdue = false;

  return next;
}

/**
 * What the member may still do while a step waits to be sent: only what the server's flags allowed before it and the new state
 * still allows (working an Open task in progress keeps Block and Complete; a blocked or finished task keeps comments only). The
 * server's own flags replace these as soon as it answers.
 */
export function permissionsAfterStep(can: DepartmentTaskPermissions, step: TaskOfflineStep): DepartmentTaskPermissions {
  const working = step === 'claim' || step === 'start';

  return { ...NO_TASK_PERMISSIONS, CanBlock: working ? can.CanBlock : false, CanComplete: working ? can.CanComplete : false, CanComment: can.CanComment };
}

const onOrAfter = (on: string, since: number): boolean => (parseUtcMs(on) ?? 0) >= since;

/**
 * Whether a step refused with 409 had already been applied by an earlier attempt of the same write (the answer was lost): the
 * revision moved past the one it was sent at, and the timeline holds the step by this member since it was queued. A resend is
 * then acknowledged, not dead-lettered.
 */
export function stepAlreadyApplied(detail: DepartmentTaskDetail, payload: TaskStepPayload, userId: string, queuedAt: number): boolean {
  if (detail.Task.Revision <= payload.revision) return false;
  const kinds = STEP_EVENT_KINDS[payload.step];
  const since = queuedAt - TASK_REPLAY_CLOCK_SKEW_MS;

  return (detail.Timeline ?? []).some((entry) => kinds.includes(entry.Kind) && entry.ActorUserId === userId && onOrAfter(entry.On, since));
}

/**
 * Whether a comment was already posted by an earlier attempt (comments never move the revision, so the timeline is the only
 * witness): a Commented entry by this member since it was queued, with the same text when the text is readable.
 */
export function commentAlreadyPosted(detail: DepartmentTaskDetail, payload: TaskCommentPayload, userId: string, queuedAt: number): boolean {
  const since = queuedAt - TASK_REPLAY_CLOCK_SKEW_MS;
  const text = payload.note.trim();

  return (detail.Timeline ?? []).some(
    (entry) => entry.Kind === DepartmentTaskEventKind.Commented && entry.ActorUserId === userId && onOrAfter(entry.On, since) && (entry.NoteRedacted || (entry.Note ?? '').trim() === text)
  );
}

/**
 * The detail without its private text (description, notes, timeline notes): what may be written to the device. Free text about
 * people never reaches plain storage, revealed through ADP or not; the screen reads it again when it opens.
 */
export function withoutPrivateText(detail: DepartmentTaskDetail): DepartmentTaskDetail {
  return {
    ...detail,
    Description: null,
    CompletionNote: null,
    BlockReason: null,
    CancelNote: null,
    Timeline: (detail.Timeline ?? []).map((entry) => (entry.Note ? { ...entry, Note: null } : entry)),
  };
}
