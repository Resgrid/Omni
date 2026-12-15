import * as api from '@resgrid/api';
import { ApiError } from '@resgrid/api';
import { type DepartmentTaskDetail, DepartmentTaskEventKind, type DepartmentTaskPermissions, DepartmentTaskState, type DepartmentTaskSummary } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';
import { createTestPayloadCipher } from '@resgrid/offline/testing';

import { createDataTestRuntime, type DataTestRuntime, deferred, flush, httpError, networkError, ok, persisted, scopeA } from '../../__tests__/helpers';
import { getDataHydrationStep, HYDRATION_MAX_AGE_MS } from '../../offline-scope/register';
import { commentAlreadyPosted, permissionsAfterStep, stepAlreadyApplied, summaryAfterStep, TASK_REPLAY_CLOCK_SKEW_MS, withoutPrivateText } from '../task-steps';
import {
  boardQueryFor,
  isTasksUnavailable,
  migrateTasksStorage,
  type PersistedTasksAnyVersion,
  TASK_COMMENT_EVENT,
  TASK_CREATE_EVENT,
  TASK_DETAILS_MAX,
  TASK_STEP_EVENT,
  taskOrderKey,
  useTasksStore,
} from '../tasks-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    getTasksAccess: jest.fn(),
    getMyTasks: jest.fn(),
    getTaskBoard: jest.fn(),
    getTask: jest.fn(),
    getTaskCrews: jest.fn(),
    createTask: jest.fn(),
    claimTask: jest.fn(),
    startTask: jest.fn(),
    completeTask: jest.fn(),
    commentOnTask: jest.fn(),
    verifyTask: jest.fn(),
    completeTaskWithFile: jest.fn(),
    attachTaskFile: jest.fn(),
    getTaskFileImage: jest.fn(),
  };
});

const can = (overrides: Partial<DepartmentTaskPermissions> = {}): DepartmentTaskPermissions => ({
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
  CanComment: true,
  ...overrides,
});

const summary = (Id = 't1', overrides: Partial<DepartmentTaskSummary> = {}): DepartmentTaskSummary => ({
  Id,
  DisplayNumber: `T-${Id}`,
  Title: `Restock bay ${Id}`,
  Priority: 2,
  State: DepartmentTaskState.Open,
  Overdue: false,
  AudienceKind: 2,
  AudienceId: '7',
  AudienceLabel: 'Engineers',
  CreatedOn: '2026-10-31T10:00:00',
  SourceKind: 0,
  OwnerInactive: false,
  AwaitingVerification: false,
  Revision: 3,
  ...overrides,
});

const detail = (task: DepartmentTaskSummary = summary(), overrides: Partial<DepartmentTaskDetail> = {}): DepartmentTaskDetail => ({
  Task: task,
  Description: 'Bay 2 shelving',
  PrivateRedacted: false,
  RequiresVerification: false,
  CompletionNoteRequired: false,
  Timeline: [],
  Can: can({ CanClaim: true, CanStart: true, CanBlock: true, CanComplete: true }),
  ...overrides,
});

const conflict = () => new ApiError({ kind: 'http', status: 409, problemType: 'department_task_Conflict' });

let runtime: DataTestRuntime;

const reset = async () => defaultResetRegistry.getStoreResets().get('data.tasks')?.('logout');

beforeEach(async () => {
  runtime = await createDataTestRuntime({ variant: 'responder', cipher: createTestPayloadCipher() });
  await reset();
});

describe('task step rules', () => {
  it('predicts the next row: state, owner and revision + 1', () => {
    expect(summaryAfterStep(summary(), 'claim', 'user-a', 'Alex Crew')).toMatchObject({ State: DepartmentTaskState.InProgress, ClaimedByUserId: 'user-a', ClaimedByName: 'Alex Crew', Revision: 4 });
    expect(summaryAfterStep(summary('t1', { ClaimedByUserId: 'user-b' }), 'start', 'user-a').ClaimedByUserId).toBe('user-b');
    expect(summaryAfterStep(summary('t1', { Overdue: true }), 'complete', 'user-a')).toMatchObject({ State: DepartmentTaskState.Done, Overdue: false, Revision: 4 });
    expect(summaryAfterStep(summary(), 'block', 'user-a').State).toBe(DepartmentTaskState.Blocked);
  });

  it('keeps only the server flags the new state still allows while a step waits', () => {
    const before = can({ CanClaim: true, CanStart: true, CanBlock: true, CanComplete: true, CanCancel: true });
    expect(permissionsAfterStep(before, 'claim')).toEqual(can({ CanBlock: true, CanComplete: true }));
    expect(permissionsAfterStep(before, 'complete')).toEqual(can());
    expect(permissionsAfterStep(can({ CanComment: false, CanComplete: false }), 'start')).toEqual(can({ CanComment: false }));
  });

  it('recognizes a step or comment an earlier attempt already landed (revision moved, this member, since it was queued)', () => {
    const queuedAt = Date.UTC(2026, 9, 31, 12, 0, 0);

    const landed = detail(summary('t1', { Revision: 4, State: DepartmentTaskState.Done }), {
      Timeline: [{ Id: 'e1', Kind: DepartmentTaskEventKind.Completed, Step: 0, ActorUserId: 'user-a', NoteRedacted: false, On: '2026-10-31T12:00:05' }],
    });

    expect(stepAlreadyApplied(landed, { taskId: 't1', step: 'complete', revision: 3 }, 'user-a', queuedAt)).toBe(true);
    expect(stepAlreadyApplied(landed, { taskId: 't1', step: 'complete', revision: 4 }, 'user-a', queuedAt)).toBe(false);
    expect(stepAlreadyApplied(landed, { taskId: 't1', step: 'complete', revision: 3 }, 'user-b', queuedAt)).toBe(false);
    expect(stepAlreadyApplied(landed, { taskId: 't1', step: 'block', revision: 3 }, 'user-a', queuedAt)).toBe(false);
    expect(stepAlreadyApplied(landed, { taskId: 't1', step: 'complete', revision: 3 }, 'user-a', queuedAt + TASK_REPLAY_CLOCK_SKEW_MS + 60_000)).toBe(false);

    const commented = detail(summary(), { Timeline: [{ Id: 'e2', Kind: DepartmentTaskEventKind.Commented, Step: 0, ActorUserId: 'user-a', Note: 'On my way', NoteRedacted: false, On: '2026-10-31T12:00:05Z' }] });
    expect(commentAlreadyPosted(commented, { taskId: 't1', note: 'On my way ' }, 'user-a', queuedAt)).toBe(true);
    expect(commentAlreadyPosted(commented, { taskId: 't1', note: 'Different' }, 'user-a', queuedAt)).toBe(false);
  });

  it('maps the board tiles to queries', () => {
    expect(boardQueryFor('open')).toEqual({ states: [1, 2, 3] });
    expect(boardQueryFor('overdue')).toEqual({ overdueOnly: true });
    expect(boardQueryFor('awaitingVerification')).toEqual({ states: [4] });
    expect(boardQueryFor('all')).toEqual({});
  });
});

