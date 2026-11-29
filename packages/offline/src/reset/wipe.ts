import type { VariantId } from '@resgrid/config';

import type { DurableDb } from '../db/types';
import { CONTRACT_KEYS, DEVICE_PREFERENCE_KEYS, SESSION_KEYS, VARIANT_PRESERVED_KEYS } from '../kv/contract-keys';
import type { ClearResult, DurableKv } from '../kv/durable-kv';
import { ConfirmationRequiredError, type Outbox } from '../outbox/outbox';
import { describeError, getOfflineLogger } from '../util/logger';
import type { OfflineScope } from '../util/scope';
import { PENDING_WIPE_KEY } from './pending-wipe-key';
import { defaultResetRegistry, type ResetFunction, type ResetReason, type ResetRegistration, type ResetRegistry } from './registry';

/** Unsent writes on a wipe: kept for their owner (encrypted, scoped, never replayed for anyone else) or discarded. */
export type UnsentWritesPolicy = 'hold' | 'discard';

export interface WipeOptions {
  /** The session being left; used when discarding its unsent writes. */
  scope?: OfflineScope | null;
  /** Default `hold`, except `clear-all-data` which always discards. */
  unsentWrites?: UnsentWritesPolicy;
  /** Discarding unsent writes needs the user's confirmation (the UI shows the count first). */
  confirmedDiscard?: boolean;
}

export interface WipeReport {
  reason: ResetReason;
  teardowns: { ok: string[]; failed: string[] };
  /** Failed teardowns that remove data (`TeardownOptions.removesData`): what they remove may remain on the device. */
  dataTeardownsFailed: string[];
  stores: { ok: string[]; failed: string[] };
  tablesCleared: string[];
  /** Wipe tables that may still hold the scope's rows (a failed delete, or tables that could not be listed). */
  tablesFailed: string[];
  /** Per MMKV instance; a `failed` count above zero means some of its keys may still be stored. */
  kv: Record<string, ClearResult>;
  unsentWrites: { policy: UnsentWritesPolicy; discarded: number; held: number };
  /**
   * The `discard` policy's delete failed: unsent writes the user chose to drop may remain. A failed count under `hold` only
   * loses the number reported: held writes stay on the device by design, encrypted and replayed only for their owner.
   */
  discardFailed: boolean;
}

export interface ScopeWiperOptions {
  registry?: ResetRegistry;
  /** Every MMKV instance of the variant (main + extra), from `openVariantStorage().all()`. */
  kvInstances?: () => DurableKv[];
  db?: DurableDb | null;
  outbox?: Outbox | null;
  variantId?: VariantId;
  /** Extra preserved keys for this variant (in addition to device preferences and registry entries). */
  preserveKeys?: readonly string[];
  /** Instances kept whole on a department switch (the session lives there in Dispatch/BigBoard). */
  sessionInstances?: readonly string[];
}

export interface ScopeWiper {
  wipeScope(reason: ResetReason, options?: WipeOptions): Promise<WipeReport>;
  /**
   * Applies a wipe that already ran to what registers after it: each teardown, store reset and wipe table registered
   * from now on runs for `reason` as it registers. The startup wipe a killed sign-out left runs before the app has
   * registered its device teardowns (push, local notifications) and late caches (offline map packs). Start it before the
   * wipe: what registers while a wipe runs waits for that wipe and runs after it, unless the wipe ran it. Returns the
   * closer, which stops it and waits for the work it started. It rejects (WipeIncompleteError) when a late store reset,
   * wipe table or teardown that removes data failed, so the wipe's pending mark stays.
   */
  catchUp(reason: ResetReason): () => Promise<void>;
  /** Keys a wipe for `reason` keeps in `instanceId`. */
  preservedKeysFor(reason: ResetReason, instanceId: string): Set<string>;
}

const DEFAULT_SESSION_INSTANCES: readonly string[] = [CONTRACT_KEYS.authStore];

/** A wipe left some of the scope's data behind: its pending mark stays, so the next launch runs it again. */
export class WipeIncompleteError extends Error {
  constructor() {
    super('Part of a wipe failed; its data may still be stored.');
    this.name = 'WipeIncompleteError';
  }
}

/**
 * Whether a wipe removed everything it must: every store reset, wipe table and MMKV key, every teardown that removes
 * data (scheduled local notifications), and the unsent writes it was told to discard. Other teardowns only stop the
 * session's runtime work (hubs, timers, listeners), so one that fails is logged and the wipe still counts as complete.
 */
