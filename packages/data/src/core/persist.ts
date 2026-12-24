import type { DurableKv } from '@resgrid/offline';
import type { PersistOptions, PersistStorage, StorageValue } from 'zustand/middleware';

import { getDataLogger } from './runtime';

/**
 * Persisted domain stores (omni-plan §8: persisted stores are the primary offline read source).
 *
 * Stores are created at module load, but the variant's MMKV instance only exists after `initOffline()`.
 * Every store therefore persists through one late-bound storage: reads and writes are no-ops until the
 * app shell calls `setDataStorage(storage.main)`, which then rehydrates every persisted store at once
 * (synchronously — MMKV is synchronous), before anything else can write.
 *
 * Persisted store names are frozen identity (AGENTS.md): legacy names (`calls-storage`,
 * `command-storage`, `chat-outbox-storage`, `records-field-storage`, `records-deployments-storage`,
 * `incident-assistant-storage`) are kept; new stores use an `omni-` prefix.
 */

let currentKv: DurableKv | null = null;

/** The same persisted fields, each the very same value: writing them again would store the same bytes. */
const hasSameFields = <P>(a: StorageValue<P>, b: StorageValue<P>): boolean => {
  if (a.version !== b.version) return false;
  const before = new Map(Object.entries(a.state ?? {}));
  const after = Object.entries(b.state ?? {});

  return before.size === after.length && after.every(([field, value]) => before.has(field) && Object.is(before.get(field), value));
};

/**
 * One store's storage over the late-bound KV. zustand persists on every `set`, also when only a loading flag or an error
 * changed, and each write serialises the whole store on the JS thread. A state whose persisted fields are all unchanged
 * since the last write is therefore not written again, unless its key has gone from the KV meanwhile (a wipe). Stores never
 * mutate persisted values in place. Reads parse once; a value that is not valid JSON is dropped, so the store starts clean.
 */
function createStoreStorage<P>(): PersistStorage<P> {
  let saved: { kv: DurableKv; value: StorageValue<P> } | null = null;

  return {
    getItem: (name) => {
      saved = null;

      return currentKv?.getJSON<StorageValue<P>>(name) ?? null;
    },
    setItem: (name, value) => {
      const kv = currentKv;

      if (!kv) return;

      if (saved?.kv === kv && hasSameFields(saved.value, value) && kv.contains(name)) return;
      saved = kv.setJSON(name, value) ? { kv, value } : null;

      if (!saved) getDataLogger().warn({ message: 'Persisted store state was not saved', context: { store: name } });
    },
    removeItem: (name) => {
      saved = null;
      currentKv?.delete(name);
    },
  };
}

interface PersistedStoreHandle {
  persist: { rehydrate: () => Promise<void> | void };
}

const persistedStores = new Map<string, PersistedStoreHandle>();

/** Registers a persisted store for `setDataStorage()` / `rehydrateDataStores()`. Rehydrates now if storage is already set. */
export function registerPersistedStore(name: string, store: PersistedStoreHandle): void {
  persistedStores.set(name, store);
  if (currentKv) void Promise.resolve(store.persist.rehydrate()).catch(() => undefined);
}

export function getPersistedStoreNames(): string[] {
  return Array.from(persistedStores.keys());
}

/** Re-reads every persisted store from durable storage. */
export async function rehydrateDataStores(): Promise<void> {
  await Promise.all(
    Array.from(persistedStores.entries()).map(async ([name, store]) => {
      try {
        await store.persist.rehydrate();
      } catch {
        getDataLogger().warn({ message: 'Persisted store failed to rehydrate', context: { store: name } });
      }
    })
  );
}

/**
 * Points every persisted data store at the variant's durable KV (`runtime.storage.main`) and rehydrates
 * them. Pass null on teardown (tests).
 */
export async function setDataStorage(kv: DurableKv | null): Promise<void> {
  currentKv = kv;
  if (kv) await rehydrateDataStores();
}

export function getDataStorageKv(): DurableKv | null {
  return currentKv;
}

export interface DataPersistConfig<S, P> {
  /** Frozen store name. */
  name: string;
  partialize: (state: S) => P;
  version?: number;
  migrate?: (persisted: unknown, version: number) => P;
  merge?: (persisted: unknown, current: S) => S;
  onRehydrated?: (state: S | undefined) => void;
}

/** zustand `persist` options over the late-bound guarded storage. */
export function dataPersistOptions<S, P>(config: DataPersistConfig<S, P>): PersistOptions<S, P> {
  return {
    name: config.name,
    storage: createStoreStorage<P>(),
    partialize: config.partialize,
    version: config.version ?? 0,
    ...(config.migrate ? { migrate: config.migrate } : {}),
    ...(config.merge ? { merge: config.merge } : {}),
    ...(config.onRehydrated ? { onRehydrateStorage: () => (state?: S) => config.onRehydrated?.(state) } : {}),
  };
}