describe('tasks store: lists and availability', () => {
  it('loads a lane by number and pages without duplicates', async () => {
    jest.mocked(api.getMyTasks).mockResolvedValueOnce(ok({ Items: [summary('1'), summary('2')], Total: 3, Skip: 0, Take: 50 }));
    await useTasksStore.getState().fetchLane('audiences');
    expect(api.getMyTasks).toHaveBeenLastCalledWith(expect.anything(), { lane: 2, skip: 0, take: 50 });
    expect(useTasksStore.getState().lists.audiences).toMatchObject({ total: 3, skip: 2, hasMore: true, loaded: true });
    expect(useTasksStore.getState().availability).toBe('available');

    jest.mocked(api.getMyTasks).mockResolvedValueOnce(ok({ Items: [summary('2'), summary('3')], Total: 3, Skip: 2, Take: 50 }));
    await useTasksStore.getState().fetchMoreLane('audiences');
    expect(api.getMyTasks).toHaveBeenLastCalledWith(expect.anything(), { lane: 2, skip: 2, take: 50 });
    expect(useTasksStore.getState().lists.audiences.items.map((item) => item.Id)).toEqual(['1', '2', '3']);
    expect(useTasksStore.getState().lists.audiences.hasMore).toBe(false);
  });

  it('hides the module on 404 TasksUnavailable or when access says not offered, never on a missing task', async () => {
    jest
      .mocked(api.getTasksAccess)
      .mockResolvedValueOnce(ok({ Offered: false, Writable: false, ReadOnly: false, InDunningGrace: false, HoldsSeat: false, HasManagePermission: false, CanManage: false, IsDepartmentAdmin: false }));
    await useTasksStore.getState().fetchAccess();
    expect(useTasksStore.getState().availability).toBe('unavailable');

    await reset();
    jest.mocked(api.getMyTasks).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 404, problemType: 'department_task_TasksUnavailable' }));
    await useTasksStore.getState().fetchLane('mine');
    expect(useTasksStore.getState().availability).toBe('unavailable');

    await reset();
    jest.mocked(api.getTask).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 404, problemType: 'department_task_TaskNotFound' }));
    await useTasksStore.getState().fetchTask('gone');
    expect(useTasksStore.getState().availability).toBe('unknown');
    expect(isTasksUnavailable({ code: 'network', messageKey: '' })).toBe(false);
  });

  it('reads the crew choices into memory only, and a failed read never hides the module', async () => {
    jest.mocked(api.getTaskCrews).mockResolvedValueOnce(ok([{ Crew: 'A', ShiftNames: ['A shift'], OnDutyNow: true, NextWorkDay: null }]));
    await useTasksStore.getState().fetchCrews();
    expect(useTasksStore.getState().crews.map((crew) => crew.Crew)).toEqual(['A']);
    await flush();
    expect(persisted(runtime.kv, 'omni-tasks-storage')?.state).not.toHaveProperty('crews');

    jest.mocked(api.getTaskCrews).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 404, problemType: 'department_task_TasksUnavailable' }));
    await useTasksStore.getState().fetchCrews();
    expect(useTasksStore.getState().availability).not.toBe('unavailable');
  });

  it('turns the module read only on 402 and reads the task again after a refused online step', async () => {
    useTasksStore.setState({
      access: { Offered: true, Writable: true, ReadOnly: false, InDunningGrace: false, HoldsSeat: true, HasManagePermission: true, CanManage: true, IsDepartmentAdmin: false },
      detailsById: { t1: detail(summary('t1', { State: DepartmentTaskState.Done, Revision: 6 })) },
    });
    jest.mocked(api.verifyTask).mockRejectedValueOnce(httpError(402));
    jest.mocked(api.getTask).mockResolvedValue(ok(detail(summary('t1', { State: DepartmentTaskState.Done, Revision: 6 }))));

    expect(await useTasksStore.getState().runStep('t1', 'verify')).toBe(false);
    expect(api.verifyTask).toHaveBeenCalledWith(expect.anything(), { TaskId: 't1', Revision: 6, Note: null });
    expect(useTasksStore.getState().access).toMatchObject({ Writable: false, ReadOnly: true, CanManage: false });
    expect(useTasksStore.getState().actionError?.status).toBe(402);
    await flush();
    expect(api.getTask).toHaveBeenCalledWith(expect.anything(), { id: 't1' });
  });

  it('never writes private text to the device', async () => {
    jest
      .mocked(api.getTask)
      .mockResolvedValueOnce(
        ok(detail(summary(), { CompletionNote: 'Done with Sam', Timeline: [{ Id: 'e', Kind: DepartmentTaskEventKind.Commented, Step: 0, ActorUserId: 'user-a', Note: 'Call Sam', NoteRedacted: false, On: '' }] }))
      );
    await useTasksStore.getState().fetchTask('t1');
    expect(useTasksStore.getState().detailsById.t1.Description).toBe('Bay 2 shelving');
    await flush();

    const stored = persisted(runtime.kv, 'omni-tasks-storage')?.state.detailsById;
    expect(stored).toMatchObject({ t1: { Description: null, CompletionNote: null, Timeline: [{ Id: 'e', Note: null }] } });
    expect(withoutPrivateText(detail()).Task.Title).toBe('Restock bay t1');
  });
});

