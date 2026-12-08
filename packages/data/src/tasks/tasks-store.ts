import {
  attachTaskFile,
  blockTask,
  cancelTask,
  claimTask,
  commentOnTask,
  completeTask,
  completeTaskWithFile,
  createTask as createTaskRequest,
  editTask,
  getMyTasks,
  getTask,
  getTaskBoard,
  getTaskBoardCounts,
  getTaskCategories,
  getTaskCrews,
  getTaskFileImage,
  getTaskRecordWork,
  getTasksAccess,
  reassignTask,
  releaseTask,
  reopenTask,
  returnTask,
  startTask,
  unblockTask,
  verifyTask,
} from '@resgrid/api';
import {
  DepartmentTaskAudienceKind,
  type DepartmentTaskBoardCounts,
  type DepartmentTaskCategory,
  type DepartmentTaskCrewChoice,
  type DepartmentTaskDetail,
  DepartmentTaskLane,
  type DepartmentTaskModuleAccess,
  type DepartmentTaskPage,
  type DepartmentTaskPermissions,
  type DepartmentTaskQuery,
  type DepartmentTaskRecordWorkItem,
  DepartmentTaskState,
  type DepartmentTaskSummary,
  type TaskCommandInput,
  type TaskCreateInput,
  type TaskEditInput,
  type TasksApiResult,
} from '@resgrid/models';
import { type OutboxEvent, ProtectedPayloadError } from '@resgrid/offline';
import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { type BoundedCache, retainNewest, withCachedImage, withNewest } from '../core/bounded-cache';
import { assertV4Success, unwrapItem, unwrapList } from '../core/envelope';
import { type DataError, SessionChangedError, toDataError } from '../core/errors';
import { multipartWithFile } from '../core/multipart';
import { defineDataHandler, submitWrite, type WriteResult } from '../core/outbox';
import { dataPersistOptions, registerPersistedStore } from '../core/persist';
import { registerQueuedMarkerSource, withoutMarkers } from '../core/queued-markers';
import { registerDataStoreReset } from '../core/reset';
import { dataNow, generateDataId, getDataApiContext, getDataSessionScope, isDataSessionScope } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';
import type { UploadFile } from '../core/upload-file';
import {
  commentAlreadyPosted,
  permissionsAfterStep,
  stepAlreadyApplied,
  summaryAfterStep,
  type TaskCommentPayload,
  type TaskOfflineStep,
  type TaskOnlineStep,
  type TaskStepPayload,
  withoutPrivateText,
} from './task-steps';

export const TASK_CREATE_EVENT = 'tasks.create';
export const TASK_STEP_EVENT = 'tasks.step';
export const TASK_COMMENT_EVENT = 'tasks.comment';

/** Steps and comments on one task replay in the order they were taken (each step at the revision its predecessor produces). */
export const taskOrderKey = (taskId: string): string => `task:${taskId}`;

/** Rows per page (Core caps a page at 100). */
export const TASKS_PAGE_SIZE = 50;

/** Task details kept besides the listed ones (most recently read first). */
export const TASK_DETAILS_MAX = 30;

/** The three My tasks lanes (`GetMyTasks?lane=`) and the supervisor board. */
export type TaskLaneKey = 'mine' | 'audiences' | 'created';

export type TaskListKey = TaskLaneKey | 'board';

const LANE_NUMBER: Record<TaskLaneKey, number> = { mine: DepartmentTaskLane.Mine, audiences: DepartmentTaskLane.MyAudiences, created: DepartmentTaskLane.CreatedByMe };

/** The board's drill-through (a tile, or all open work plus Done awaiting verification). */
export type TaskBoardFilter = 'all' | 'open' | 'overdue' | 'blocked' | 'needsOwner' | 'awaitingVerification';

/** The board query for a filter; needs-an-owner and awaiting-verification are narrowed further on the rows (`OwnerInactive`, `AwaitingVerification`). */
export const boardQueryFor = (filter: TaskBoardFilter): DepartmentTaskQuery => {
  switch (filter) {
    case 'open':
    case 'needsOwner':
      return { states: [DepartmentTaskState.Open, DepartmentTaskState.InProgress, DepartmentTaskState.Blocked] };
    case 'overdue':
      return { overdueOnly: true };
    case 'blocked':
      return { states: [DepartmentTaskState.Blocked] };
    case 'awaitingVerification':
      return { states: [DepartmentTaskState.Done] };
    default:
      return {};
  }
};

/** Whether the module can be used here: unknown until GetAccess (or a list) answers once. */
export type TasksAvailability = 'unknown' | 'available' | 'unavailable';

/**
 * The module is off for the department: GetAccess says not offered, or a list answers 404 TasksUnavailable. A missing task is
 * 404 TaskNotFound, which says nothing about the module.
 */
export const isTasksUnavailable = (error: DataError | null | undefined): boolean => error?.status === 404 && (error.problemType === undefined || error.problemType === 'department_task_TasksUnavailable');

/** 402 WorkforceProRequired: the add-on lapsed, the module is read only. */
export const isTasksReadOnlyError = (error: DataError | null | undefined): boolean => error?.status === 402;

export interface TaskListState {
  items: DepartmentTaskSummary[];
  total: number;
  /** Rows loaded so far (the next page's skip). */
  skip: number;
  hasMore: boolean;
  /** A page was loaded this session (lists are persisted for offline reading; this says whether they are current). */
  loaded: boolean;
}

/** A write on the device the server has not acknowledged (no private text: notes stay in memory). */
export interface QueuedTaskWrite {
  /** = outbox event id (= RequestId for a create). */
  id: string;
  kind: 'create' | 'step' | 'comment';
  taskId: string | null;
  step?: TaskOfflineStep;
  /** A create's title (operational metadata, like the list rows). */
  title?: string;
  /** The row before an optimistic step, restored when the step is refused. */
  previous?: DepartmentTaskSummary;
  /** The server's action flags the optimistic step replaced, restored with the row. */
  previousCan?: DepartmentTaskPermissions;
  /**
   * Set when the step this one was taken on top of was refused: `previous` is then that step's optimistic row, which the server
   * never held, so a refusal of this one puts back this row and these flags (the last server copy) instead.
   */
  restoreTo?: DepartmentTaskSummary;
  /** The waiting step whose optimistic row this step was taken on; none when it was taken on a server copy. */
  parentId?: string;
  restoreCan?: DepartmentTaskPermissions;
  createdAt: number;
  state: 'queued' | 'rejected';
}

