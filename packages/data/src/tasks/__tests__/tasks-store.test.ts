import * as api from '@resgrid/api';
import { ApiError } from '@resgrid/api';
import { type DepartmentTaskDetail, DepartmentTaskEventKind, type DepartmentTaskPermissions, DepartmentTaskState, type DepartmentTaskSummary } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';
import { createTestPayloadCipher } from '@resgrid/offline/testing';

import { createDataTestRuntime, type DataTestRuntime, flush, httpError, networkError, ok, persisted } from '../../__tests__/helpers';
import { commentAlreadyPosted, permissionsAfterStep, stepAlreadyApplied, summaryAfterStep, TASK_REPLAY_CLOCK_SKEW_MS, withoutPrivateText } from '../task-steps';
import { boardQueryFor, isTasksUnavailable, TASK_COMMENT_EVENT, TASK_CREATE_EVENT, TASK_STEP_EVENT, taskOrderKey, useTasksStore } from '../tasks-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    getTasksAccess: jest.fn(),
    getMyTasks: jest.fn(),
    getTaskBoard: jest.fn(),
    getTask: jest.fn(),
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