describe('tasks store: optimistic steps through the outbox', () => {
  beforeEach(() => {
    useTasksStore.setState({ detailsById: { t1: detail() }, lists: { ...useTasksStore.getState().lists, audiences: { items: [summary()], total: 1, skip: 1, hasMore: false, loaded: true } } });
  });

  it('applies a queued claim at once (state, owner, revision + 1, predicted flags) and chains the next step on the predicted revision', async () => {
    runtime.connectivity.setOnline(false);
    const claimed = await useTasksStore.getState().claim('t1');
    expect(claimed.outcome).toBe('queued');

    const state = useTasksStore.getState();
    expect(state.lists.audiences.items[0]).toMatchObject({ State: DepartmentTaskState.InProgress, ClaimedByUserId: 'user-a', Revision: 4 });
    expect(state.detailsById.t1.Can).toEqual(can({ CanBlock: true, CanComplete: true }));
    expect(Object.values(state.queued)).toEqual([expect.objectContaining({ kind: 'step', step: 'claim', taskId: 't1', state: 'queued' })]);

    await useTasksStore.getState().complete('t1', 'Shelves restocked');
    const rows = await runtime.rows();
    expect(rows.map((row) => [row.type, row.orderKey])).toEqual([
      [TASK_STEP_EVENT, taskOrderKey('t1')],
      [TASK_STEP_EVENT, taskOrderKey('t1')],
    ]);
    // The completion note is private text: the queued payload is encrypted.
    expect(String(rows[1].payloadEncoding)).toMatch(/^cipher:/);

    jest.mocked(api.claimTask).mockResolvedValueOnce(ok(summary('t1', { State: DepartmentTaskState.InProgress, ClaimedByUserId: 'user-a', Revision: 4 })));
    jest.mocked(api.completeTask).mockResolvedValueOnce(ok(summary('t1', { State: DepartmentTaskState.Done, ClaimedByUserId: 'user-a', Revision: 5 })));
    jest.mocked(api.getTask).mockResolvedValue(ok(detail(summary('t1', { State: DepartmentTaskState.Done, Revision: 5 }), { Can: can() })));
    jest.mocked(api.getMyTasks).mockResolvedValue(ok({ Items: [], Total: 0, Skip: 0, Take: 50 }));
    runtime.connectivity.setOnline(true);
    await runtime.outbox.drain();
    await flush();

    expect(jest.mocked(api.claimTask).mock.calls[0][1]).toEqual({ TaskId: 't1', Revision: 3, Note: null });
    expect(jest.mocked(api.completeTask).mock.calls[0][1]).toEqual({ TaskId: 't1', Revision: 4, Note: 'Shelves restocked' });
    expect(await runtime.rows()).toHaveLength(0);
    expect(useTasksStore.getState().queued).toEqual({});
    expect(useTasksStore.getState().detailsById.t1.Task).toMatchObject({ State: DepartmentTaskState.Done, Revision: 5 });
  });

  it('keeps a waiting step on top of a server copy read meanwhile, so the next step is taken at the predicted revision', async () => {
    runtime.connectivity.setOnline(false);
    await useTasksStore.getState().start('t1');
    // A read that still reaches the server (flaky link) answers the row as it was before the queued start.
    jest.mocked(api.getTask).mockResolvedValueOnce(ok(detail()));
    await useTasksStore.getState().fetchTask('t1', { bypassCache: true });

    expect(useTasksStore.getState().detailsById.t1.Task).toMatchObject({ State: DepartmentTaskState.InProgress, Revision: 4 });
    expect(useTasksStore.getState().detailsById.t1.Can).toEqual(can({ CanBlock: true, CanComplete: true }));
    await useTasksStore.getState().block('t1', 'Waiting on parts');
    expect(await runtime.rows()).toHaveLength(2);
    expect(useTasksStore.getState().lists.audiences.items[0]).toMatchObject({ State: DepartmentTaskState.Blocked, Revision: 5 });
  });

  it('on 409 from someone else’s change reads the task, puts the row back and dead-letters the step', async () => {
    jest.mocked(api.claimTask).mockRejectedValueOnce(conflict());

    // Another member claimed it first: revision moved, but the timeline has no claim by this member.
    const theirs = detail(summary('t1', { State: DepartmentTaskState.InProgress, ClaimedByUserId: 'user-b', Revision: 4 }), {
      Can: can(),
      Timeline: [{ Id: 'e1', Kind: DepartmentTaskEventKind.Claimed, Step: 0, ActorUserId: 'user-b', NoteRedacted: false, On: '2026-10-31T12:00:01' }],
    });

    jest.mocked(api.getTask).mockResolvedValue(ok(theirs));

    const result = await useTasksStore.getState().claim('t1');
    await flush();

    expect(result.outcome).toBe('rejected');
    expect(api.getTask).toHaveBeenCalledWith(expect.anything(), { id: 't1' });
    expect(useTasksStore.getState().detailsById.t1.Task).toMatchObject({ ClaimedByUserId: 'user-b', Revision: 4 });
    expect(useTasksStore.getState().lists.audiences.items[0]).toMatchObject({ ClaimedByUserId: 'user-b', Revision: 4 });
    expect(Object.values(useTasksStore.getState().queued)).toEqual([expect.objectContaining({ step: 'claim', state: 'rejected' })]);
  });

  it('replays idempotently: a resend whose first attempt landed (answer lost) is acknowledged from the timeline, not dead-lettered', async () => {
    jest.mocked(api.completeTask).mockRejectedValueOnce(networkError()).mockRejectedValueOnce(conflict());
    const first = await useTasksStore.getState().complete('t1', 'All done');
    expect(first.outcome).toBe('queued');

    const landed = detail(summary('t1', { State: DepartmentTaskState.Done, Revision: 4 }), {
      Can: can(),
      Timeline: [{ Id: 'e1', Kind: DepartmentTaskEventKind.Completed, Step: 0, ActorUserId: 'user-a', NoteRedacted: false, On: new Date(runtime.clock.now() + 1000).toISOString() }],
    });

    jest.mocked(api.getTask).mockResolvedValue(ok(landed));
    jest.mocked(api.getMyTasks).mockResolvedValue(ok({ Items: [], Total: 0, Skip: 0, Take: 50 }));
    runtime.clock.advance(60_000);
    await runtime.outbox.drain();
    await flush();

    expect(api.completeTask).toHaveBeenCalledTimes(2);
    expect(jest.mocked(api.completeTask).mock.calls.map((call) => call[1].Revision)).toEqual([3, 3]);
    expect(await runtime.rows()).toHaveLength(0);
    expect(useTasksStore.getState().queued).toEqual({});
    expect(useTasksStore.getState().detailsById.t1.Task).toMatchObject({ State: DepartmentTaskState.Done, Revision: 4 });
  });

  it('posts a resent comment once: attempt 2 finds it in the timeline', async () => {
    jest.mocked(api.commentOnTask).mockRejectedValueOnce(networkError());
    const result = await useTasksStore.getState().comment('t1', 'On my way');
    expect(result.outcome).toBe('queued');
    const rows = await runtime.rows();
    expect(rows.map((row) => [row.type, row.orderKey])).toEqual([[TASK_COMMENT_EVENT, taskOrderKey('t1')]]);
    expect(Object.values(useTasksStore.getState().pendingComments)).toEqual([{ taskId: 't1', note: 'On my way' }]);

    jest
      .mocked(api.getTask)
      .mockResolvedValue(
        ok(
          detail(summary(), { Timeline: [{ Id: 'e9', Kind: DepartmentTaskEventKind.Commented, Step: 0, ActorUserId: 'user-a', Note: 'On my way', NoteRedacted: false, On: new Date(runtime.clock.now()).toISOString() }] })
        )
      );
    runtime.clock.advance(60_000);
    await runtime.outbox.drain();
    await flush();

    expect(api.commentOnTask).toHaveBeenCalledTimes(1);
    expect(await runtime.rows()).toHaveLength(0);
    expect(useTasksStore.getState().pendingComments).toEqual({});
    expect(useTasksStore.getState().detailsById.t1.Timeline).toHaveLength(1);
  });
});