export function isWipeComplete(report: WipeReport): boolean {
  return report.stores.failed.length === 0 && report.tablesFailed.length === 0 && report.dataTeardownsFailed.length === 0 && Object.values(report.kv).every((result) => result.failed === 0) && !report.discardFailed;
}

/** A catch-up started with `catchUp()`, holding what registered while a wipe ran until that wipe ends. */
interface CatchUpRun {
  reason: ResetReason;
  waiting: ResetRegistration[];
  started: Promise<boolean>[];
}

/**
 * Runs the scope wipe for a caller that clears a pending-wipe mark once it resolves (sign-out): resolves only when the
 * wipe removed everything it must (`isWipeComplete`) and rejects with WipeIncompleteError otherwise, so the mark stays
 * and the next launch runs the wipe again.
 */
export async function wipeScopeCompletely(wiper: Pick<ScopeWiper, 'wipeScope'>, reason: ResetReason): Promise<WipeReport> {
  const report = await wiper.wipeScope(reason);

  if (!isWipeComplete(report)) {
    throw new WipeIncompleteError();
  }

  return report;
}

/**
 * Wipe the signed-in scope on logout, forced sign-out, department switch, server switch or "Clear all
 * local data" (plan §8.2): teardowns → store resets → unsent-writes policy → wipe tables → MMKV
 * (all instances) except device preferences. Each step is isolated: one failure never stops the rest.
 */
