import type {
  DepartmentTaskBoardCounts,
  DepartmentTaskCategory,
  DepartmentTaskCrewChoice,
  DepartmentTaskDetail,
  DepartmentTaskFileView,
  DepartmentTaskModuleAccess,
  DepartmentTaskPage,
  DepartmentTaskQuery,
  DepartmentTaskRecordWorkItem,
  DepartmentTaskSummary,
  TaskCommandInput,
  TaskCommentInput,
  TaskCreateInput,
  TaskEditInput,
  TaskReassignInput,
  TasksApiResult,
} from '@resgrid/models';

import { type ApiContext, defineEndpoints, fetchImageDataUri, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for Workforce Pro Tasks (Tasks controller, shifts plan §11.4). Responses are never cached (Core sends
 * `Cache-Control: no-store`; the detail can carry ADP-revealed text). The contract test checks every entry against Swagger.
 */
export const tasksEndpoints = defineEndpoints('tasks', {
  getTasksAccess: { method: 'GET', path: '/Tasks/GetAccess' },
  getMyTasks: { method: 'GET', path: '/Tasks/GetMyTasks', query: ['lane', 'states', 'categoryId', 'overdueOnly', 'skip', 'take'] },
  getTaskBoard: { method: 'GET', path: '/Tasks/GetBoard', query: ['states', 'categoryId', 'audienceKind', 'audienceId', 'overdueOnly', 'skip', 'take'] },
  getTaskBoardCounts: { method: 'GET', path: '/Tasks/GetBoardCounts' },
  getTask: { method: 'GET', path: '/Tasks/GetTask/{id}' },
  getTaskCategories: { method: 'GET', path: '/Tasks/GetCategories', query: ['includeArchived'] },
  getTaskRecordWork: { method: 'GET', path: '/Tasks/GetRecordWork' },
  getTaskCrews: { method: 'GET', path: '/Tasks/GetCrews' },
  createTask: { method: 'POST', path: '/Tasks/CreateTask', body: 'json' },
  editTask: { method: 'POST', path: '/Tasks/EditTask', body: 'json' },
  claimTask: { method: 'POST', path: '/Tasks/Claim', body: 'json' },
  releaseTask: { method: 'POST', path: '/Tasks/Release', body: 'json' },
  startTask: { method: 'POST', path: '/Tasks/Start', body: 'json' },
  blockTask: { method: 'POST', path: '/Tasks/Block', body: 'json' },
  unblockTask: { method: 'POST', path: '/Tasks/Unblock', body: 'json' },
  completeTask: { method: 'POST', path: '/Tasks/Complete', body: 'json' },
  verifyTask: { method: 'POST', path: '/Tasks/Verify', body: 'json' },
  returnTask: { method: 'POST', path: '/Tasks/Return', body: 'json' },
  cancelTask: { method: 'POST', path: '/Tasks/Cancel', body: 'json' },
  reopenTask: { method: 'POST', path: '/Tasks/Reopen', body: 'json' },
  reassignTask: { method: 'POST', path: '/Tasks/Reassign', body: 'json' },
  commentOnTask: { method: 'POST', path: '/Tasks/Comment', body: 'json' },
  // SM10b: the completion photo and attachments (multipart), and a file's bytes.
  completeTaskWithFile: { method: 'POST', path: '/Tasks/CompleteWithFile', body: 'multipart' },
  attachTaskFile: { method: 'POST', path: '/Tasks/AttachFile', body: 'multipart' },
  getTaskFile: { method: 'GET', path: '/Tasks/GetFile/{id}', responseType: 'arraybuffer' },
});

const E = tasksEndpoints;

type TaskResult<T> = Promise<TasksApiResult<T>>;

/** What the member may do in the module (offered, writable or read-only after a lapse, seat, Manage tasks). Never 404s. `GET /Tasks/GetAccess`. */
export const getTasksAccess = (ctx: ApiContext, options?: RequestOptions): TaskResult<DepartmentTaskModuleAccess> => request<TasksApiResult<DepartmentTaskModuleAccess>>(ctx, E.getTasksAccess, {}, options);

/** My tasks by lane (1 mine, 2 my audiences, 3 created by me); without states: open work plus Done awaiting verification. `GET /Tasks/GetMyTasks`. */
export const getMyTasks = (ctx: ApiContext, params: DepartmentTaskQuery & { lane: number }, options?: RequestOptions): TaskResult<DepartmentTaskPage> =>
  request<TasksApiResult<DepartmentTaskPage>>(ctx, E.getMyTasks, { params }, options);

/** The supervisor board (Manage tasks with a seat). `GET /Tasks/GetBoard`. */
export const getTaskBoard = (ctx: ApiContext, params: DepartmentTaskQuery & { audienceKind?: number; audienceId?: string } = {}, options?: RequestOptions): TaskResult<DepartmentTaskPage> =>
  request<TasksApiResult<DepartmentTaskPage>>(ctx, E.getTaskBoard, { params }, options);

/** The board tiles: open, overdue, blocked, needs an owner, awaiting verification. `GET /Tasks/GetBoardCounts`. */
export const getTaskBoardCounts = (ctx: ApiContext, options?: RequestOptions): TaskResult<DepartmentTaskBoardCounts> => request<TasksApiResult<DepartmentTaskBoardCounts>>(ctx, E.getTaskBoardCounts, {}, options);

/** One task with its private text (redacted without the ADP grant), timeline and per-item `Can` flags. `GET /Tasks/GetTask/{id}`. */
export const getTask = (ctx: ApiContext, params: { id: string }, options?: RequestOptions): TaskResult<DepartmentTaskDetail> => request<TasksApiResult<DepartmentTaskDetail>>(ctx, E.getTask, { params }, options);

/** `GET /Tasks/GetCategories`. */
export const getTaskCategories = (ctx: ApiContext, params: { includeArchived?: boolean } = {}, options?: RequestOptions): TaskResult<DepartmentTaskCategory[]> =>
  request<TasksApiResult<DepartmentTaskCategory[]>>(ctx, E.getTaskCategories, { params }, options);

/** The member's open Records work assignments, read only (open the record to work on them). `GET /Tasks/GetRecordWork`. */
export const getTaskRecordWork = (ctx: ApiContext, options?: RequestOptions): TaskResult<DepartmentTaskRecordWorkItem[]> => request<TasksApiResult<DepartmentTaskRecordWorkItem[]>>(ctx, E.getTaskRecordWork, {}, options);

/** The SM3 crews a task can be for (Crew audience; OnDutyCrew is "*"). Empty while the rotations bind none. `GET /Tasks/GetCrews`. */
export const getTaskCrews = (ctx: ApiContext, options?: RequestOptions): TaskResult<DepartmentTaskCrewChoice[]> => request<TasksApiResult<DepartmentTaskCrewChoice[]>>(ctx, E.getTaskCrews, {}, options);

/** Creates a task; a resent `RequestId` returns the stored one. `POST /Tasks/CreateTask`. */
export const createTask = (ctx: ApiContext, body: TaskCreateInput, options?: RequestOptions): TaskResult<DepartmentTaskSummary> => request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.createTask, { body }, options);