/** A cached copy of a task's row: its detail, or its row in one of the lists. */
export type TaskCopy = 'detail' | TaskListKey;

type TasksSlice = 'access' | 'mine' | 'audiences' | 'created' | 'board' | 'counts' | 'detail' | 'categories' | 'recordWork' | 'crews' | 'image';

/** A photo or PDF to send (SM10b): a local file (sent as a Blob on web, as its descriptor on native). */
export type TaskFileUpload = UploadFile;

/** A multipart body of string fields and one file part named `File` (Core's form field). */
const multipart = (fields: Record<string, string | null | undefined>, file: TaskFileUpload): Promise<FormData> => multipartWithFile(fields, 'File', file);

/** Uploads wait longer than a read (a 10 MB photo on a slow link). */
export const TASK_UPLOAD_TIMEOUT_MS = 60_000;

interface TasksData extends SliceMeta<TasksSlice> {
  availability: TasksAvailability;
  access: DepartmentTaskModuleAccess | null;
  lists: Record<TaskListKey, TaskListState>;
  boardFilter: TaskBoardFilter;
  counts: DepartmentTaskBoardCounts | null;
  detailsById: Record<string, DepartmentTaskDetail>;
  /** The detail ids, oldest read first (the record's own key order is not the read order). */
  detailOrder: string[];
  categories: DepartmentTaskCategory[];
  recordWork: DepartmentTaskRecordWorkItem[];
  /** The SM3 crews a new task can be for (memory only: read when the form opens, never persisted). */
  crews: DepartmentTaskCrewChoice[];
  queued: Record<string, QueuedTaskWrite>;
  /** Comments waiting to send, by event id (memory only: private text never reaches plain storage). */
  pendingComments: Record<string, TaskCommentPayload>;
  /** Task photos as `data:` URIs, memory only (never persisted or written to a shared cache), the newest within a budget. */
  imagesById: Record<string, string>;
  /** The photo ids, oldest first (memory only, like the photos). */
  imageOrder: string[];
  /**
   * Which queued step's optimistic row each cached copy of a task shows (task id, then copy, to event id): only that step's
   * refusal puts its row back, and only in those copies, never over a server copy read since (at the same revision or not) or a
   * later step's row. A board read leaves My tasks and the detail as they were, so it changes only the board's copy.
   */
  projectedBy: Record<string, Partial<Record<TaskCopy, string>>>;
  actionError: DataError | null;
}

export interface TaskCreateOptions {
  /** The form's request id: a resubmitted form (double tap, retry after a failure) is the same task. Generated when absent. */
  requestId?: string;
}

export interface TasksState extends TasksData {
  fetchAccess: (options?: FetchOptions) => Promise<DepartmentTaskModuleAccess | null>;
  fetchLane: (lane: TaskLaneKey, options?: FetchOptions) => Promise<void>;
  fetchMoreLane: (lane: TaskLaneKey) => Promise<void>;
  fetchBoard: (filter?: TaskBoardFilter, options?: FetchOptions) => Promise<void>;
  fetchMoreBoard: () => Promise<void>;
  fetchBoardCounts: (options?: FetchOptions) => Promise<void>;
  fetchTask: (id: string, options?: FetchOptions) => Promise<DepartmentTaskDetail | null>;
  fetchCategories: (options?: FetchOptions) => Promise<void>;
  fetchRecordWork: (options?: FetchOptions) => Promise<void>;
  /** The crews a task can be for (Crew and OnDutyCrew audiences); empty while the rotations bind none. */
  fetchCrews: (options?: FetchOptions) => Promise<void>;
  /** Offline-capable: one outbox entry per RequestId, so a resend is stored once. */
  createTask: (input: Omit<TaskCreateInput, 'RequestId'>, options?: TaskCreateOptions) => Promise<WriteResult>;
  /** Offline-capable steps at the revision last read (claim, start, block with a reason, complete with a note). */
  claim: (taskId: string) => Promise<WriteResult>;
  start: (taskId: string) => Promise<WriteResult>;
  block: (taskId: string, reason?: string | null) => Promise<WriteResult>;
  complete: (taskId: string, note?: string | null) => Promise<WriteResult>;
  /** Offline-capable comment (private text, ordered with the task's steps). */
  comment: (taskId: string, note: string) => Promise<WriteResult>;
  /** Online steps; false with `actionError` set when refused (409 reads the task again). */
  runStep: (taskId: string, step: TaskOnlineStep, note?: string | null) => Promise<boolean>;
  reassign: (taskId: string, audienceKind: number, audienceId: string | null) => Promise<boolean>;
  edit: (input: Omit<TaskEditInput, 'Revision'>) => Promise<boolean>;
  /**
   * Online (SM10b): completes with a photo as `CompleteWithFile` at the revision read (a category that asks for a photo needs it). The
   * server scans the file before anyone can open it, so it is never queued. False with `actionError` set when refused.
   */
  completeWithPhoto: (taskId: string, file: TaskFileUpload, note?: string | null) => Promise<boolean>;
  /** Online (SM10b): attaches a photo or PDF to the task's timeline, then reads the task again. */
  attachFile: (taskId: string, file: TaskFileUpload, note?: string | null) => Promise<boolean>;
  /** A task photo as a `data:` URI (PNG/JPEG ≤ 10 MB), cached in memory; null when it cannot be shown. */
  fetchFileImage: (fileId: string) => Promise<string | null>;
  clearActionError: () => void;
  /** Outbox handlers: the server's row and detail. */
  applySummary: (summary: DepartmentTaskSummary) => void;
  applyDetail: (detail: DepartmentTaskDetail) => void;
  /** Outbox handlers: a queued write's marker (null clears it). */
  setQueued: (id: string, marker: QueuedTaskWrite | null) => void;
  /** Outbox handler: the optimistic row of a queued step. */
  applyOptimisticStep: (eventId: string, payload: TaskStepPayload, createdAt: number) => void;
  /** Outbox handler: a refused step puts the row back as it was. */
  revertStep: (eventId: string) => void;
}

const TASK_LIST_KEYS: readonly TaskListKey[] = ['mine', 'audiences', 'created', 'board'];

const emptyList = (): TaskListState => ({ items: [], total: 0, skip: 0, hasMore: false, loaded: false });