describe('tasks store: completion photo and attachments (SM10b, online)', () => {
  const photo = { uri: 'file:///photo.jpg', name: 'task-T-1.jpg', type: 'image/jpeg' };

  beforeEach(() => {
    useTasksStore.setState({ detailsById: { t1: detail(summary('t1', { State: DepartmentTaskState.InProgress, Revision: 7 }), { CompletionPhotoRequired: true }) } });
  });

  it('completes with the photo as multipart at the revision read, never through the outbox', async () => {
    jest.mocked(api.completeTaskWithFile).mockResolvedValueOnce(ok(summary('t1', { State: DepartmentTaskState.Done, Revision: 8 })));
    jest.mocked(api.getTask).mockResolvedValue(ok(detail(summary('t1', { State: DepartmentTaskState.Done, Revision: 8 }), { Can: can() })));

    expect(await useTasksStore.getState().completeWithPhoto('t1', photo, ' Fixed ')).toBe(true);
    const [, form, options] = jest.mocked(api.completeTaskWithFile).mock.calls[0];
    expect(form).toBeInstanceOf(FormData);
    expect([form.get('TaskId'), form.get('Revision'), form.get('Note'), form.has('File')]).toEqual(['t1', '7', 'Fixed', true]);
    expect(options).toEqual({ timeoutMs: 60_000 });
    expect(await runtime.rows()).toHaveLength(0);
    await flush();
    expect(useTasksStore.getState().detailsById.t1.Task).toMatchObject({ State: DepartmentTaskState.Done, Revision: 8 });
  });

  it('reads the task again when the photo completion is refused (409), and says why', async () => {
    jest.mocked(api.completeTaskWithFile).mockRejectedValueOnce(conflict());
    jest.mocked(api.getTask).mockResolvedValue(ok(detail(summary('t1', { State: DepartmentTaskState.Done, Revision: 8 }))));
    expect(await useTasksStore.getState().completeWithPhoto('t1', photo)).toBe(false);
    expect(useTasksStore.getState().actionError?.status).toBe(409);
    await flush();
    expect(api.getTask).toHaveBeenCalledWith(expect.anything(), { id: 't1' });
  });

  it('attaches a photo to the timeline, then reads the task again; images load once into memory', async () => {
    jest.mocked(api.attachTaskFile).mockResolvedValueOnce(ok({ Id: 'f1', TaskId: 't1', Purpose: 1, ContentType: 'image/jpeg', Size: 10, ScanState: 1, NotScanned: false, NameRedacted: false, CreatedOn: '' }));
    jest.mocked(api.getTask).mockResolvedValue(ok(detail()));
    expect(await useTasksStore.getState().attachFile('t1', photo)).toBe(true);
    expect(jest.mocked(api.attachTaskFile).mock.calls[0][1].get('TaskId')).toBe('t1');
    await flush();
    expect(api.getTask).toHaveBeenCalled();

    jest.mocked(api.getTaskFileImage).mockResolvedValueOnce('data:image/jpeg;base64,AAA');
    expect(await useTasksStore.getState().fetchFileImage('f1')).toBe('data:image/jpeg;base64,AAA');
    expect(await useTasksStore.getState().fetchFileImage('f1')).toBe('data:image/jpeg;base64,AAA');
    expect(api.getTaskFileImage).toHaveBeenCalledTimes(1);
    await flush();
    expect(JSON.stringify(persisted(runtime.kv, 'omni-tasks-storage')?.state ?? {})).not.toContain('base64');
  });

  it('turns the module read only when an attachment is refused with 402', async () => {
    useTasksStore.setState({ access: { Offered: true, Writable: true, ReadOnly: false, InDunningGrace: false, HoldsSeat: false, HasManagePermission: false, CanManage: false, IsDepartmentAdmin: false } });
    jest.mocked(api.attachTaskFile).mockRejectedValueOnce(httpError(402));
    expect(await useTasksStore.getState().attachFile('t1', photo)).toBe(false);
    expect(useTasksStore.getState().access?.ReadOnly).toBe(true);
  });
});