export function createScopeWiper(options: ScopeWiperOptions = {}): ScopeWiper {
  const registry = options.registry ?? defaultResetRegistry;
  const sessionInstances = new Set(options.sessionInstances ?? DEFAULT_SESSION_INSTANCES);

  const preservedKeysFor = (reason: ResetReason, instanceId: string): Set<string> => {
    // The pending-wipe mark outlives the wipe it marks: only the owner of that wipe removes it, once it is complete.
    const keys = new Set<string>([
      PENDING_WIPE_KEY,
      ...DEVICE_PREFERENCE_KEYS,
      ...(options.variantId ? (VARIANT_PRESERVED_KEYS[options.variantId] ?? []) : []),
      ...(options.preserveKeys ?? []),
      ...registry.getPreservedKeys(instanceId),
    ]);

    if (reason === 'department-switch') {
      SESSION_KEYS.forEach((key) => keys.add(key));
    }

    return keys;
  };

  const catchUps = new Set<CatchUpRun>();
  const runningWipes = new Set<Promise<unknown>>();
  // What the running wipes ran (by function, and wipe tables by name): a catch-up never runs it a second time.
  const ranFunctions = new Set<ResetFunction>();
  const ranTables = new Set<string>();

  /** Resolves false when a part that removes data failed (store reset, wipe table, data teardown); others are only logged. */
  const applyLate = async (registration: ResetRegistration, reason: ResetReason): Promise<boolean> => {
    const logger = getOfflineLogger();

    try {
      if (registration.kind !== 'wipe-table') {
        await registration.run(reason);
      } else if (options.db && (await options.db.listTables()).includes(registration.table)) {
        await options.db.delete(registration.table);
      }

      return true;
    } catch (error) {
      const name = registration.kind === 'wipe-table' ? registration.table : registration.name;
      logger.error({ message: 'A late part of a wipe failed', context: { kind: registration.kind, name, reason, error: describeError(error) } });

      return registration.kind === 'teardown' && !registration.removesData;
    }
  };

  const ranByWipe = (registration: ResetRegistration): boolean => (registration.kind === 'wipe-table' ? ranTables.has(registration.table) : ranFunctions.has(registration.run));

  /** The last running wipe has ended: what registered meanwhile and that wipe did not run catches up now. */
  const releaseWaiting = (): void => {
    for (const run of catchUps) {
      for (const registration of run.waiting.splice(0)) {
        if (!ranByWipe(registration)) run.started.push(applyLate(registration, run.reason));
      }
    }

    ranFunctions.clear();
    ranTables.clear();
  };

  const runWipe = async (reason: ResetReason, policy: UnsentWritesPolicy, wipeOptions: WipeOptions): Promise<WipeReport> => {
    const logger = getOfflineLogger();

    logger.info({ message: 'Wiping local data for scope change', context: { reason, unsentWrites: policy } });

    const report: WipeReport = {
      reason,
      teardowns: { ok: [], failed: [] },
      dataTeardownsFailed: [],
      stores: { ok: [], failed: [] },
      tablesCleared: [],
      tablesFailed: [],
      kv: {},
      unsentWrites: { policy, discarded: 0, held: 0 },
      discardFailed: false,
    };

    for (const [name, teardown] of registry.getTeardowns()) {
      ranFunctions.add(teardown);

      try {
        await teardown(reason);
        report.teardowns.ok.push(name);
      } catch (error) {
        report.teardowns.failed.push(name);

        if (registry.teardownRemovesData(name)) report.dataTeardownsFailed.push(name);

        logger.error({ message: 'Teardown failed during wipe', context: { name, reason, error: describeError(error) } });
      }
    }

    for (const [name, reset] of registry.getStoreResets()) {
      ranFunctions.add(reset);

      try {
        await reset(reason);
        report.stores.ok.push(name);
      } catch (error) {
        report.stores.failed.push(name);
        logger.error({ message: 'Failed to reset store', context: { storeName: name, reason, error: describeError(error) } });
      }
    }

    if (options.outbox) {
      try {
        if (policy === 'discard') {
          report.unsentWrites.discarded = await options.outbox.deleteForScope(reason === 'clear-all-data' ? null : (wipeOptions.scope ?? null));
        } else {
          report.unsentWrites.held = await options.outbox.countUnsent(wipeOptions.scope ?? null);
        }
      } catch (error) {
        report.discardFailed = policy === 'discard';
        logger.error({ message: 'Outbox step failed during wipe', context: { reason, error: describeError(error) } });
      }
    }

    if (options.db) {
      const db = options.db;
      let existing = new Set<string>();

      try {
        existing = new Set(await db.listTables());
      } catch (error) {
        // Which wipe tables exist is unknown: each may still hold the scope's rows.
        report.tablesFailed.push(...registry.getWipeTables());
        logger.error({ message: 'Failed to list tables during wipe', context: { reason, error: describeError(error) } });
      }

      const tables = registry.getWipeTables();

      tables.forEach((table) => ranTables.add(table));

      for (const table of tables) {
        if (!existing.has(table)) continue;

        try {
          await db.delete(table);
          report.tablesCleared.push(table);
        } catch (error) {
          report.tablesFailed.push(table);
          logger.error({ message: 'Failed to clear table during wipe', context: { table, reason, error: describeError(error) } });
        }
      }
    }

    for (const kv of options.kvInstances?.() ?? []) {
      if (reason === 'department-switch' && sessionInstances.has(kv.id)) {
        report.kv[kv.id] = { removed: 0, preserved: kv.keys().length, failed: 0 };
        continue;
      }

      report.kv[kv.id] = kv.clear({ preserve: preservedKeysFor(reason, kv.id) });
    }

    logger.info({
      message: 'Local data wiped',
      context: {
        reason,
        stores: report.stores.ok.length,
        storeFailures: report.stores.failed.length,
        tables: report.tablesCleared.length,
        tableFailures: report.tablesFailed.length,
        kvFailures: Object.values(report.kv).reduce((total, result) => total + result.failed, 0),
        discarded: report.unsentWrites.discarded,
        held: report.unsentWrites.held,
      },
    });

    return report;
  };

  const wipeScope = (reason: ResetReason, wipeOptions: WipeOptions = {}): Promise<WipeReport> => {
    const policy: UnsentWritesPolicy = reason === 'clear-all-data' ? 'discard' : (wipeOptions.unsentWrites ?? 'hold');

    if (policy === 'discard' && !wipeOptions.confirmedDiscard) {
      return Promise.reject(new ConfirmationRequiredError('Discarding unsent changes'));
    }

    // Counted as running before its first teardown is called: what that teardown registers waits for the wipe too.
    const running = Promise.resolve()
      .then(() => runWipe(reason, policy, wipeOptions))
      .finally(() => {
        runningWipes.delete(running);

        if (runningWipes.size === 0) releaseWaiting();
      });

    runningWipes.add(running);

    return running;
  };

  const catchUp = (reason: ResetReason): (() => Promise<void>) => {
    const run: CatchUpRun = { reason, waiting: [], started: [] };

    catchUps.add(run);

    const unsubscribe = registry.onRegister((registration) => {
      if (runningWipes.size > 0) {
        run.waiting.push(registration);
      } else {
        run.started.push(applyLate(registration, reason));
      }
    });

    return async () => {
      unsubscribe();
      // What registered while a wipe ran waits for it: let it end (and release them) before stopping.
      await Promise.allSettled([...runningWipes]);
      catchUps.delete(run);

      if ((await Promise.all(run.started)).includes(false)) {
        throw new WipeIncompleteError();
      }
    };
  };

  return { wipeScope, catchUp, preservedKeysFor };
}