const emptyLists = (): Record<TaskListKey, TaskListState> => ({ mine: emptyList(), audiences: emptyList(), created: emptyList(), board: emptyList() });

const initialData = (): TasksData => ({
  ...emptySliceMeta<TasksSlice>(),
  availability: 'unknown',
  access: null,
  lists: emptyLists(),
  boardFilter: 'all',
  counts: null,
  detailsById: {},
  detailOrder: [],
  categories: [],
  recordWork: [],
  crews: [],
  queued: {},
  pendingComments: {},
  imagesById: {},
  imageOrder: [],
  projectedBy: {},
  actionError: null,
});

const emptyPage = (): DepartmentTaskPage => ({ Items: [], Total: 0, Skip: 0, Take: TASKS_PAGE_SIZE });

/**
 * A page merged into the list. The next page starts after every row the server sent (`skip` counts rows read, not rows kept):
 * a row the list already holds (the list moved on the server between pages) still moves the offset on.
 */
const pageToList = (page: DepartmentTaskPage, previous: TaskListState | null): TaskListState => {
  const known = new Set((previous?.items ?? []).map((item) => item.Id));
  const rows = page.Items ?? [];
  const items = [...(previous?.items ?? []), ...rows.filter((item) => !known.has(item.Id))];
  const total = page.Total ?? items.length;

  return { items, total, skip: (previous?.skip ?? 0) + rows.length, hasMore: items.length < total && rows.length > 0, loaded: true };
};

const TASK_COPIES: readonly TaskCopy[] = ['detail', ...TASK_LIST_KEYS];

/** The lists holding a row for this task. */
const listsHolding = (lists: Record<TaskListKey, TaskListState>, taskId: string): TaskListKey[] => TASK_LIST_KEYS.filter((key) => lists[key].items.some((item) => item.Id === taskId));

/** The projection record with these copies of a task shown as `owner`'s optimistic row (null: a server copy). */
const withProjection = (projectedBy: TasksData['projectedBy'], taskId: string, copies: readonly TaskCopy[], owner: string | null): TasksData['projectedBy'] => {
  const current = projectedBy[taskId] ?? {};

  if (copies.every((copy) => (current[copy] ?? null) === owner)) return projectedBy;

  const next = Object.fromEntries(
    TASK_COPIES.flatMap((copy) => {
      const copyOwner = copies.includes(copy) ? owner : (current[copy] ?? null);

      return copyOwner ? [[copy, copyOwner]] : [];
    })
  );

  return Object.keys(next).length === 0 ? withoutMarkers(projectedBy, [taskId]) : { ...projectedBy, [taskId]: next };
};

/** These lists' copies of a row (every list when none are named) brought up to date with a newer one. */
const withRow = (lists: Record<TaskListKey, TaskListState>, row: DepartmentTaskSummary, keys: readonly TaskListKey[] = TASK_LIST_KEYS): Record<TaskListKey, TaskListState> => {
  const next = { ...lists };

  for (const key of keys) {
    const list = next[key];

    if (list.items.some((item) => item.Id === row.Id)) next[key] = { ...list, items: list.items.map((item) => (item.Id === row.Id ? row : item)) };
  }

  return next;
};

/**
 * The newest copy of a task's row this device holds: the highest revision among the detail and the lists (a lane read after the
 * detail can be newer), the detail on a tie. An optimistic row carries its predicted revision, so it wins over the copy it replaced.
 */
const rowOf = (state: Pick<TasksData, 'detailsById' | 'lists'>, taskId: string): DepartmentTaskSummary | null => newestCopyOf(state, taskId)?.row ?? null;

/** A cached row and the copy it is in. */
interface TaskRowCopy {
  row: DepartmentTaskSummary;
  copy: TaskCopy;
}

/** `rowOf` with the copy the row was found in (what an optimistic step was taken on). */
function newestCopyOf(state: Pick<TasksData, 'detailsById' | 'lists'>, taskId: string): TaskRowCopy | null {
  const detail = state.detailsById[taskId]?.Task;
  let newest: TaskRowCopy | null = detail ? { row: detail, copy: 'detail' } : null;

  for (const key of TASK_LIST_KEYS) {
    const row = state.lists[key].items.find((item) => item.Id === taskId);

    if (row && (!newest || row.Revision > newest.row.Revision)) newest = { row, copy: key };
  }

  return newest;
}

/** A server row with the steps still waiting in the outbox applied on top. */
interface RowWithWaitingSteps {
  row: DepartmentTaskSummary;
  /** The waiting steps applied, oldest first. */
  steps: TaskOfflineStep[];
  /** The queued step whose optimistic row this is (the last one applied); null when it is the server's copy. */
  owner: string | null;
}

/** Steps of a task waiting in the outbox (not refused), oldest first. */
const waitingSteps = (queued: Record<string, QueuedTaskWrite>, taskId: string): QueuedTaskWrite[] =>
  Object.values(queued)
    .filter((marker) => marker.kind === 'step' && marker.taskId === taskId && marker.state === 'queued')
    .sort((a, b) => a.createdAt - b.createdAt);

/**
 * A server copy read while steps wait in the outbox: each waiting step taken at the copy's revision is applied on top again, so
 * the screen keeps showing it and the member's next step is taken at the revision the waiting ones will produce.
 */
const withWaitingSteps = (row: DepartmentTaskSummary, queued: Record<string, QueuedTaskWrite>): RowWithWaitingSteps => {
  const scope = getDataSessionScope();
  const steps: TaskOfflineStep[] = [];
  let current = row;
  let owner: string | null = null;

  for (const marker of waitingSteps(queued, row.Id)) {
    if (!marker.step || marker.previous?.Revision !== current.Revision) continue;
    current = summaryAfterStep(current, marker.step, scope?.userId ?? '', scope?.displayName);
    steps.push(marker.step);
    owner = marker.id;
  }

  return { row: current, steps, owner };
};

/** A server detail with the waiting steps applied on top, and the step whose optimistic row it shows. */
interface DetailWithWaitingSteps {
  detail: DepartmentTaskDetail;
  owner: string | null;
}

const detailWithWaitingSteps = (detail: DepartmentTaskDetail, queued: Record<string, QueuedTaskWrite>): DetailWithWaitingSteps => {
  const { row, steps, owner } = withWaitingSteps(detail.Task, queued);

  return { detail: steps.length === 0 ? detail : { ...detail, Task: row, Can: steps.reduce((can, step) => permissionsAfterStep(can, step), detail.Can) }, owner };
};