describe('tasks store: create with a RequestId', () => {
  it('stores a resubmitted form once and sends every attempt with the same RequestId', async () => {
    runtime.connectivity.setOnline(false);
    const requestId = '0b0e5f3e-1111-4111-8111-111111111111';
    const input = { Title: 'Check SCBA cylinders', Description: 'Bay 1 rack', Priority: 3 };
    const first = await useTasksStore.getState().createTask(input, { requestId });
    await useTasksStore.getState().createTask(input, { requestId });

    expect(first).toEqual({ outcome: 'queued', id: requestId });
    const rows = await runtime.rows();
    expect(rows.map((row) => [row.id, row.type])).toEqual([[requestId, TASK_CREATE_EVENT]]);
    expect(useTasksStore.getState().queued[requestId]).toMatchObject({ kind: 'create', title: 'Check SCBA cylinders', state: 'queued' });

    const created = summary('new-1', { Title: 'Check SCBA cylinders', AudienceKind: 1, AudienceId: 'user-a', ClaimedByUserId: null });
    jest.mocked(api.createTask).mockRejectedValueOnce(networkError()).mockResolvedValueOnce(ok(created));
    // The lanes are read again after the create: the server's lane holds the stored task once.
    jest.mocked(api.getMyTasks).mockImplementation(async (_ctx, params) => ok({ Items: params.lane === 1 ? [created] : [], Total: params.lane === 1 ? 1 : 0, Skip: 0, Take: 50 }));
    runtime.connectivity.setOnline(true);
    await runtime.outbox.drain();
    runtime.clock.advance(60_000);
    await runtime.outbox.drain();
    await flush();

    expect(jest.mocked(api.createTask).mock.calls.map((call) => call[1])).toEqual([
      { ...input, RequestId: requestId },
      { ...input, RequestId: requestId },
    ]);
    expect(await runtime.rows()).toHaveLength(0);
    expect(useTasksStore.getState().queued).toEqual({});
    expect(useTasksStore.getState().lists.mine.items.map((item) => item.Id)).toEqual(['new-1']);
  });

  it('without a payload cipher (web) sends a create with a description online only, with the form’s RequestId', async () => {
    runtime = await createDataTestRuntime({ variant: 'responder' });
    await reset();
    jest.mocked(api.createTask).mockResolvedValueOnce(ok(summary('new-2', { AudienceKind: 1, AudienceId: 'user-a' })));

    const result = await useTasksStore.getState().createTask({ Title: 'x', Description: 'private' }, { requestId: 'req-web' });

    expect(result).toEqual({ outcome: 'sent', id: 'req-web' });
    expect(jest.mocked(api.createTask).mock.calls[0][1]).toMatchObject({ RequestId: 'req-web' });
    expect(await runtime.rows()).toHaveLength(0);
  });
});

