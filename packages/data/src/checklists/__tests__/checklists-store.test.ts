import { completeChecklistRun, getChecklistRun, saveChecklistRunProgress, startChecklistRun } from '@resgrid/api';
import type { ChecklistInput, ChecklistRun } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';
import { createTestPayloadCipher } from '@resgrid/offline/testing';

import { createDataTestRuntime, type DataTestRuntime, flush, httpError, networkError, ok, persisted } from '../../__tests__/helpers';
import { toDataError } from '../../core/errors';
import { ALL_DATA_OUTBOX_HANDLERS } from '../../offline-scope/register';
import { currentRevision, useChecklistsStore } from '../checklists-store';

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

describe('saves queued one after another (own revisions)', () => {
  const sentRevisions = (mock: typeof saveChecklistRunProgress) => jest.mocked(mock).mock.calls.map(([, body]) => body.Input?.Revision);
  const saved = (Revision: number): ChecklistRun => ({ ...preview, Revision, IsPreview: false });

  beforeEach(() => {
    jest.mocked(startChecklistRun).mockResolvedValue(serverRun(1));
    jest.mocked(saveChecklistRunProgress).mockResolvedValue(serverRun(2));
    jest.mocked(completeChecklistRun).mockResolvedValue(serverRun(3));
  });

  it('sends a submit queued behind a draft at the revision that draft produced, not the one the sheet was opened at', async () => {
    runtime.connectivity.setOnline(false);
    await useChecklistsStore.getState().saveRun(preview, answers('a'), false);
    runtime.clock.advance(1000);
    await useChecklistsStore.getState().saveRun(preview, answers('b'), true);
    runtime.connectivity.setOnline(true);
    await runtime.outbox.drain();

    expect(sentRevisions(saveChecklistRunProgress)).toEqual([1]);
    expect(sentRevisions(completeChecklistRun)).toEqual([2]);
    expect(await runtime.rows()).toEqual([]);
    expect(useChecklistsStore.getState().revisionSteps).toEqual({});
  });

  it('keeps the steps across a restart, so a submit still queued then is not refused', async () => {
    await useChecklistsStore.getState().saveRun(preview, answers('a'), false);
    expect(persisted(runtime.kv, 'omni-checklists-storage')?.state.revisionSteps).toEqual({
      'run-9': [
        { from: 0, to: 1, queuedAt: runtime.clock.now() },
        { from: 1, to: 2, queuedAt: runtime.clock.now() },
      ],
    });
  });

  it('reports a save the background pass took first as sent, with the run the server now holds', async () => {
    const enqueue = runtime.outbox.enqueue.bind(runtime.outbox);

    jest.spyOn(runtime.outbox, 'enqueue').mockImplementation(async (input) => {
      const queued = await enqueue(input);
      await runtime.outbox.drain();

      return queued;
    });

    expect(await useChecklistsStore.getState().saveRun(preview, answers('a'), false)).toMatchObject({ outcome: 'sent', run: { Revision: 2 } });
  });

  it('still refuses a run changed elsewhere, as a conflict', async () => {
    jest.mocked(saveChecklistRunProgress).mockRejectedValueOnce(httpError(409));
    expect(await useChecklistsStore.getState().saveRun(saved(4), { ...answers('a'), Revision: 4 }, false)).toMatchObject({ outcome: 'rejected', run: null, error: { code: 'conflict' } });
  });

  it('never overwrites with a run resumed at a later revision', async () => {
    jest.mocked(startChecklistRun).mockResolvedValue(serverRun(5));
    await useChecklistsStore.getState().saveRun(preview, answers('a'), false);
    expect(sentRevisions(saveChecklistRunProgress)).toEqual([0]);
  });

  it('follows only writes queued before it, so an old refused save never replaces newer answers', () => {
    const steps = [
      { from: 3, to: 4, queuedAt: 200 },
      { from: 4, to: 5, queuedAt: 300 },
    ];

    expect(currentRevision(steps, 3, 400)).toBe(5);
    expect(currentRevision(steps, 3, 100)).toBe(3);
    expect(currentRevision(steps, 7, 400)).toBe(7);
  });
});

describe('without a payload cipher (web, Electron): saves go online only', () => {
  beforeEach(async () => {
    runtime = await createDataTestRuntime({ variant: 'responder', handlers: ALL_DATA_OUTBOX_HANDLERS });
    jest.mocked(startChecklistRun).mockResolvedValue(serverRun(1));
    jest.mocked(saveChecklistRunProgress).mockResolvedValue(serverRun(2));
    jest.mocked(completeChecklistRun).mockResolvedValue(serverRun(2));
  });

  it.each([
    ['progress', false, saveChecklistRunProgress],
    ['a submit', true, completeChecklistRun],
  ])('sends %s of a previewed run at the revision its start produced', async (_what, submit, send) => {
    expect(await useChecklistsStore.getState().saveRun(preview, answers('a'), submit)).toMatchObject({ outcome: 'sent', run: { Revision: 2 } });
    expect(startChecklistRun).toHaveBeenCalledTimes(1);
    expect(jest.mocked(send).mock.calls.map(([, body]) => body.Input?.Revision)).toEqual([1]);
    expect(useChecklistsStore.getState().revisionSteps['run-9'] === undefined).toBe(submit);
  });

  it('sends the save tried again after a failure at the revision the start produced', async () => {
    jest.mocked(saveChecklistRunProgress).mockRejectedValueOnce(networkError());
    expect(await useChecklistsStore.getState().saveRun(preview, answers('a'), false)).toMatchObject({ outcome: 'rejected' });
    expect(await useChecklistsStore.getState().saveRun(preview, answers('a'), false)).toMatchObject({ outcome: 'sent' });
    expect(startChecklistRun).toHaveBeenCalledTimes(1);
    expect(jest.mocked(saveChecklistRunProgress).mock.calls.map(([, body]) => body.Input?.Revision)).toEqual([1, 1]);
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