const listedIds = (state: Pick<TasksData, 'lists'>): Set<string> => new Set(Object.values(state.lists).flatMap((list) => list.items.map((item) => item.Id)));

/** Details with this one as the newest, cut to the cap: listed tasks stay, and the newest others up to the cap. */
const retainDetails = (details: BoundedCache<DepartmentTaskDetail>, detail: DepartmentTaskDetail, keep: ReadonlySet<string>): BoundedCache<DepartmentTaskDetail> =>
  retainNewest(withNewest(details, detail.Task.Id, detail), keep, TASK_DETAILS_MAX);

/**
 * First pages read per list: a "load more" answer is merged only into the list it was asked for, never into a list a refresh
 * (or a new board filter) replaced while it was out.
 */
const listGenerations: Record<TaskListKey, number> = { mine: 0, audiences: 0, created: 0, board: 0 };

const ONLINE_SENDERS: Record<TaskOnlineStep, typeof releaseTask> = {
  release: releaseTask,
  unblock: unblockTask,
  verify: verifyTask,
  return: returnTask,
  cancel: cancelTask,
  reopen: reopenTask,
};

const OFFLINE_SENDERS: Record<TaskOfflineStep, typeof claimTask> = { claim: claimTask, start: startTask, block: blockTask, complete: completeTask };

/** What the tasks store keeps on the device. */
type PersistedTasks = Pick<TasksData, 'availability' | 'access' | 'lists' | 'boardFilter' | 'counts' | 'detailsById' | 'detailOrder' | 'categories' | 'recordWork' | 'queued' | 'projectedBy' | 'fetchedAt'>;

/** The blob as either version wrote it: v0's `projectedBy` named the queued step whose optimistic row each task showed. */
export type PersistedTasksAnyVersion = Omit<PersistedTasks, 'projectedBy'> & { projectedBy?: Record<string, string | Partial<Record<TaskCopy, string>>> };

/** v0's `projectedBy`: one owner per task, shown everywhere the task was cached. */
const projectedByV0 = z.record(z.string(), z.string());

/** v1's `projectedBy`: an owner per cached copy. */
const projectedByV1 = z.record(z.string(), z.object({ detail: z.string(), mine: z.string(), audiences: z.string(), created: z.string(), board: z.string() }).partial());

const emptyPersistedTasks = (): PersistedTasksAnyVersion => {
  const { pendingComments: _comments, imagesById: _images, imageOrder: _order, actionError: _error, loading: _loading, errors: _errors, ...persisted } = initialData();

  return persisted;
};

let runner: SliceRunner<TasksSlice, TasksState>;