describe('tasks store: paging, revisions and caches', () => {
  const page = (ids: string[], Total: number, Skip = 0) => ok({ Items: ids.map((id) => summary(id)), Total, Skip, Take: 50 });

  it('moves the next page’s offset by every row the server sent, even rows the list already holds', async () => {
    jest.mocked(api.getMyTasks).mockResolvedValueOnce(page(['1', '2'], 5));
    await useTasksStore.getState().fetchLane('audiences');
    // The list moved on the server between pages: row 2 comes again.
    jest.mocked(api.getMyTasks).mockResolvedValueOnce(page(['2', '3'], 5, 2));
    await useTasksStore.getState().fetchMoreLane('audiences');

    expect(useTasksStore.getState().lists.audiences).toMatchObject({ skip: 4, hasMore: true });
    expect(useTasksStore.getState().lists.audiences.items.map((item) => item.Id)).toEqual(['1', '2', '3']);

    jest.mocked(api.getMyTasks).mockResolvedValueOnce(page(['4', '5'], 5, 4));
    await useTasksStore.getState().fetchMoreLane('audiences');
    expect(api.getMyTasks).toHaveBeenLastCalledWith(expect.anything(), { lane: 2, skip: 4, take: 50 });
  });

  it('drops a next page that was out while a refresh replaced the list', async () => {
    jest.mocked(api.getMyTasks).mockResolvedValueOnce(page(['1', '2'], 4));
    await useTasksStore.getState().fetchLane('audiences');
    const more = deferred<ReturnType<typeof page>>();
    jest.mocked(api.getMyTasks).mockReturnValueOnce(more.promise);

    const loadingMore = useTasksStore.getState().fetchMoreLane('audiences');
    jest.mocked(api.getMyTasks).mockResolvedValueOnce(page(['5', '1'], 4));
    await useTasksStore.getState().fetchLane('audiences', { bypassCache: true });
    more.settle(page(['3', '4'], 9, 2));
    await loadingMore;

    expect(useTasksStore.getState().lists.audiences.items.map((item) => item.Id)).toEqual(['5', '1']);
    expect(useTasksStore.getState().lists.audiences.total).toBe(4);
  });

  it('acts at the newest revision this device holds: a lane read after the detail can be newer', async () => {
    useTasksStore.setState({
      detailsById: { t1: detail(summary('t1', { State: DepartmentTaskState.Done, Revision: 7 })) },
      lists: { ...useTasksStore.getState().lists, mine: { items: [summary('t1', { State: DepartmentTaskState.Done, Revision: 8 })], total: 1, skip: 1, hasMore: false, loaded: true } },
    });
    jest.mocked(api.verifyTask).mockResolvedValueOnce(ok(summary('t1', { State: DepartmentTaskState.Verified, Revision: 9 })));
    jest.mocked(api.getTask).mockResolvedValue(ok(detail(summary('t1', { State: DepartmentTaskState.Verified, Revision: 9 }))));

    expect(await useTasksStore.getState().runStep('t1', 'verify')).toBe(true);
    expect(api.verifyTask).toHaveBeenCalledWith(expect.anything(), { TaskId: 't1', Revision: 8, Note: null });
  });

  it('keeps room for tasks outside the lists however many listed tasks are held', async () => {
    const listed = Array.from({ length: TASK_DETAILS_MAX }, (_, index) => summary(`listed-${index}`));
    useTasksStore.setState({
      lists: { ...useTasksStore.getState().lists, mine: { items: listed, total: listed.length, skip: listed.length, hasMore: false, loaded: true } },
      detailsById: Object.fromEntries(listed.map((row) => [row.Id, detail(row)])),
    });

    jest.mocked(api.getTask).mockResolvedValueOnce(ok(detail(summary('other'))));
    await useTasksStore.getState().fetchTask('other');

    expect(Object.keys(useTasksStore.getState().detailsById)).toHaveLength(TASK_DETAILS_MAX + 1);
    expect(useTasksStore.getState().detailsById.other).toBeDefined();
  });

  it('counts hydration current only once access, my lane and the categories were read', () => {
    const step = getDataHydrationStep('data.tasks');
    const now = runtime.clock.now();

    useTasksStore.setState({ availability: 'available', fetchedAt: { access: now, mine: now } });
    expect(step.isCurrent()).toBe(false);
    useTasksStore.setState({ fetchedAt: { access: now, mine: now, categories: now } });
    expect(step.isCurrent()).toBe(true);
  });
});

describe('tasks store: refused and discarded steps', () => {
  beforeEach(() => {
    useTasksStore.setState({ detailsById: { t1: detail() }, lists: { ...useTasksStore.getState().lists, audiences: { items: [summary()], total: 1, skip: 1, hasMore: false, loaded: true } } });
  });

  const queuedStepId = (): string => Object.keys(useTasksStore.getState().queued)[0];

  it('a step discarded offline puts back the row and the flags it replaced', async () => {
    runtime.connectivity.setOnline(false);
    await useTasksStore.getState().complete('t1', null);
    expect(useTasksStore.getState().detailsById.t1.Can.CanComplete).toBe(false);

    useTasksStore.getState().revertStep(queuedStepId());

    expect(useTasksStore.getState().detailsById.t1.Task).toMatchObject({ State: DepartmentTaskState.Open, Revision: 3 });
    expect(useTasksStore.getState().detailsById.t1.Can).toEqual(detail().Can);
    expect(useTasksStore.getState().lists.audiences.items[0]).toMatchObject({ State: DepartmentTaskState.Open, Revision: 3 });
  });

  it('never puts a refused step’s base over a server copy read since, even at the revision the step predicted', async () => {
    runtime.connectivity.setOnline(false);
    await useTasksStore.getState().claim('t1');
    // Another member changed the task first: the server's copy is at revision 4, the one the claim predicted.
    const theirs = detail(summary('t1', { State: DepartmentTaskState.Blocked, ClaimedByUserId: 'user-b', Revision: 4 }), { Can: can() });
    jest.mocked(api.getTask).mockResolvedValueOnce(ok(theirs));
    await useTasksStore.getState().fetchTask('t1', { bypassCache: true });

    useTasksStore.getState().revertStep(queuedStepId());

    expect(useTasksStore.getState().detailsById.t1.Task).toMatchObject({ State: DepartmentTaskState.Blocked, ClaimedByUserId: 'user-b', Revision: 4 });
    expect(useTasksStore.getState().lists.audiences.items[0]).toMatchObject({ ClaimedByUserId: 'user-b', Revision: 4 });
  });

  it('dead-letters a step refused on its first attempt, even when the timeline holds the same step by this member just before', async () => {
    jest.mocked(api.completeTask).mockRejectedValueOnce(conflict());

    const earlier = detail(summary('t1', { State: DepartmentTaskState.Done, Revision: 5 }), {
      Can: can(),
      Timeline: [{ Id: 'e1', Kind: DepartmentTaskEventKind.Completed, Step: 0, ActorUserId: 'user-a', NoteRedacted: false, On: new Date(runtime.clock.now() - 60_000).toISOString() }],
    });

    jest.mocked(api.getTask).mockResolvedValue(ok(earlier));
    jest.mocked(api.getMyTasks).mockResolvedValue(ok({ Items: [], Total: 0, Skip: 0, Take: 50 }));

    const result = await useTasksStore.getState().complete('t1', null);
    await flush();

    expect(result.outcome).toBe('rejected');
    expect(Object.values(useTasksStore.getState().queued)).toEqual([expect.objectContaining({ step: 'complete', state: 'rejected' })]);
  });
});

