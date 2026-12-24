import type { VariantId, VariantManifest } from '@resgrid/config';

import { describeError, getOfflineLogger } from '../util/logger';
import { CONTRACT_KEYS, DEVICE_PREFERENCE_KEYS } from './contract-keys';
import type { KvBackend } from './types';
import { createWebKvBackend, defaultWebKeyLayout, getDefaultWebStorage, MMKV_WEB_SEPARATOR, RAW_LAYOUT_LEDGER_KEY, type StorageLike } from './web-backend';

/**
 * Legacy Dispatch kept its main storage un-prefixed in localStorage. Only the keys Omni reads are taken: the origin holds
 * other code's keys too. Unsent work (chat outbox, record drafts), the shared-device setting and the password check used
 * to unlock offline come along with the device preferences.
 */
const DISPATCH_MAIN_KEYS: readonly string[] = [
  ...DEVICE_PREFERENCE_KEYS,
  CONTRACT_KEYS.activeCallId,
  CONTRACT_KEYS.activeUnitId,
  CONTRACT_KEYS.authResponse,
  CONTRACT_KEYS.coreStore,
  'SHARED_INSTALLATION',
  'PASSWORD_VERIFICATION_HASH',
  'PASSWORD_VERIFICATION_SALT',
  'preferredBluetoothDevice',
  'chat-outbox-storage',
  'dashboard-view-storage',
  'feature-flags-storage',
  'records-deployments-storage',
  'records-field-storage',
  'terminology-storage',
];

/**
 * Set in the main instance while legacy keys are still to be moved: storage took only some of them, so the next launch goes
 * on. A sign-out wipes it with the rest, and with it the claim of what is left on the next session.
 */
const IMPORT_PENDING_KEY = 'legacy-web-import-pending';

interface LegacyInstance {
  /** What the legacy build put before the key in localStorage. */
  prefix: string;
  /** The only keys to take, for an instance whose keys cannot be told from the rest of the origin. */
  only?: readonly string[];
}

/**
 * Where the legacy web/Electron builds kept an instance, when that is not where Omni reads it. Dispatch and BigBoard
 * bundled their own stand-in for react-native-mmkv, each with its own key format; the other three used the library's.
 */
const legacyInstanceOf = (variantId: VariantId, instanceId: string, mainId: string): LegacyInstance | null => {
  if (variantId === 'dispatch') return instanceId === mainId ? { prefix: '', only: DISPATCH_MAIN_KEYS } : { prefix: `${instanceId}:` };

  // BigBoard's main storage was un-prefixed, which is the layout Omni still reads it in.
  if (variantId === 'bigboard') return instanceId === mainId ? null : { prefix: `mmkv.${instanceId}.` };

  return null;
};

interface LegacyKey {
  stored: string;
  key: string;
  target: KvBackend;
}

export interface LegacyWebImportResult {
  imported: number;
  /** Legacy keys removed without importing them: cached responses, or everything once Omni has its own data. */
  dropped: number;
  failed: number;
}

/** Moves one value to where Omni reads it; the legacy key is put back when the write fails (storage full or blocked). */
const moveKey = (storage: StorageLike, { stored, key, target }: LegacyKey): boolean => {
  const value = storage.getItem(stored);

  if (value === null) return true;

  // Removed first, so a nearly full localStorage never has to hold the value twice.
  storage.removeItem(stored);

  try {
    target.set(key, value);

    return true;
  } catch {
    try {
      storage.setItem(stored, value);
    } catch (error) {
      // Storage refuses that too (another tab took the room): opening the app must not fail on it.
      getOfflineLogger().error({ message: 'A legacy web value could not be put back', context: { key, error: describeError(error) } });
    }

    return false;
  }
};

const markPending = (main: KvBackend): void => {
  try {
    main.set(IMPORT_PENDING_KEY, true);
  } catch {
    // Storage is full: tried again once the import has made room.
  }
};

/**
 * Web/Electron upgrade (plan D8: web data always carries over): the first time Omni opens a Dispatch or BigBoard
 * browser profile, moves the legacy build's sign-in, settings, layouts and unsent work to where Omni reads them.
 *
 * It runs before anything reads storage. Once Omni has written its own data that data wins: the legacy keys left behind
 * are only removed, so a later sign-out can never bring the old tokens back. The exception is an import that storage cut
 * short: the keys it could not move are moved at the next launch, unless Omni has written them itself by then.
 */
export function importLegacyWebStorage(manifest: Pick<VariantManifest, 'id' | 'storage'>, storage: StorageLike = getDefaultWebStorage()): LegacyWebImportResult {
  const result: LegacyWebImportResult = { imported: 0, dropped: 0, failed: 0 };
  const mainId = manifest.storage.mmkvId;
  const instanceIds = [...new Set([mainId, ...manifest.storage.extraInstances])];
  const stored = Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter((key): key is string => key !== null);
  const layout = defaultWebKeyLayout(manifest.id);
  const omniHasData = stored.some((key) => key === RAW_LAYOUT_LEDGER_KEY || instanceIds.some((id) => key.startsWith(`${id}${MMKV_WEB_SEPARATOR}`)));

  const main = createWebKvBackend({ id: mainId, layout, storage });
  const isResuming = main.contains(IMPORT_PENDING_KEY);

  const legacyKeys = instanceIds.flatMap((instanceId): LegacyKey[] => {
    const legacy = legacyInstanceOf(manifest.id, instanceId, mainId);

    if (!legacy) return [];
    const target = createWebKvBackend({ id: instanceId, layout, storage });
    const isOwned = (key: string): boolean => !legacy.only || legacy.only.includes(key) || key.startsWith(CONTRACT_KEYS.apiCachePrefix);

    return stored.filter((key) => key.startsWith(legacy.prefix) && isOwned(key.slice(legacy.prefix.length))).map((key) => ({ stored: key, key: key.slice(legacy.prefix.length), target }));
  });

  // Cached responses are fetched again. All of them go before anything is moved: they are what fills the storage.
  const isDropped = ({ key, target }: LegacyKey): boolean => (omniHasData && !isResuming) || key.startsWith(CONTRACT_KEYS.apiCachePrefix) || target.contains(key);
  const dropped = legacyKeys.filter(isDropped);
  const moving = legacyKeys.filter((legacyKey) => !dropped.includes(legacyKey));

  dropped.forEach(({ stored: key }) => storage.removeItem(key));
  result.dropped = dropped.length;

  // Marked before the first move, so an app closed half-way goes on too.
  if (moving.length > 0) markPending(main);

  for (const legacyKey of moving) {
    if (moveKey(storage, legacyKey)) result.imported++;
    else result.failed++;
  }

  if (result.failed > 0) markPending(main);
  else if (moving.length > 0 || isResuming) main.delete(IMPORT_PENDING_KEY);

  if (legacyKeys.length > 0) getOfflineLogger().info({ message: 'Legacy web storage imported', context: { variant: manifest.id, ...result } });

  return result;
}