export const useTasksStore = create<TasksState>()(
  persist(
    (set, get) => {
      runner = createSliceRunner<TasksSlice, TasksState>('tasks', set);
      const ctx = () => getDataApiContext();

      const markUnavailable = (error: DataError | null | undefined): void => {
        // The department has no Tasks (any more): nothing it held is shown again; queued writes stay for Pending sync. The answer's
        // time is kept, so offline preparation asks again only once it is old.
        if (isTasksUnavailable(error)) set({ ...initialData(), availability: 'unavailable', queued: get().queued, fetchedAt: { access: dataNow() } });
      };

      const markReadOnly = (error: DataError | null | undefined): void => {
        if (!isTasksReadOnlyError(error)) return;
        const access = get().access;

        set({ access: access ? { ...access, Writable: false, ReadOnly: true, CanManage: false } : access });
      };

      const keepDetail = (detail: DepartmentTaskDetail | null): DepartmentTaskDetail | null => {
        if (!detail?.Task?.Id) return detail;
        const { detail: shown, owner } = detailWithWaitingSteps(detail, get().queued);

        // The detail and every list's copy now show this row.
        set((state) => {
          const details = retainDetails({ entries: state.detailsById, order: state.detailOrder }, shown, listedIds(state));

          return {
            detailsById: details.entries,
            detailOrder: details.order,
            lists: withRow(state.lists, shown.Task),
            projectedBy: withProjection(state.projectedBy, shown.Task.Id, ['detail', ...listsHolding(state.lists, shown.Task.Id)], owner),
          };
        });

        return shown;
      };

      const keepSummary = (summary: DepartmentTaskSummary | null): void => {
        if (!summary?.Id) return;
        set((state) => {
          const { row, steps, owner } = withWaitingSteps(summary, state.queued);
          const detail = state.detailsById[summary.Id];
          const can = detail ? steps.reduce((flags, step) => permissionsAfterStep(flags, step), detail.Can) : null;

          const lists = listsHolding(state.lists, summary.Id);
          const copies: TaskCopy[] = detail ? ['detail', ...lists] : lists;

          return {
            lists: withRow(state.lists, row),
            detailsById: detail && can ? { ...state.detailsById, [summary.Id]: { ...detail, Task: row, Can: can } } : state.detailsById,
            projectedBy: withProjection(state.projectedBy, summary.Id, copies, owner),
          };
        });
      };

      /** Whether a request started in this session generation may still change the store (no sign-out or reset since). */
      const stillCurrent = (generation: number): boolean => generation === runner.generation();

      /** An online write; a stale revision reads the task again, a lapse turns the module read only. */
      const act = async (taskId: string | null, send: () => Promise<TasksApiResult<DepartmentTaskSummary>>): Promise<boolean> => {
        set({ actionError: null });
        // A write that settles after a reset (sign-out, another department) touches nothing the next session holds.
        const generation = runner.generation();

        try {
          const summary = unwrapItem(assertV4Success(await send()));

          if (!stillCurrent(generation)) return false;
          keepSummary(summary);

          if (taskId) void get().fetchTask(taskId, { bypassCache: true });

          return true;
        } catch (cause) {
          if (!stillCurrent(generation)) return false;
          const error = toDataError(cause);

          set({ actionError: error });
          markReadOnly(error);

          if (taskId) void get().fetchTask(taskId, { bypassCache: true });

          return false;
        }
      };

      const fetchList = async (key: TaskListKey, more: boolean, options?: FetchOptions): Promise<void> => {
        const current = get().lists[key];

        if (more && (!current.hasMore || get().loading[key] === true)) return;
        const skip = more ? current.skip : 0;
        const filter = get().boardFilter;
        const query: DepartmentTaskQuery = key === 'board' ? { ...boardQueryFor(filter), skip, take: TASKS_PAGE_SIZE } : { skip, take: TASKS_PAGE_SIZE };
        const listGeneration = listGenerations[key];

        const result = await runner.run(
          key,
          async () => (key === 'board' ? unwrapItem(await getTaskBoard(ctx(), query)) : unwrapItem(await getMyTasks(ctx(), { ...query, lane: LANE_NUMBER[key] }))) ?? emptyPage(),
          (page, state) => {
            // The board's filter changed while this page was read: it belongs to the old list.
            if (key === 'board' && state.boardFilter !== filter) return {};

            // A refresh replaced the list while this next page was out: its rows and total belong to the old list.
            if (more && listGenerations[key] !== listGeneration) return {};

            if (!more) listGenerations[key] += 1;
            const projected = (page.Items ?? []).map((item) => withWaitingSteps(item, state.queued));

            return {
              lists: { ...state.lists, [key]: pageToList({ ...page, Items: projected.map((entry) => entry.row) }, more ? state.lists[key] : null) },
              // Only this list's copies changed: the detail and the other lists keep the row (and the owner) they show.
              projectedBy: projected.reduce((record, entry) => withProjection(record, entry.row.Id, [key], entry.owner), state.projectedBy),
              availability: 'available' as const,
            };
          },
          { flightKey: `${key}:${filter}:${skip}`, raceKey: more ? `${key}-more` : key, trailing: options?.bypassCache === true }
        );

        // A read from before a reset (sign-out, another department) says nothing about this session's module.
        if (!result.ok && !result.stale) markUnavailable(result.error);
      };

      /** Queues a step at the revision last read; the outbox's optimistic apply moves the row on the device at once. */
      const queueStep = async (taskId: string, step: TaskOfflineStep, note?: string | null): Promise<WriteResult> => {
        set({ actionError: null });
        const row = rowOf(get(), taskId);
        const text = note?.trim() ? note.trim() : null;
        const payload: TaskStepPayload = { taskId, step, revision: row?.Revision ?? 0, note: text };

        try {
          return await submitWrite<TaskStepPayload>({ type: TASK_STEP_EVENT, payload, orderKey: taskOrderKey(taskId), protected: text !== null });
        } catch (error) {
          // No payload cipher (web): the note is private text and never written to the device unencrypted, so send online only.
          if (!(error instanceof ProtectedPayloadError)) throw error;
          const sent = await act(taskId, () => OFFLINE_SENDERS[step](ctx(), { TaskId: taskId, Revision: payload.revision, Note: text }));

          return { outcome: sent ? 'sent' : 'rejected', id: generateDataId() };
        }
      };

      return {
        ...initialData(),
        fetchAccess: async (options) => {
          const result = await runner.run(
            'access',
            async () => unwrapItem(await getTasksAccess(ctx())),
            (access) => ({ access, availability: access?.Offered === true ? ('available' as const) : ('unavailable' as const) }),
            { trailing: options?.bypassCache === true }
          );

          // GetAccess never answers 404 while Core has the module: a 404 is a server without Tasks. A read from before a reset
          // (sign-out, another department) says nothing about this session's module.
          if (!result.ok && !result.stale && result.error?.status === 404) markUnavailable({ ...result.error, problemType: undefined });

          return result.ok ? result.value : get().access;
        },
        fetchLane: (lane, options) => fetchList(lane, false, options),
        fetchMoreLane: (lane) => fetchList(lane, true),
        fetchBoard: async (filter, options) => {
          if (filter && filter !== get().boardFilter) set((state) => ({ boardFilter: filter, lists: { ...state.lists, board: emptyList() } }));
          await fetchList('board', false, options);
        },
        fetchMoreBoard: () => fetchList('board', true),
        fetchBoardCounts: async (options) => {
          const result = await runner.run(
            'counts',
            async () => unwrapItem(await getTaskBoardCounts(ctx())),
            (counts) => ({ counts }),
            { trailing: options?.bypassCache === true }
          );

          if (!result.ok && !result.stale) markUnavailable(result.error);
        },
        fetchTask: async (id, options) => {
          const cached = get().detailsById[id];

          if (cached && !options?.bypassCache) return cached;

          const result = await runner.run(
            'detail',
            async () => unwrapItem(await getTask(ctx(), { id })),
            () => ({}),
            // A forced read (after a write, a ping) starts after one already out, which may hold the task as it was.
            { flightKey: `detail:${id}`, raceKey: `detail:${id}`, trailing: options?.bypassCache === true }
          );

          if (result.ok) return keepDetail(result.value);

          if (!result.stale && result.error?.problemType === 'department_task_TasksUnavailable') markUnavailable(result.error);

          return cached ?? null;
        },
        fetchCategories: async () => {
          const result = await runner.run(
            'categories',
            async () => unwrapList(await getTaskCategories(ctx())),
            (categories) => ({ categories })
          );

          if (!result.ok && !result.stale) markUnavailable(result.error);
        },
        fetchRecordWork: async () => {
          const result = await runner.run(
            'recordWork',
            async () => unwrapList(await getTaskRecordWork(ctx())),
            (recordWork) => ({ recordWork })
          );

          if (!result.ok && !result.stale) markUnavailable(result.error);
        },
        fetchCrews: async () => {
          // A failed read leaves the crew choices out of the form; it never marks the module unavailable.
          await runner.run(
            'crews',
            async () => unwrapList(await getTaskCrews(ctx())),
            (crews) => ({ crews })
          );
        },
        createTask: async (input, options) => {
          set({ actionError: null });
          const id = options?.requestId ?? generateDataId();
          const hasPrivateText = !!input.Description?.trim();

          try {
            return await submitWrite<Omit<TaskCreateInput, 'RequestId'>>({ type: TASK_CREATE_EVENT, id, payload: input, protected: hasPrivateText });
          } catch (error) {
            if (!(error instanceof ProtectedPayloadError)) throw error;

            // Web without a payload cipher: the description is private text, so the create goes online only (same RequestId).
            const generation = runner.generation();

            try {
              const created = unwrapItem(assertV4Success(await createTaskRequest(ctx(), { ...input, RequestId: id })));

              if (stillCurrent(generation)) applyCreated(created);

              return { outcome: 'sent', id };
            } catch (cause) {
              if (!stillCurrent(generation)) return { outcome: 'rejected', id };
              const failure = toDataError(cause);

              set({ actionError: failure });
              markReadOnly(failure);

              return { outcome: 'rejected', id };
            }
          }
        },
        claim: (taskId) => queueStep(taskId, 'claim'),
        start: (taskId) => queueStep(taskId, 'start'),
        block: (taskId, reason) => queueStep(taskId, 'block', reason),
        complete: (taskId, note) => queueStep(taskId, 'complete', note),
        comment: async (taskId, note) => {
          set({ actionError: null });
          const payload: TaskCommentPayload = { taskId, note: note.trim() };

          try {
            return await submitWrite<TaskCommentPayload>({ type: TASK_COMMENT_EVENT, payload, orderKey: taskOrderKey(taskId), protected: true });
          } catch (error) {
            if (!(error instanceof ProtectedPayloadError)) throw error;
            const generation = runner.generation();

            try {
              const detail = unwrapItem(assertV4Success(await commentOnTask(ctx(), { TaskId: taskId, Note: payload.note })));

              if (stillCurrent(generation)) keepDetail(detail);

              return { outcome: 'sent', id: generateDataId() };
            } catch (cause) {
              if (!stillCurrent(generation)) return { outcome: 'rejected', id: generateDataId() };
              const failure = toDataError(cause);

              set({ actionError: failure });
              markReadOnly(failure);

              return { outcome: 'rejected', id: generateDataId() };
            }
          }
        },
        runStep: (taskId, step, note) => {
          const revision = rowOf(get(), taskId)?.Revision ?? 0;
          const body: TaskCommandInput = { TaskId: taskId, Revision: revision, Note: note?.trim() ? note.trim() : null };

          return act(taskId, () => ONLINE_SENDERS[step](ctx(), body));
        },
        reassign: (taskId, audienceKind, audienceId) => {
          const revision = rowOf(get(), taskId)?.Revision ?? 0;

          return act(taskId, () => reassignTask(ctx(), { TaskId: taskId, Revision: revision, AudienceKind: audienceKind, AudienceId: audienceId }));
        },
        edit: (input) => {
          const revision = rowOf(get(), input.TaskId)?.Revision ?? 0;

          return act(input.TaskId, () => editTask(ctx(), { ...input, Revision: revision }));
        },
        completeWithPhoto: (taskId, file, note) => {
          const revision = rowOf(get(), taskId)?.Revision ?? 0;
          const generation = runner.generation();

          return act(taskId, async () => {
            const body = await multipart({ TaskId: taskId, Revision: String(revision), Note: note?.trim() || null }, file);

            // The file is read before the upload leaves: one asked for in an earlier session is never sent with the next one's sign-in.
            if (!stillCurrent(generation)) throw new SessionChangedError();

            return completeTaskWithFile(ctx(), body, { timeoutMs: TASK_UPLOAD_TIMEOUT_MS });
          });
        },
        attachFile: async (taskId, file, note) => {
          set({ actionError: null });
          const generation = runner.generation();

          try {
            const body = await multipart({ TaskId: taskId, Note: note?.trim() || null }, file);

            // The file is read before the upload leaves: one asked for in an earlier session is never sent with the next one's sign-in.
            if (!stillCurrent(generation)) return false;
            assertV4Success(await attachTaskFile(ctx(), body, { timeoutMs: TASK_UPLOAD_TIMEOUT_MS }));

            if (!stillCurrent(generation)) return false;
            void get().fetchTask(taskId, { bypassCache: true });

            return true;
          } catch (cause) {
            if (!stillCurrent(generation)) return false;
            const error = toDataError(cause);

            set({ actionError: error });
            markReadOnly(error);

            return false;
          }
        },
        fetchFileImage: async (fileId) => {
          const cached = get().imagesById[fileId];

          if (cached) return cached;

          const result = await runner.run(
            'image',
            () => getTaskFileImage(ctx(), fileId),
            // Each photo is a `data:` URI of up to ~13 MB: only the newest within the budget stay in memory.
            (uri, state) => {
              const images = withCachedImage({ entries: state.imagesById, order: state.imageOrder }, fileId, uri);

              return { imagesById: images.entries, imageOrder: images.order };
            },
            { flightKey: `image:${fileId}`, raceKey: `image:${fileId}` }
          );

          return result.ok ? result.value : null;
        },
        clearActionError: () => set({ actionError: null }),
        applySummary: (summary) => keepSummary(summary),
        applyDetail: (detail) => {
          keepDetail(detail);
        },
        setQueued: (id, marker) =>
          set((state) => {
            if (marker) return { queued: { ...state.queued, [id]: marker } };

            return { queued: withoutMarkers(state.queued, [id]), pendingComments: withoutMarkers(state.pendingComments, [id]) };
          }),
        applyOptimisticStep: (eventId, payload, createdAt) =>
          set((state) => {
            const base = newestCopyOf(state, payload.taskId);
            const previous = base?.row ?? null;
            const detail = state.detailsById[payload.taskId];
            // The waiting step whose optimistic row this one is taken on, when the row is one (a server copy has none).
            const parentId = base ? state.projectedBy[payload.taskId]?.[base.copy] : undefined;
            const parent = parentId ? state.queued[parentId] : undefined;

            const marker: QueuedTaskWrite = {
              id: eventId,
              kind: 'step',
              taskId: payload.taskId,
              step: payload.step,
              previous: previous ?? undefined,
              previousCan: detail?.Can,
              parentId: parent?.state === 'queued' ? parent.id : undefined,
              createdAt,
              state: 'queued',
            };

            if (!previous) return { queued: { ...state.queued, [eventId]: marker } };
            const scope = getDataSessionScope();
            const row = summaryAfterStep(previous, payload.step, scope?.userId ?? '', scope?.displayName);
            const lists = listsHolding(state.lists, payload.taskId);

            return {
              queued: { ...state.queued, [eventId]: marker },
              lists: withRow(state.lists, row),
              detailsById: detail ? { ...state.detailsById, [payload.taskId]: { ...detail, Task: row, Can: permissionsAfterStep(detail.Can, payload.step) } } : state.detailsById,
              projectedBy: withProjection(state.projectedBy, payload.taskId, detail ? ['detail', ...lists] : lists, eventId),
            };
          }),
        revertStep: (eventId) =>
          set((state) => {
            const marker = state.queued[eventId];
            const previous = marker?.previous;
            const taskId = marker?.taskId;

            if (!taskId || !previous) return {};
            // What a refusal puts back: the row it was taken on, or (that row being a refused step's) the last server copy.
            const restore = marker.restoreTo ?? previous;
            const restoreCan = marker.restoreCan ?? marker.previousCan;

            // Steps taken on top of this one's optimistic row (their parent link, never a revision that only looks like one): a
            // refusal of theirs must put back what this one would, not its row. A step taken on a server copy keeps that copy.
            const queued = Object.fromEntries(
              Object.entries(state.queued).map(([id, other]) => (other.parentId === eventId && other.state === 'queued' ? [id, { ...other, restoreTo: restore, restoreCan }] : [id, other]))
            );

            // Only the copies still showing this step's optimistic row go back, with the flags it replaced: a server copy read
            // meanwhile (even at the revision it predicted, in one list) or a later step's row stays.
            const owners = state.projectedBy[taskId] ?? {};
            const owned = TASK_COPIES.filter((copy) => owners[copy] === eventId);

            if (owned.length === 0) return { queued };
            const detail = state.detailsById[taskId];
            const restoreDetail = owned.includes('detail') && detail;
            // The row it was taken on: its parent step's optimistic row while that one still waits, else the server's copy.
            const parent = marker.parentId ? state.queued[marker.parentId] : undefined;
            const earlier = parent?.state === 'queued' ? parent : undefined;

            return {
              queued,
              lists: withRow(
                state.lists,
                restore,
                TASK_LIST_KEYS.filter((key) => owned.includes(key))
              ),
              detailsById: restoreDetail ? { ...state.detailsById, [taskId]: { ...detail, Task: restore, Can: restoreCan ?? detail.Can } } : state.detailsById,
              projectedBy: withProjection(state.projectedBy, taskId, owned, earlier?.id ?? null),
            };
          }),
      };
    },
    dataPersistOptions<TasksState, PersistedTasks>({
      name: 'omni-tasks-storage',
      // v1: `projectedBy` names a step per cached copy of a task (v0 named one per task).
      version: 1,
      // SAFETY: zustand hands migrate the blob this store's partialize wrote at `version` (v0 or v1), or nothing when none is stored.
      migrate: (persisted, version) => migrateTasksStorage(persisted as PersistedTasksAnyVersion | null, version),
      // Rows and timelines are operational; the private text (description, notes, comments) stays in memory only.
      partialize: (state) => ({
        availability: state.availability,
        access: state.access,
        lists: state.lists,
        boardFilter: state.boardFilter,
        counts: state.counts,
        detailsById: Object.fromEntries(Object.entries(state.detailsById).map(([id, detail]) => [id, withoutPrivateText(detail)])),
        detailOrder: state.detailOrder,
        categories: state.categories,
        recordWork: state.recordWork,
        queued: state.queued,
        projectedBy: state.projectedBy,
        fetchedAt: state.fetchedAt,
      }),
    })
  )
);