/** `POST /Tasks/EditTask` (stale `Revision` → 409). */
export const editTask = (ctx: ApiContext, body: TaskEditInput, options?: RequestOptions): TaskResult<DepartmentTaskSummary> => request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.editTask, { body }, options);

/** Takes a shared task; two members claiming at once: one wins, the other gets 409. `POST /Tasks/Claim`. */
export const claimTask = (ctx: ApiContext, body: TaskCommandInput, options?: RequestOptions): TaskResult<DepartmentTaskSummary> => request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.claimTask, { body }, options);

/** Gives a claimed shared task back to its audience. `POST /Tasks/Release`. */
export const releaseTask = (ctx: ApiContext, body: TaskCommandInput, options?: RequestOptions): TaskResult<DepartmentTaskSummary> => request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.releaseTask, { body }, options);

/** `POST /Tasks/Start`. */
export const startTask = (ctx: ApiContext, body: TaskCommandInput, options?: RequestOptions): TaskResult<DepartmentTaskSummary> => request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.startTask, { body }, options);

/** `Note` is the reason (private text). `POST /Tasks/Block`. */
export const blockTask = (ctx: ApiContext, body: TaskCommandInput, options?: RequestOptions): TaskResult<DepartmentTaskSummary> => request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.blockTask, { body }, options);