describe('tasks store: answers that land after a reset', () => {
  const writable = { Offered: true, Writable: true, ReadOnly: false, InDunningGrace: false, HoldsSeat: true, HasManagePermission: true, CanManage: true, IsDepartmentAdmin: false };

  it('ignores a read from before a reset that answers 404 TasksUnavailable', async () => {
    const pending = deferred<never>();
    jest.mocked(api.getMyTasks).mockReturnValueOnce(pending.promise);

    const read = useTasksStore.getState().fetchLane('mine');
    await reset();
    useTasksStore.setState({ availability: 'available', lists: { ...useTasksStore.getState().lists, mine: { items: [summary('t7')], total: 1, skip: 1, hasMore: false, loaded: true } } });
    pending.fail(new ApiError({ kind: 'http', status: 404, problemType: 'department_task_TasksUnavailable' }));
    await read;

    expect(useTasksStore.getState().availability).toBe('available');
    expect(useTasksStore.getState().lists.mine.items.map((item) => item.Id)).toEqual(['t7']);
  });

  it('drops an online step that settles after sign-out: no error, no read-only switch and no read for the next session', async () => {
    useTasksStore.setState({ access: writable, detailsById: { t1: detail(summary('t1', { State: DepartmentTaskState.Done, Revision: 6 })) } });
    const pending = deferred<never>();
    jest.mocked(api.verifyTask).mockReturnValueOnce(pending.promise);

    const step = useTasksStore.getState().runStep('t1', 'verify');
    await reset();
    useTasksStore.setState({ access: writable });
    pending.fail(httpError(402));

    expect(await step).toBe(false);
    expect(useTasksStore.getState()).toMatchObject({ access: writable, actionError: null });
    await flush();
    expect(api.getTask).not.toHaveBeenCalled();
  });

  it('keeps a task created or commented on before a session change out of the next session, and reads nothing for it', async () => {
    const signOut = async () => {
      await reset();
      runtime.setScope({ ...scopeA, userId: 'user-b' });
    };

    jest.mocked(api.createTask).mockImplementationOnce(async () => {
      await signOut();

      return ok(summary('new-3', { AudienceKind: 1, AudienceId: 'user-a' }));
    });
    await expect(useTasksStore.getState().createTask({ Title: 'Check SCBA cylinders' }, { requestId: 'req-late' })).resolves.toMatchObject({ outcome: 'sent' });

    runtime.setScope(scopeA);
    jest.mocked(api.commentOnTask).mockImplementationOnce(async () => {
      await signOut();

      return ok(detail(summary(), { Timeline: [{ Id: 'e9', Kind: DepartmentTaskEventKind.Commented, Step: 0, ActorUserId: 'user-a', Note: 'On my way', NoteRedacted: false, On: '2026-10-31T10:05:00' }] }));
    });
    await expect(useTasksStore.getState().comment('t1', 'On my way')).resolves.toMatchObject({ outcome: 'sent' });
    await flush();

    expect(useTasksStore.getState()).toMatchObject({ detailsById: {}, queued: {}, pendingComments: {} });
    expect(useTasksStore.getState().lists.mine.items).toEqual([]);
    expect(useTasksStore.getState().lists.created.items).toEqual([]);
    expect(api.getMyTasks).not.toHaveBeenCalled();
    expect(api.getTask).not.toHaveBeenCalled();
  });

  it('keeps a queued step’s answer from an earlier session out of the next session’s rows', async () => {
    useTasksStore.setState({ detailsById: { t1: detail() } });
    const answer = deferred<ReturnType<typeof ok<DepartmentTaskSummary>>>();
    jest.mocked(api.claimTask).mockReturnValueOnce(answer.promise);

    const sending = useTasksStore.getState().claim('t1');
    await flush();
    await reset();
    runtime.setScope({ ...scopeA, userId: 'user-b' });
    useTasksStore.setState({ detailsById: { t1: detail() } });
    answer.settle(ok(summary('t1', { State: DepartmentTaskState.InProgress, ClaimedByUserId: 'user-a', Revision: 4 })));
    await sending;
    await flush();

    expect(useTasksStore.getState().detailsById.t1.Task).toMatchObject({ State: DepartmentTaskState.Open, Revision: 3 });
    expect(api.getTask).not.toHaveBeenCalled();
  });
});