/**
 * v0 → v1 (zustand migrates only a blob an older version wrote): a v0 owner showed its row in every cached copy of the task, so
 * it owns each copy; the rest of the blob keeps its name and shape. A v0 marker that cannot be read is dropped (its step then
 * puts nothing back, and the recovery read after its refusal does).
 */
export function migrateTasksStorage(persisted: PersistedTasksAnyVersion | null, version: number): PersistedTasks {
  const { projectedBy: stored, ...blob } = persisted ?? emptyPersistedTasks();
  const current = projectedByV1.safeParse(stored ?? {});

  if (version >= 1 && current.success) return { ...blob, projectedBy: current.data };
  const legacy = projectedByV0.safeParse(stored ?? {});

  return { ...blob, projectedBy: legacy.success ? Object.fromEntries(Object.entries(legacy.data).map(([taskId, owner]) => [taskId, Object.fromEntries(TASK_COPIES.map((copy) => [copy, owner]))])) : {} };
}

/** A created task joins the lane it belongs in (mine for my own, created by me for others') until the lanes are read again. */
function applyCreated(summary: DepartmentTaskSummary | null): void {
  if (!summary?.Id) return;
  const userId = getDataSessionScope()?.userId;
  const lane: TaskLaneKey = summary.ClaimedByUserId === userId || (summary.AudienceKind === DepartmentTaskAudienceKind.Person && summary.AudienceId === userId) ? 'mine' : 'created';

  useTasksStore.setState((state) => {
    const list = state.lists[lane];

    if (list.items.some((item) => item.Id === summary.Id)) return { lists: withRow(state.lists, summary) };

    return { lists: { ...state.lists, [lane]: { ...list, items: [summary, ...list.items], total: list.total + 1, skip: list.skip + 1 } } };
  });
}

