import { createTestContext, lastRequest, ok } from '../../__tests__/helpers';
import * as api from '../../index';

const body = (config: { data?: unknown }) => JSON.parse(String(config.data));

describe('Workforce Pro tasks (Tasks v4)', () => {
  it('reads access, my lanes with repeated states, the board, counts, a task by path id, categories, record work and crews', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getTasksAccess(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Tasks/GetAccess' });
    await api.getMyTasks(ctx, { lane: 2, states: [1, 3], skip: 50, take: 50 });
    expect(lastRequest(adapter).url).toBe('/Tasks/GetMyTasks?lane=2&states=1&states=3&skip=50&take=50');
    await api.getTaskBoard(ctx, { overdueOnly: true });
    expect(lastRequest(adapter).url).toBe('/Tasks/GetBoard?overdueOnly=true');
    await api.getTaskBoardCounts(ctx);
    expect(lastRequest(adapter).url).toBe('/Tasks/GetBoardCounts');
    await api.getTask(ctx, { id: '0f4c7b1e-1111-4111-8111-111111111111' });
    expect(lastRequest(adapter).url).toBe('/Tasks/GetTask/0f4c7b1e-1111-4111-8111-111111111111');
    await api.getTaskCategories(ctx);
    expect(lastRequest(adapter).url).toBe('/Tasks/GetCategories');
    await api.getTaskRecordWork(ctx);
    expect(lastRequest(adapter).url).toBe('/Tasks/GetRecordWork');
    await api.getTaskCrews(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Tasks/GetCrews' });
  });

  it('posts create with its RequestId, each step at the revision read, reassign and comment as JSON', async () => {
    const { ctx, adapter } = createTestContext();

    await api.createTask(ctx, { Title: 'Restock bay 2', RequestId: 'req-1' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Tasks/CreateTask' });
    expect(body(lastRequest(adapter))).toEqual({ Title: 'Restock bay 2', RequestId: 'req-1' });

    for (const [action, path] of [
      [api.claimTask, '/Tasks/Claim'],
      [api.releaseTask, '/Tasks/Release'],
      [api.startTask, '/Tasks/Start'],
      [api.blockTask, '/Tasks/Block'],
      [api.unblockTask, '/Tasks/Unblock'],
      [api.completeTask, '/Tasks/Complete'],
      [api.verifyTask, '/Tasks/Verify'],
      [api.returnTask, '/Tasks/Return'],
      [api.cancelTask, '/Tasks/Cancel'],
      [api.reopenTask, '/Tasks/Reopen'],
    ] as const) {
      await action(ctx, { TaskId: 't1', Revision: 4, Note: 'why' });
      expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: path });
      expect(body(lastRequest(adapter))).toEqual({ TaskId: 't1', Revision: 4, Note: 'why' });
    }

    await api.editTask(ctx, { TaskId: 't1', Title: 'x', Priority: 2, Revision: 5 });
    expect(lastRequest(adapter).url).toBe('/Tasks/EditTask');
    await api.reassignTask(ctx, { TaskId: 't1', Revision: 5, AudienceKind: 3, AudienceId: '12' });
    expect(body(lastRequest(adapter))).toEqual({ TaskId: 't1', Revision: 5, AudienceKind: 3, AudienceId: '12' });
    await api.commentOnTask(ctx, { TaskId: 't1', Note: 'On my way' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Tasks/Comment' });
  });

  it('sends completion and attachment photos as multipart and reads a photo back as a data URI (SM10b)', async () => {
    const { ctx, adapter } = createTestContext();
    const form = new FormData();

    await api.completeTaskWithFile(ctx, form);
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Tasks/CompleteWithFile', data: form });
    await api.attachTaskFile(ctx, form);
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Tasks/AttachFile', data: form });

    adapter.mockImplementationOnce(async (config) => ok(config, new Uint8Array([102, 111, 111]).buffer, 200, { 'content-type': 'image/jpeg' }));
    await expect(api.getTaskFileImage(ctx, 'f1')).resolves.toBe('data:image/jpeg;base64,Zm9v');
    expect(lastRequest(adapter)).toMatchObject({ url: '/Tasks/GetFile/f1', responseType: 'arraybuffer' });
    adapter.mockImplementationOnce(async (config) => ok(config, new Uint8Array([1]).buffer, 200, { 'content-type': 'application/pdf' }));
    await expect(api.getTaskFileImage(ctx, 'f2')).rejects.toThrow('Unsupported image');
  });
});
