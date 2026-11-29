import type { DurableKv } from '../kv/durable-kv';
import { describeError, getOfflineLogger } from '../util/logger';
import { PENDING_WIPE_KEY } from './pending-wipe-key';
import type { ResetReason } from './registry';
import { isWipeComplete, type ScopeWiper, WipeIncompleteError, type WipeReport } from './wipe';

export { PENDING_WIPE_KEY } from './pending-wipe-key';

/** Wipes a launch can finish on its own: discarding unsent writes (`clear-all-data`) needs the user's confirmation. */
export type PendingWipeReason = Exclude<ResetReason, 'clear-all-data'>;

const PENDING_WIPE_REASONS: readonly PendingWipeReason[] = ['logout', 'auth-rejected', 'server-switch', 'department-switch'];

/**
 * Counts the marks this process has written (or tried to). A pending wipe a launch runs removes the mark only when the
 * count has not moved since it read the mark: a sign-out after that marked a wipe of its own, and that mark is the sign-out's.
 */
let markGeneration = 0;

/**
 * Marks a wipe as started. Synchronous and durable (MMKV, localStorage), so it holds even if the app dies right after.
 * Returns false when storage refused the mark: a launch would then not know the wipe never finished.
 */
export function markWipePending(kv: DurableKv, reason: PendingWipeReason): boolean {
  // Counted before the write: a mark that storage refused still means a newer wipe may stand on the one already stored.
  markGeneration += 1;

  return kv.set(PENDING_WIPE_KEY, reason) && kv.getString(PENDING_WIPE_KEY) === reason;
}

/** Storage refused to remove the pending-wipe mark: it stays, so the next launch runs the wipe again. */
export class PendingWipeMarkError extends Error {
  constructor() {
    super('The pending-wipe mark could not be removed.');
    this.name = 'PendingWipeMarkError';
  }
}

/** The wipe has run: nothing is left for the next launch to finish. Throws PendingWipeMarkError when the mark stays. */
export function clearPendingWipe(kv: DurableKv): void {
  if (!kv.delete(PENDING_WIPE_KEY)) {
    throw new PendingWipeMarkError();
  }
}

/** The pending wipe's reason, or null. A mark that cannot be read still means a wipe never finished, so it reads as `logout`. */
export function readPendingWipe(kv: DurableKv): PendingWipeReason | null {
  if (!kv.contains(PENDING_WIPE_KEY)) {
    return null;
  }

  const stored = kv.getString(PENDING_WIPE_KEY);

  return PENDING_WIPE_REASONS.find((reason) => reason === stored) ?? 'logout';
}

/** A pending wipe the launch has run, still applying itself to what startup registers until it is settled. */
export interface PendingWipeRun {
  reason: PendingWipeReason;
  /**
   * Resolves whether the wipe has removed everything it must, running it again first when its last pass left data
   * behind. Startup reads no session or persisted store until this is true.
   */
  ensureComplete(): Promise<boolean>;
  /**
   * Startup has registered everything: stop catching up, wait for that work, and remove the mark. Rejects and keeps the
   * mark when a part that removes data failed, in the wipe or as it caught up (WipeIncompleteError), or when storage
   * refused to remove the mark (PendingWipeMarkError). A mark a newer sign-out wrote meanwhile stays: it is that
   * sign-out's to remove once its own wipe has run. Idempotent.
   */
  settle(): Promise<void>;
  /** Stops catching up and keeps the mark, so the next launch runs it all again (teardown without settling). */
  abandon(): void;
}

/**
 * Runs a wipe that a previous run of the app was killed in, before any store reads storage. Nobody is signed in yet at
 * this point, and a sign-in only commits once a running sign-out has wiped, so a session still stored is the one that
 * was signing out or, after a wipe that failed, one signed in on top of the leaving user's data: either way it goes with
 * the rest, and the person signs in again.
 *
 * What startup registers after this (push and local-notification teardown, offline map packs) never saw the wipe, so
 * it catches up as it registers, from before the wipe starts until `settle()`. The mark stays until then, and when any
 * part that removes data fails (here or as it catches up), so a launch that dies first, or follows a failure, runs it
 * all again. A wipe that fails (resolves incomplete or throws) is not complete until `ensureComplete()` runs it again.
 */
export async function beginPendingWipe(kv: DurableKv, wiper: Pick<ScopeWiper, 'wipeScope' | 'catchUp'>): Promise<PendingWipeRun | null> {
  const reason = readPendingWipe(kv);

  if (!reason) {
    return null;
  }

  const logger = getOfflineLogger();
  logger.warn({ message: 'Finishing a wipe the app exited during', context: { reason } });

  // The mark this run protects: settling removes it only while it is still this one (see `ownsMark`).
  const markRead = { generation: markGeneration, value: kv.getString(PENDING_WIPE_KEY) };
  const ownsMark = (): boolean => markGeneration === markRead.generation && kv.getString(PENDING_WIPE_KEY) === markRead.value;

  // Before the first pass: what registers while it runs waits for it, and runs after it unless the pass ran it.
  const close = wiper.catchUp(reason);

  /** One pass of the wipe; false when it left data behind. The wipe isolates each step, so it resolves even when one failed. */
  const pass = async (): Promise<boolean> => {
    let report: WipeReport;

    try {
      report = await wiper.wipeScope(reason);
    } catch (error) {
      logger.error({ message: 'Failed to finish the pending wipe', context: { reason, error: describeError(error) } });

      return false;
    }

    if (isWipeComplete(report)) {
      return true;
    }

    logger.error({
      message: 'Part of the pending wipe failed; the next launch runs it again',
      context: {
        reason,
        storeFailures: report.stores.failed.length,
        tableFailures: report.tablesFailed.length,
        teardownFailures: report.dataTeardownsFailed.length,
        kvFailures: Object.values(report.kv).reduce((total, result) => total + result.failed, 0),
      },
    });

    return false;
  };

  let complete = await pass();
  let repeating: Promise<boolean> | null = null;
  let settling: Promise<void> | null = null;

  return {
    reason,
    ensureComplete: () => {
      if (complete) {
        return Promise.resolve(true);
      }

      repeating ??= pass().then((result) => {
        complete = result;
        repeating = null;

        return result;
      });

      return repeating;
    },
    settle: () => {
      settling ??= close().then(() => {
        if (!complete) {
          throw new WipeIncompleteError();
        }

        // A newer sign-out has already run its wipe and removed the mark: nothing is left to remove.
        if (!kv.contains(PENDING_WIPE_KEY)) {
          return;
        }

        // A sign-out since this launch began marked a wipe of its own, or the stored mark changed under this run: removing
        // it would lose that wipe if the app exits before it has run.
        if (!ownsMark()) {
          logger.info({ message: 'A newer wipe is marked pending; its mark stays', context: { reason } });

          return;
        }

        clearPendingWipe(kv);
      });

      return settling;
    },
    abandon: () => {
      // The mark stays either way: a failure in the late work it waits for needs no report here.
      void close().catch(() => undefined);
    },
  };
}

/** Runs a pending wipe and settles it at once (nothing registers late). Rejects, keeping the mark, as `settle()` does. */
export async function finishPendingWipe(kv: DurableKv, wiper: Pick<ScopeWiper, 'wipeScope' | 'catchUp'>): Promise<PendingWipeReason | null> {
  const run = await beginPendingWipe(kv, wiper);

  if (!run) {
    return null;
  }

  await run.settle();

  return run.reason;
}
