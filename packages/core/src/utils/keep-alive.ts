import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { logger } from '../logging/logger';

/**
 * Keep the screen awake (Settings → Keep alive). Persisting the choice is the storage layer's job; it must keep
 * the legacy key so the setting survives the upgrade, and it survives logout (device preference).
 */
export const KEEP_ALIVE_STORAGE_KEY = 'KEEP_ALIVE_ENABLED';

const KEEP_AWAKE_TAG = 'settings';

/** Keep-awake is skipped on web and Electron (Dispatch/BigBoard). */
export const isKeepAwakeSupported = (): boolean => Platform.OS !== 'web';

/**
 * Turns keep-awake on or off. Resolves true when applied, false when unsupported (web) or when it failed — a
 * failure is logged (Unit/IC), never thrown, so a settings toggle cannot crash.
 */
export async function setKeepAwake(enabled: boolean): Promise<boolean> {
  if (!isKeepAwakeSupported()) {
    logger.debug({ message: 'Keep awake is not supported on web; skipped', context: { enabled } });

    return false;
  }

  try {
    if (enabled) await activateKeepAwakeAsync(KEEP_AWAKE_TAG);
    else await deactivateKeepAwake(KEEP_AWAKE_TAG);

    return true;
  } catch (error) {
    logger.error({ message: 'Failed to update keep alive state', context: { error, enabled } });

    return false;
  }
}

/**
 * Re-applies the persisted keep-alive choice at startup. `readEnabled` reads the stored flag (e.g.
 * `() => storage.getBoolean(KEEP_ALIVE_STORAGE_KEY)`).
 */
export async function loadKeepAliveState(readEnabled: () => boolean | null | undefined): Promise<void> {
  if (!isKeepAwakeSupported()) return;
  let enabled: boolean | null | undefined;

  try {
    enabled = readEnabled();
  } catch (error) {
    logger.error({ message: 'Failed to load keep alive state on startup', context: { error } });

    return;
  }

  if (enabled === true) await setKeepAwake(true);
}

/**
 * Keeps the screen on while a screen that needs it is open and `enabled` (a fire watch being worked, so the countdown and
 * the Record round button stay in sight). Its own `tag`, so it never turns off the member's Settings → Keep alive choice or
 * another screen's. Skipped on web and Electron; a failure is logged, never thrown.
 */
export function useKeepScreenAwake(tag: string, enabled: boolean = true): void {
  useEffect(() => {
    if (!enabled || !isKeepAwakeSupported()) return undefined;

    const apply = async (on: boolean): Promise<void> => {
      try {
        if (on) await activateKeepAwakeAsync(tag);
        else await deactivateKeepAwake(tag);
      } catch (error) {
        logger.warn({ message: on ? 'Failed to keep the screen awake' : 'Failed to release keep awake', context: { tag, error } });
      }
    };

    void apply(true);

    return () => {
      void apply(false);
    };
  }, [tag, enabled]);
}