registerPersistedStore('omni-tasks-storage', useTasksStore);

registerDataStoreReset<TasksState>('tasks', useTasksStore, initialData, () => runner.invalidate());

registerQueuedMarkerSource('tasks', {
  ids: () => Object.keys(useTasksStore.getState().queued),
  remove: (ids) => useTasksStore.setState((state) => ({ queued: withoutMarkers(state.queued, ids), pendingComments: withoutMarkers(state.pendingComments, ids) })),
});

/**
 * The last refusal of a queued write, for the screen that sent it (a write refused at once answers "rejected"; this says why). A
 * lapse also turns the module read only. A send still out when the session changed says nothing about the session signed in now.
 */
const noteRefusal = (event: OutboxEvent, failure: DataError): void => {
  if (failure.code === 'network' || failure.code === 'timeout' || !isDataSessionScope(event.scope)) return;
  useTasksStore.setState((state) => ({
    actionError: failure,
    access: isTasksReadOnlyError(failure) && state.access ? { ...state.access, Writable: false, ReadOnly: true, CanManage: false } : state.access,
  }));
};

const refreshTask = async (taskId: string | null): Promise<void> => {
  const store = useTasksStore.getState();

  await Promise.allSettled([taskId ? store.fetchTask(taskId, { bypassCache: true }) : Promise.resolve(null), store.fetchLane('mine', { bypassCache: true })]);
};

/**
 * `tasks.create`: one event per RequestId (the event id), so a replay after an app kill or a lost answer is the same task (Core
 * answers the stored one). A refusal (402 lapsed, 403 seat or permission, 400 input) is dead-lettered into Pending sync.
 */
