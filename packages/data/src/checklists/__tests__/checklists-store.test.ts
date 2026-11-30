import { completeChecklistRun, getChecklistRun, saveChecklistRunProgress, startChecklistRun } from '@resgrid/api';
import type { ChecklistInput, ChecklistRun } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';
import { createTestPayloadCipher } from '@resgrid/offline/testing';

import { createDataTestRuntime, type DataTestRuntime, flush, httpError, networkError, ok } from '../../__tests__/helpers';
import { toDataError } from '../../core/errors';
import { ALL_DATA_OUTBOX_HANDLERS } from '../../offline-scope/register';
import { useChecklistsStore } from '../checklists-store';

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  completeChecklistRun: jest.fn(),
  getChecklistRun: jest.fn(),
  saveChecklistRunProgress: jest.fn(),
  startChecklistRun: jest.fn(),
}));

// SAFETY: a test double: it carries only the run fields the store reads to start and save a previewed occurrence.
const preview = { Id: 'run-9', OccurrenceId: 'occ-1', DefinitionId: 'def-1', VersionId: 'ver-1', Revision: 0, IsPreview: true, Target: { Type: 1, Id: '10', Name: 'Engine 1' } } as ChecklistRun;

const answers = (value: string): ChecklistInput => ({ Revision: 0, Answers: [{ ItemId: 'i1', Status: 1, Value: value }] });

// SAFETY: a test double: the v4 envelope the store unwraps, with only the run fields the test checks.
const serverRun = (Revision: number) => ok({ Id: 'run-9', Revision, IsPreview: false }) as never;

let runtime: DataTestRuntime;

beforeEach(async () => {
  jest.clearAllMocks();
  runtime = await createDataTestRuntime({ variant: 'responder', handlers: ALL_DATA_OUTBOX_HANDLERS, cipher: createTestPayloadCipher() });
  await defaultResetRegistry.getStoreResets().get('data.checklists')?.('logout');
});

describe('checklist run start (RF-1)', () => {
  it('queues the start again on the next save when queuing it failed', async () => {
    runtime.connectivity.setOnline(false);
    jest.spyOn(runtime.outbox, 'enqueue').mockRejectedValueOnce(new Error('storage full'));
    await expect(useChecklistsStore.getState().saveRun(preview, answers('a'), false)).rejects.toThrow('storage full');
    expect(await runtime.rows()).toEqual([]);

    await useChecklistsStore.getState().saveRun(preview, answers('b'), false);
    expect((await runtime.rows()).map((row) => row.type)).toEqual(['checklists.run.start', 'checklists.run.save']);
  });

  it('queues the start again after the server refused it for good', async () => {
    runtime.connectivity.setOnline(false);
    await useChecklistsStore.getState().saveRun(preview, answers('a'), false);
    jest.mocked(startChecklistRun).mockRejectedValueOnce(httpError(400));
    jest.mocked(saveChecklistRunProgress).mockRejectedValueOnce(httpError(404));
    runtime.connectivity.setOnline(true);
    await runtime.outbox.drain();
    await flush();
    expect(startChecklistRun).toHaveBeenCalledTimes(1);

    jest.mocked(startChecklistRun).mockResolvedValue(serverRun(1));
    jest.mocked(saveChecklistRunProgress).mockResolvedValue(serverRun(2));
    await useChecklistsStore.getState().saveRun(preview, answers('b'), false);
    await flush();
    expect(startChecklistRun).toHaveBeenCalledTimes(2);
    expect(jest.mocked(startChecklistRun).mock.invocationCallOrder[1]).toBeLessThan(jest.mocked(saveChecklistRunProgress).mock.invocationCallOrder[1]);
    expect(completeChecklistRun).not.toHaveBeenCalled();
  });
});

describe('reading a run', () => {
  it('throws a failed read when nothing is held, so it is never taken for "no run"; keeps the held copy otherwise', async () => {
    jest.mocked(getChecklistRun).mockRejectedValueOnce(networkError());

    const failed = await useChecklistsStore
      .getState()
      .fetchRun('run-9', undefined, { bypassCache: true })
      .then(
        () => null,
        (error: Error) => toDataError(error)
      );

    expect(failed).toMatchObject({ code: 'network' });

    // SAFETY: a test double: the v4 envelope of an answer with no run, the only field the store reads being Data.
    jest.mocked(getChecklistRun).mockResolvedValueOnce(ok(null) as never);
    expect(await useChecklistsStore.getState().fetchRun('run-9', undefined, { bypassCache: true })).toBeNull();

    useChecklistsStore.setState({ runsById: { 'run-9': preview } });
    jest.mocked(getChecklistRun).mockRejectedValueOnce(httpError(503));
    expect(await useChecklistsStore.getState().fetchRun('run-9', undefined, { bypassCache: true })).toBe(preview);
  });
});
