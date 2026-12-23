import type { VariantManifest } from '@resgrid/config';

import { createMmkvBackendFactory, createMmkvStorageFiles } from './mmkv-backend';
import type { KvBackendFactory, KvPlatform, KvStorageFiles } from './types';
import type { WebKeyLayout } from './web-backend';

type StorageManifest = Pick<VariantManifest, 'id' | 'storage'>;

/** Native (iOS/Android) default: react-native-mmkv. Metro picks `platform.web.ts` on web/Electron. */
export const KV_PLATFORM: KvPlatform = 'native';

export function createDefaultKvBackendFactory(_options: { webLayout: WebKeyLayout }): KvBackendFactory {
  return createMmkvBackendFactory();
}

export function createDefaultKvStorageFiles(): KvStorageFiles | null {
  return createMmkvStorageFiles();
}

/** Web only: native legacy files are handled per instance (`storage.carryOver`). */
export function importLegacyPlatformStorage(_manifest: StorageManifest): void {}