/** `POST /Tasks/Unblock`. */
export const unblockTask = (ctx: ApiContext, body: TaskCommandInput, options?: RequestOptions): TaskResult<DepartmentTaskSummary> => request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.unblockTask, { body }, options);

/** `Note` is the completion note (400 NoteRequired when the category asks for one). `POST /Tasks/Complete`. */
export const completeTask = (ctx: ApiContext, body: TaskCommandInput, options?: RequestOptions): TaskResult<DepartmentTaskSummary> =>
  request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.completeTask, { body }, options);

/** `POST /Tasks/Verify`. */
export const verifyTask = (ctx: ApiContext, body: TaskCommandInput, options?: RequestOptions): TaskResult<DepartmentTaskSummary> => request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.verifyTask, { body }, options);

/** The verifier sends a Done task back to In progress; `Note` says why. `POST /Tasks/Return`. */
export const returnTask = (ctx: ApiContext, body: TaskCommandInput, options?: RequestOptions): TaskResult<DepartmentTaskSummary> => request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.returnTask, { body }, options);

/** `POST /Tasks/Cancel`. */
export const cancelTask = (ctx: ApiContext, body: TaskCommandInput, options?: RequestOptions): TaskResult<DepartmentTaskSummary> => request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.cancelTask, { body }, options);

/** `POST /Tasks/Reopen`. */
export const reopenTask = (ctx: ApiContext, body: TaskCommandInput, options?: RequestOptions): TaskResult<DepartmentTaskSummary> => request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.reopenTask, { body }, options);

/** Reassigns to another audience (managers with a seat). `POST /Tasks/Reassign`. */
export const reassignTask = (ctx: ApiContext, body: TaskReassignInput, options?: RequestOptions): TaskResult<DepartmentTaskSummary> =>
  request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.reassignTask, { body }, options);

/** Adds a comment (private text) and answers the task with its timeline. Comments never touch the revision. `POST /Tasks/Comment`. */
export const commentOnTask = (ctx: ApiContext, body: TaskCommentInput, options?: RequestOptions): TaskResult<DepartmentTaskDetail> =>
  request<TasksApiResult<DepartmentTaskDetail>>(ctx, E.commentOnTask, { body }, options);

/**
 * Completes a task under its category's policy as multipart/form-data (`TaskId`, `Revision`, `Note`, `File` — the photo — or `FileId` of
 * one attached first). Stale `Revision` → 409 as Complete. `POST /Tasks/CompleteWithFile`.
 */
export const completeTaskWithFile = (ctx: ApiContext, body: FormData, options?: RequestOptions): TaskResult<DepartmentTaskSummary> =>
  request<TasksApiResult<DepartmentTaskSummary>>(ctx, E.completeTaskWithFile, { body }, options);

/** Attaches a file (PNG, JPEG or PDF, 10 MB) to a task's timeline: multipart `TaskId`, `Note`, `File`. `POST /Tasks/AttachFile`. */
export const attachTaskFile = (ctx: ApiContext, body: FormData, options?: RequestOptions): TaskResult<DepartmentTaskFileView> => request<TasksApiResult<DepartmentTaskFileView>>(ctx, E.attachTaskFile, { body }, options);

/** A task file's bytes (the reveal path: the ADP grant for a protected department). `GET /Tasks/GetFile/{id}`. */
export const getTaskFile = (ctx: ApiContext, params: { id: string }, options?: RequestOptions): Promise<ArrayBuffer> => request<ArrayBuffer>(ctx, E.getTaskFile, { params }, options);

/** A task photo as a `data:` URI (PNG/JPEG only, ≤ 10 MB — other content, a PDF, is refused). */
export const getTaskFileImage = (ctx: ApiContext, fileId: string, options?: RequestOptions): Promise<string> => fetchImageDataUri(ctx, tasksEndpoints.getTaskFile, { params: { id: fileId } }, options);