export const taskCreateHandler = defineDataHandler<Omit<TaskCreateInput, 'RequestId'>, TasksApiResult<DepartmentTaskSummary>>({
  type: TASK_CREATE_EVENT,
  optimisticApply: (event) => useTasksStore.getState().setQueued(event.id, { id: event.id, kind: 'create', taskId: null, title: event.payload.Title, createdAt: event.createdAt, state: 'queued' }),
  send: async (event, context) => {
    try {
      return assertV4Success(await createTaskRequest(getDataApiContext(), { ...event.payload, RequestId: context.idempotencyKey }));
    } catch (error) {
      noteRefusal(event, toDataError(error));

      throw error;
    }
  },
  afterAck: (event, result) => {
    useTasksStore.getState().setQueued(event.id, null);

    // The task belongs to the session that created it, never to the one signed in after it.
    if (isDataSessionScope(event.scope)) applyCreated(unwrapItem(result));
  },
  refresh: async (event) => {
    if (!isDataSessionScope(event.scope)) return;
    const store = useTasksStore.getState();

    await Promise.allSettled([store.fetchLane('mine', { bypassCache: true }), store.fetchLane('created', { bypassCache: true })]);
  },
  rollback: (event, reason) => {
    const store = useTasksStore.getState();
    const queued = store.queued[event.id];

    store.setQueued(event.id, reason === 'discarded' || !queued ? null : { ...queued, state: 'rejected' });
  },
});

/** A 409 on a resent write: read the task; when the timeline shows the write already landed, the answer was only lost. */
async function readAfterConflict(event: OutboxEvent<TaskStepPayload | TaskCommentPayload>, applied: (detail: DepartmentTaskDetail) => boolean): Promise<DepartmentTaskDetail | null> {
  const detail = unwrapItem(await getTask(getDataApiContext(), { id: event.payload.taskId }));

  if (detail && isDataSessionScope(event.scope)) useTasksStore.getState().applyDetail(detail);

  return detail && applied(detail) ? detail : null;
}

/**
 * `tasks.step` (claim, start, block, complete): ordered per task, each at the revision the member last saw (a queued step
 * predicts the next revision, so a chain of steps replays in order). A 409 on a resend (attempt 2+) reads the task: if an
 * earlier attempt of this same step landed (revision moved on, the step by this member in the timeline since it was queued)
 * the resend is acknowledged. A 409 on the first attempt, or with no such step, means someone else changed the task: the step
 * is dead-lettered and the row put back.
 *
 * Steps carry no request id Core records, so the timeline is the only witness of a lost answer: a second, identical step by the
 * same member within the clock-skew window of a resend could still be taken for it (an exact match needs a server-recorded
 * request id on task commands, Core work).
 */
export const taskStepHandler = defineDataHandler<TaskStepPayload, DepartmentTaskSummary | null>({
  type: TASK_STEP_EVENT,
  optimisticApply: (event) => useTasksStore.getState().applyOptimisticStep(event.id, event.payload, event.createdAt),
  send: async (event, context) => {
    const { taskId, step, revision, note } = event.payload;

    try {
      return unwrapItem(assertV4Success(await OFFLINE_SENDERS[step](getDataApiContext(), { TaskId: taskId, Revision: revision, Note: note ?? null })));
    } catch (error) {
      // Only a resend can find its own earlier attempt (attempts are counted before each send, so an app killed mid-send counts).
      if (toDataError(error).status === 409 && context.attempt > 1) {
        const landed = await readAfterConflict(event, (detail) => stepAlreadyApplied(detail, event.payload, event.scope.userId, event.createdAt));

        if (landed) return landed.Task;
      }

      noteRefusal(event, toDataError(error));

      throw error;
    }
  },
  afterAck: (event, summary) => {
    const store = useTasksStore.getState();

    store.setQueued(event.id, null);

    if (summary && isDataSessionScope(event.scope)) store.applySummary(summary);
  },
  refresh: (event) => (isDataSessionScope(event.scope) ? refreshTask(event.payload.taskId) : Promise.resolve()),
  rollback: (event, reason) => {
    const store = useTasksStore.getState();
    const queued = store.queued[event.id];

    store.revertStep(event.id);
    store.setQueued(event.id, reason === 'discarded' || !queued ? null : { ...queued, previous: undefined, previousCan: undefined, restoreTo: undefined, restoreCan: undefined, state: 'rejected' });

    if (isDataSessionScope(event.scope)) void store.fetchTask(event.payload.taskId, { bypassCache: true });
  },
});

/**
 * `tasks.comment`: comments never move the revision, so a resend (attempt 2+) first reads the timeline and is acknowledged when
 * an earlier attempt already posted it. Like steps, comments carry no server-recorded request id: the same text posted twice by
 * the same member within the clock-skew window of a resend could still be taken for it (Core work to make it exact).
 */
export const taskCommentHandler = defineDataHandler<TaskCommentPayload, DepartmentTaskDetail | null>({
  type: TASK_COMMENT_EVENT,
  optimisticApply: (event) => {
    useTasksStore.getState().setQueued(event.id, { id: event.id, kind: 'comment', taskId: event.payload.taskId, createdAt: event.createdAt, state: 'queued' });
    useTasksStore.setState((state) => ({ pendingComments: { ...state.pendingComments, [event.id]: event.payload } }));
  },
  send: async (event, context) => {
    if (context.attempt > 1) {
      const landed = await readAfterConflict(event, (detail) => commentAlreadyPosted(detail, event.payload, event.scope.userId, event.createdAt));

      if (landed) return landed;
    }

    try {
      return unwrapItem(assertV4Success(await commentOnTask(getDataApiContext(), { TaskId: event.payload.taskId, Note: event.payload.note })));
    } catch (error) {
      noteRefusal(event, toDataError(error));

      throw error;
    }
  },
  afterAck: (event, detail) => {
    const store = useTasksStore.getState();

    store.setQueued(event.id, null);

    // The task's timeline (with its comments) belongs to the session that wrote it.
    if (detail && isDataSessionScope(event.scope)) store.applyDetail(detail);
  },
  rollback: (event, reason) => {
    const store = useTasksStore.getState();
    const queued = store.queued[event.id];

    store.setQueued(event.id, reason === 'discarded' || !queued ? null : { ...queued, state: 'rejected' });
  },
});

/** Queued writes of one task (the detail's "waiting to send" line). */
export const selectQueuedForTask = (state: Pick<TasksData, 'queued'>, taskId: string): QueuedTaskWrite[] => Object.values(state.queued).filter((marker) => marker.taskId === taskId);