describe('tasks store: optimistic copies and refused chains', () => {
  const list = (rows: DepartmentTaskSummary[]) => ({ items: rows, total: rows.length, skip: rows.length, hasMore: false, loaded: true });

  const queuedIds = (): string[] =>
    Object.values(useTasksStore.getState().queued)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((marker) => marker.id);

  /** What the step handler's rollback does to the refused step's marker. */
  const markRefused = (id: string) => {
    const marker = useTasksStore.getState().queued[id];

    useTasksStore.getState().revertStep(id);
    useTasksStore.getState().setQueued(id, { ...marker, previous: undefined, previousCan: undefined, restoreTo: undefined, restoreCan: undefined, state: 'rejected' });
  };

  beforeEach(() => {
    useTasksStore.setState({ detailsById: { t1: detail() }, lists: { ...useTasksStore.getState().lists, mine: list([summary()]), board: list([summary()]) } });
  });

  it('a board read of another edit at the predicted revision changes only the board’s copy; a refusal puts back the others', async () => {
    runtime.connectivity.setOnline(false);
    await useTasksStore.getState().claim('t1');
    const [claimId] = queuedIds();
    jest.mocked(api.getTaskBoard).mockResolvedValueOnce(ok({ Items: [summary('t1', { State: DepartmentTaskState.Blocked, ClaimedByUserId: 'user-b', Revision: 4 })], Total: 1, Skip: 0, Take: 50 }));
    await useTasksStore.getState().fetchBoard();

    useTasksStore.getState().revertStep(claimId);

    const state = useTasksStore.getState();
    expect(state.detailsById.t1.Task).toMatchObject({ State: DepartmentTaskState.Open, Revision: 3 });
    expect(state.lists.mine.items[0]).toMatchObject({ State: DepartmentTaskState.Open, Revision: 3 });
    expect(state.lists.board.items[0]).toMatchObject({ State: DepartmentTaskState.Blocked, ClaimedByUserId: 'user-b', Revision: 4 });
  });

  it('two refused steps in a row put back the last server copy and its flags, never the first step’s row', async () => {
    runtime.connectivity.setOnline(false);
    await useTasksStore.getState().claim('t1');
    await useTasksStore.getState().complete('t1', null);
    const [claimId, completeId] = queuedIds();

    markRefused(claimId);
    markRefused(completeId);

    const state = useTasksStore.getState();
    expect(state.detailsById.t1.Task).toMatchObject({ State: DepartmentTaskState.Open, Revision: 3 });
    expect(state.detailsById.t1.Task.ClaimedByUserId ?? null).toBeNull();
    expect(state.detailsById.t1.Can).toEqual(detail().Can);
    expect(state.lists.mine.items[0]).toMatchObject({ State: DepartmentTaskState.Open, Revision: 3 });
  });

  it('a step taken on a server copy keeps that copy as its base when an earlier step at the revision before is refused', async () => {
    runtime.connectivity.setOnline(false);
    await useTasksStore.getState().claim('t1');
    const [claimId] = queuedIds();
    // Another device's change reaches every copy at revision 4 (the one the claim predicted); a block is taken on it.
    const confirmed = summary('t1', { State: DepartmentTaskState.InProgress, ClaimedByUserId: 'user-b', Revision: 4 });
    jest.mocked(api.getTask).mockResolvedValueOnce(ok(detail(confirmed, { Can: can({ CanBlock: true }) })));
    await useTasksStore.getState().fetchTask('t1', { bypassCache: true });
    await useTasksStore.getState().block('t1', null);
    const blockId = queuedIds().find((id) => id !== claimId) ?? '';

    markRefused(claimId);
    markRefused(blockId);

    expect(useTasksStore.getState().detailsById.t1.Task).toMatchObject({ State: DepartmentTaskState.InProgress, ClaimedByUserId: 'user-b', Revision: 4 });
  });

  it('a refusal of the later step while the earlier one waits puts back the earlier step’s row', async () => {
    runtime.connectivity.setOnline(false);
    await useTasksStore.getState().claim('t1');
    await useTasksStore.getState().complete('t1', null);
    const [, completeId] = queuedIds();

    markRefused(completeId);

    expect(useTasksStore.getState().detailsById.t1.Task).toMatchObject({ State: DepartmentTaskState.InProgress, ClaimedByUserId: 'user-a', Revision: 4 });
  });
});

describe('tasks store: uploads and offline preparation across a session change', () => {
  const photo = { uri: 'file:///photo.jpg', name: 'task-T-1.jpg', type: 'image/jpeg' };

  it('never sends a photo prepared for an earlier session with the next one’s sign-in', async () => {
    useTasksStore.setState({ detailsById: { t1: detail(summary('t1', { State: DepartmentTaskState.InProgress, Revision: 7 })) } });

    const completing = useTasksStore.getState().completeWithPhoto('t1', photo);
    const attaching = useTasksStore.getState().attachFile('t1', photo);
    await reset();

    expect(await completing).toBe(false);
    expect(await attaching).toBe(false);
    expect(api.completeTaskWithFile).not.toHaveBeenCalled();
    expect(api.attachTaskFile).not.toHaveBeenCalled();
    expect(useTasksStore.getState().actionError).toBeNull();
  });

  it('ages out a stored "unavailable" for offline preparation like the other answers', async () => {
    const step = getDataHydrationStep('data.tasks');
    jest.mocked(api.getTasksAccess).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 404 }));

    await useTasksStore.getState().fetchAccess();
    expect(useTasksStore.getState().availability).toBe('unavailable');
    expect(step.isCurrent()).toBe(true);

    runtime.clock.advance(HYDRATION_MAX_AGE_MS + 1);
    expect(step.isCurrent()).toBe(false);
  });
});

describe('tasks store: device data written by an earlier version', () => {
  it('v0 → v1: a step that owned a task’s row owns each cached copy of it; the rest of the blob is kept', () => {
    const v0: PersistedTasksAnyVersion = { ...useTasksStore.getState(), availability: 'available', projectedBy: { t1: 'evt-1' } };
    const migrated = migrateTasksStorage(v0, 0);

    expect(migrated.availability).toBe('available');
    expect(migrated.projectedBy).toEqual({ t1: { detail: 'evt-1', mine: 'evt-1', audiences: 'evt-1', created: 'evt-1', board: 'evt-1' } });
    expect(migrateTasksStorage(null, 0).projectedBy).toEqual({});
  });
});
