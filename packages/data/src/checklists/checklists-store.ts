import { attestChecklistRun, completeChecklistRun, deleteChecklistRunFile, getChecklistAccess, getChecklistRun, saveChecklistRunProgress, startChecklistRun } from '@resgrid/api';
import type { ChecklistAccess, ChecklistCommandInput, ChecklistInput, ChecklistRun, ChecklistStartInput, ChecklistWitnessInput } from '@resgrid/models';
import { ProtectedPayloadError } from '@resgrid/offline';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { refreshBadgeCountsSoon } from '../badge-counts/badge-counts-store';
import { assertV4Success, unwrapItem } from '../core/envelope';
import { type DataError, DataReadError, toDataError } from '../core/errors';
import { defineDataHandler, drainOrderGroup, submitWrite, type WriteOutcome } from '../core/outbox';
import { dataPersistOptions, registerPersistedStore } from '../core/persist';
import { registerDataStoreReset } from '../core/reset';
import { dataNow, getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

type ChecklistsSlice = 'access' | 'run';

export const CHECKLIST_RUN_SAVE_EVENT = 'checklists.run.save';

/** RF-1: creates the server run for a previewed occurrence or a local on-demand run, queued ahead of its first save. */
export const CHECKLIST_RUN_START_EVENT = 'checklists.run.start';

export interface ChecklistRunStartPayload {
  runId: string;
  input: ChecklistStartInput;
}

/**
 * RF-1 (readiness RDY0a): the StartChecklistRun command for a run Core does not hold yet, or null when it does. A previewed
 * scheduled occurrence starts with its occurrence; a local on-demand run starts pinned to the published version it was opened
 * on. Either way the client run id is the CompletionId, so a replayed start resumes the same run (Core is idempotent on it).
 */
export const checklistStartInput = (run: ChecklistRun): ChecklistStartInput | null => {
  if (!run.IsPreview) return null;

  return run.OccurrenceId ? { OccurrenceId: run.OccurrenceId, CompletionId: run.Id } : { DefinitionId: run.DefinitionId, VersionId: run.VersionId, TargetId: run.Target?.Id ?? null, CompletionId: run.Id };
};

/** Runs whose start was queued in this app session, so later saves do not queue it again (a repeat would only be idempotent noise). */
const queuedStarts = new Set<string>();

export interface ChecklistRunSavePayload {
  runId: string;
  input: ChecklistInput;
  /** CompleteChecklistRun rather than SaveChecklistRunProgress. */
  submit: boolean;
}

export interface ChecklistRunSaveOutcome {
  outcome: WriteOutcome;
  /** The run as the server now holds it, when it answered. */
  run: ChecklistRun | null;
  /** Why the server refused it (`rejected`). */
  error?: DataError | null;
}

/** One of this member's own writes moved a run from revision `from` to `to`. */
interface ChecklistRevisionStep {
  from: number;
  to: number;
  /** When that write was queued: only writes queued later know about its answers. */
  queuedAt: number;
}

/** Runs whose own revision steps are kept (retention); a submitted run's are dropped at once. */
const MAX_REVISION_RUNS = 50;

/**
 * The revision a queued save goes out with. Saves queued one after another (a draft, then the submit) all carry the revision the
 * sheet was opened at, but each delivered one moves the run on, so the next would be refused as changed (409) by the member's own
 * earlier save. It follows the steps made by this device's own earlier writes only: a run changed elsewhere still answers 409, and
 * so does an old refused save tried again after newer ones.
 */
export const currentRevision = (steps: readonly ChecklistRevisionStep[], revision: number, queuedAt: number): number => {
  let current = revision;

  for (const step of steps) {
    if (step.from === current && step.queuedAt <= queuedAt) current = step.to;
  }

  return current;
};

/**
 * Readiness checklists (Responder/Unit). Run saves go through the outbox as protected (encrypted) events, ordered
 * per run, with progress saves coalesced so only the newest unsent draft replays (plan §8.5). TODO: import the legacy
 * ciphertext vault (`checklists-ciphertext-v1`) and the due list/history reads (still in the checklists feature).
 */
interface ChecklistsData extends SliceMeta<ChecklistsSlice> {
  access: ChecklistAccess | null;
  runsById: Record<string, ChecklistRun>;
  actionError: DataError | null;
  /** Revision steps of this device's own delivered writes, per run, oldest first (numbers only, no answers). */
  revisionSteps: Record<string, ChecklistRevisionStep[]>;
}

export interface ChecklistsState extends ChecklistsData {
  fetchAccess: (options?: FetchOptions) => Promise<void>;
  /**
   * A run (fresh with `bypassCache`): null when the server has none for this person; the held copy when the read fails; a
   * `DataReadError` (read it with `toDataError`) when the read fails with nothing held.
   */
  fetchRun: (id: string, occurrenceId?: string, options?: FetchOptions) => Promise<ChecklistRun | null>;
  startRun: (input: ChecklistStartInput) => Promise<ChecklistRun | null>;
  attestRun: (input: ChecklistWitnessInput) => Promise<ChecklistRun | null>;
  /** Saves progress or submits a run the server already knows (start it first with `startRun`). */
  saveRun: (run: ChecklistRun, input: ChecklistInput, submit: boolean) => Promise<ChecklistRunSaveOutcome>;
  /** Removes one evidence file from an open run (online only: evidence lives on the server). */
  deleteRunFile: (input: ChecklistCommandInput) => Promise<ChecklistRun | null>;
  /** The server's copy after a delivered save (outbox handler). */
  applySavedRun: (run: ChecklistRun) => void;
  /** Remembers that this device's own write moved a run on, for its saves still queued at the earlier revision. */
  recordRevisionStep: (runId: string, step: ChecklistRevisionStep) => void;
  forgetRevisionSteps: (runId: string) => void;
}

const initialData = (): ChecklistsData => {
  queuedStarts.clear();

  return { ...emptySliceMeta<ChecklistsSlice>(), access: null, runsById: {}, actionError: null, revisionSteps: {} };
};

let runner: SliceRunner<ChecklistsSlice, ChecklistsState>;

export const useChecklistsStore = create<ChecklistsState>()(
  persist(
    (set, get) => {
      runner = createSliceRunner<ChecklistsSlice, ChecklistsState>('checklists', set);

      const keepRun = (run: ChecklistRun | null) => {
        if (run) set((state) => ({ runsById: { ...state.runsById, [run.Id]: run } }));

        return run;
      };

      const act = async (fn: () => Promise<ChecklistRun | null>): Promise<ChecklistRun | null> => {
        set({ actionError: null });

        try {
          const run = keepRun(await fn());

          // Starting, signing or completing a check moves the due-checklists badge.
          refreshBadgeCountsSoon();

          return run;
        } catch (error) {
          set({ actionError: toDataError(error) });

          return null;
        }
      };

      return {
        ...initialData(),
        fetchAccess: async () => {
          await runner.run(
            'access',
            async () => unwrapItem(await getChecklistAccess(getDataApiContext())),
            (access) => ({ access })
          );
        },
        fetchRun: async (id, occurrenceId, options) => {
          const cached = get().runsById[id];

          if (cached && !options?.bypassCache) return cached;

          const result = await runner.run(
            'run',
            async () => unwrapItem(await getChecklistRun(getDataApiContext(), occurrenceId ? { occurrenceId } : { id })),
            (run, state) => (run ? { runsById: { ...state.runsById, [run.Id]: run } } : {}),
            {
              flightKey: `run:${id}`,
            }
          );

          if (result.ok) return result.value;

          if (cached) return cached;

          // Nothing held to show: a read that failed (offline, a server error) is thrown, so a caller never takes it for "no run".
          if (!result.stale && result.error) throw new DataReadError(result.error);

          return null;
        },
        startRun: (input) => act(async () => unwrapItem(assertV4Success(await startChecklistRun(getDataApiContext(), input)))),
        attestRun: (input) => act(async () => unwrapItem(assertV4Success(await attestChecklistRun(getDataApiContext(), input)))),
        saveRun: async (run, input, submit) => {
          set({ actionError: null });
          const payload: ChecklistRunSavePayload = { runId: run.Id, input, submit };
          // RF-1: Core has no run for a preview yet; start it first in the same order group, so offline the start replays
          // ahead of the save (a save of an unknown run answers 404 and would be dead-lettered).
          const known = get().runsById[run.Id];
          const start = known && !known.IsPreview ? null : checklistStartInput(run);

          if (start && !queuedStarts.has(run.Id)) {
            queuedStarts.add(run.Id);

            try {
              await submitWrite<ChecklistRunStartPayload>({ type: CHECKLIST_RUN_START_EVENT, payload: { runId: run.Id, input: start }, orderKey: `checklist-run:${run.Id}` }, { deliverNow: false });
            } catch (error) {
              // Nothing was queued: the next save queues the start again.
              queuedStarts.delete(run.Id);
              throw error;
            }
          }

          try {
            const { outcome, error } = await submitWrite<ChecklistRunSavePayload>({
              type: CHECKLIST_RUN_SAVE_EVENT,
              payload,
              orderKey: `checklist-run:${run.Id}`,
              // A newer unsent draft replaces an older one; a submit never coalesces with drafts.
              coalesceKey: submit ? undefined : `checklist-run-progress:${run.Id}`,
              protected: true,
            });

            // The due-checklists badge moves when the outbox delivers a submit (`checklistRunSaveHandler.afterAck`), now or
            // after it was queued.
            return { outcome, run: outcome === 'sent' ? (get().runsById[run.Id] ?? null) : null, error };
          } catch (error) {
            // No payload cipher (web has no secure key store): answers may be protected, so they are never written to
            // the device unencrypted — send online only.
            if (!(error instanceof ProtectedPayloadError)) throw error;

            const saved = await act(async () => {
              // RF-1 online path: make sure the run exists before sending the save directly.
              if (start) await drainOrderGroup(`checklist-run:${run.Id}`);

              // That start, queued just before this save, moved the run on from the preview's revision.
              return sendChecklistRunSave(atCurrentRevision(payload, dataNow()));
            });

            if (saved && submit) get().forgetRevisionSteps(run.Id);

            return saved ? { outcome: 'sent', run: saved } : { outcome: 'rejected', run: null, error: get().actionError };
          }
        },
        deleteRunFile: (input) => act(async () => unwrapItem(assertV4Success(await deleteChecklistRunFile(getDataApiContext(), input)))),
        applySavedRun: (run) => {
          keepRun(run);
        },
        recordRevisionStep: (runId, step) =>
          set((state) => {
            const { [runId]: own = [], ...others } = state.revisionSteps;

            // Newest run last; the oldest runs go first when there are too many.
            return { revisionSteps: Object.fromEntries([...Object.entries(others), [runId, [...own, step]] as const].slice(-MAX_REVISION_RUNS)) };
          }),
        forgetRevisionSteps: (runId) =>
          set((state) => {
            const { [runId]: _own, ...others } = state.revisionSteps;

            return { revisionSteps: others };
          }),
      };
    },
    dataPersistOptions<ChecklistsState, Pick<ChecklistsData, 'access' | 'fetchedAt' | 'revisionSteps'>>({
      // Run contents can carry protected answers: they are not persisted in plain storage. The revision steps are, so a submit
      // still queued when the app was killed goes out after the draft delivered before it.
      name: 'omni-checklists-storage',
      partialize: (state) => ({ access: state.access, fetchedAt: state.fetchedAt, revisionSteps: state.revisionSteps }),
    })
  )
);

registerPersistedStore('omni-checklists-storage', useChecklistsStore);

registerDataStoreReset<ChecklistsState>('checklists', useChecklistsStore, initialData, () => runner.invalidate());

async function sendChecklistRunSave(payload: ChecklistRunSavePayload): Promise<ChecklistRun | null> {
  const body = { Id: payload.runId, Input: payload.input };
  const ctx = getDataApiContext();

  return unwrapItem(assertV4Success(payload.submit ? await completeChecklistRun(ctx, body) : await saveChecklistRunProgress(ctx, body)));
}

/** Delivers a queued run start (StartChecklistRun); the server's run replaces the preview so later saves skip the start. */
export const checklistRunStartHandler = defineDataHandler<ChecklistRunStartPayload, ChecklistRun | null>({
  type: CHECKLIST_RUN_START_EVENT,
  send: async (event) => unwrapItem(assertV4Success(await startChecklistRun(getDataApiContext(), event.payload.input))),
  afterAck: (event, run) => {
    queuedStarts.delete(event.payload.runId);

    if (!run) return;

    useChecklistsStore.getState().applySavedRun(run);

    // Only a run nobody has saved yet: one resumed at a later revision holds answers this preview never showed.
    if (run.Revision === 1) useChecklistsStore.getState().recordRevisionStep(run.Id, { from: 0, to: 1, queuedAt: event.createdAt });
  },
  // Refused for good or discarded: Core holds no run, so the next save of this run queues its start again.
  rollback: (event) => {
    queuedStarts.delete(event.payload.runId);
  },
});

/** The queued save with the revision its run is at after this device's own earlier writes. */
const atCurrentRevision = (payload: ChecklistRunSavePayload, queuedAt: number): ChecklistRunSavePayload => {
  const steps = useChecklistsStore.getState().revisionSteps[payload.runId] ?? [];

  return { ...payload, input: { ...payload.input, Revision: currentRevision(steps, payload.input.Revision, queuedAt) } };
};

/** Delivers a queued run save (SaveChecklistRunProgress / CompleteChecklistRun). */
export const checklistRunSaveHandler = defineDataHandler<ChecklistRunSavePayload, ChecklistRun | null>({
  type: CHECKLIST_RUN_SAVE_EVENT,
  send: async (event) => sendChecklistRunSave(atCurrentRevision(event.payload, event.createdAt)),
  afterAck: (event, run) => {
    const { runId, submit } = event.payload;
    const sentRevision = atCurrentRevision(event.payload, event.createdAt).input.Revision;

    if (run) useChecklistsStore.getState().applySavedRun(run);

    if (submit) useChecklistsStore.getState().forgetRevisionSteps(runId);
    else if (run && run.Revision > sentRevision) useChecklistsStore.getState().recordRevisionStep(runId, { from: sentRevision, to: run.Revision, queuedAt: event.createdAt });

    // A submitted check leaves the due list (the badge): sent straight away, or delivered later from the queue.
    if (event.payload.submit) refreshBadgeCountsSoon();
  },
});
