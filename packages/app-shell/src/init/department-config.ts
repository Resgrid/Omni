import { getConfig } from '@resgrid/api';
import { getAppLifecycleState, getEnv, logger, subscribeAppLifecycle } from '@resgrid/core';

import { getShellRuntime, requireApiContext } from '../runtime/runtime-holder';
import { isSessionSignedIn } from '../runtime/session';
import { getShellState, setShellState } from '../runtime/shell-state';

/**
 * A sign-in whose department config did not load has no EventingUrl (no live updates), inbox, web push or map URLs, and
 * nothing else fetches it before the next sign-in: it is asked for again after this long, doubling to the maximum.
 */
export const CONFIG_RETRY_BASE_MS = 10_000;
export const CONFIG_RETRY_MAX_MS = 5 * 60_000;

/** Spread, so a department's wall screens and desks do not all return to a recovering server at once. */
const CONFIG_RETRY_JITTER = 0.3;

/** Bumped when the session ends: an answer (or a retry) for the previous session is dropped. */
let sessionGeneration = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
let recovery: Promise<void> | null = null;
let stopWatchingForeground: (() => void) | null = null;

const clearRetry = (): void => {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
};

/**
 * Loads `Config/GetConfig` for the signed-in department (EventingUrl, Novu, web push, location thresholds, signed map
 * URLs). `forceRefresh` fetches it again even while the cached copy is fresh (its signed map URLs are about to expire).
 */
export async function loadDepartmentConfig(options: { forceRefresh?: boolean } = {}): Promise<void> {
  const generation = sessionGeneration;

  try {
    const result = await getConfig(requireApiContext(), { key: getEnv().APP_KEY || undefined }, options.forceRefresh ? { forceRefresh: true } : undefined);

    if (result?.Data && generation === sessionGeneration) {
      setShellState({ departmentConfig: result.Data });
    }
  } catch (error) {
    // Keeps whatever config is already loaded; without one, recoverDepartmentConfig tries again.
    logger.warn({ message: 'Department config could not be loaded', context: { error } });
  }
}

const isConfigMissing = (): boolean => isSessionSignedIn() && getShellState().departmentConfig === null;

/**
 * Loads the department config when the signed-in session has none; does nothing when it does. Run at once on reconnect and
 * on return to the app, and by itself on a backoff until it succeeds or the session ends. Concurrent calls share one
 * request. The realtime lifecycle connects the hubs as soon as the config is there.
 */
export function recoverDepartmentConfig(): Promise<void> {
  if (!isConfigMissing()) return Promise.resolve();

  if (recovery) return recovery;
  const generation = sessionGeneration;
  clearRetry();

  const running = loadDepartmentConfig().then(() => {
    if (generation !== sessionGeneration) return;
    recovery = null;
    scheduleConfigRecovery();
  });

  recovery = running;

  return running;
}

/** Sets the next try when the config is missing. Offline, the reconnect sequence makes it instead. */
export function scheduleConfigRecovery(): void {
  clearRetry();

  if (!isConfigMissing()) {
    retryAttempt = 0;

    return;
  }

  if (getShellRuntime().offline?.connectivity?.isOnline() === false) return;
  const wait = Math.min(CONFIG_RETRY_BASE_MS * 2 ** retryAttempt, CONFIG_RETRY_MAX_MS);
  retryAttempt += 1;

  retryTimer = setTimeout(
    () => {
      retryTimer = null;
      void recoverDepartmentConfig();
    },
    wait * (1 + Math.random() * CONFIG_RETRY_JITTER)
  );
}

/** Tries at once when the member returns to the app (a suspended app's timer does not run). Idempotent. */
export function watchForegroundForConfig(): void {
  if (stopWatchingForeground) return;
  let wasActive = getAppLifecycleState().isActive;

  stopWatchingForeground = subscribeAppLifecycle(() => {
    const { isActive } = getAppLifecycleState();

    if (isActive && !wasActive) void recoverDepartmentConfig();
    wasActive = isActive;
  });
}

/** The session ended (sign-out, department or server switch): its config requests and retries end with it. */
export function endConfigRecovery(): void {
  sessionGeneration += 1;
  retryAttempt = 0;
  recovery = null;
  clearRetry();
}

/** Test helper. Not for app code. */
export function resetDepartmentConfigForTests(): void {
  endConfigRecovery();
  stopWatchingForeground?.();
  stopWatchingForeground = null;
}
