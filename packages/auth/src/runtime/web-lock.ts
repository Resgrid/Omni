import { isWebPlatform } from './platform';

/** A tab holding the lock this long has hung (a refresh times out sooner): the waiting one goes ahead without it. */
export const WEB_LOCK_WAIT_MS = 20_000;

const webLocks = (): LockManager | null => (isWebPlatform() && typeof navigator !== 'undefined' && navigator.locks ? navigator.locks : null);

/**
 * Runs `task` while no other tab of this site runs one of the same name (the Web Locks API). Without it (native, an old
 * browser) the task simply runs: there is one app process, or nothing to coordinate with.
 */
export const runExclusively = async <T>(name: string, task: () => Promise<T>): Promise<T> => {
  const locks = webLocks();

  if (!locks) return task();

  let started: Promise<T> | null = null;

  const start = (): Promise<T> => {
    started ??= task();

    return started;
  };

  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), WEB_LOCK_WAIT_MS);

  try {
    // Aborting only ends the wait: a task that has started keeps its lock until it settles.
    await locks.request(name, { signal: giveUp.signal }, start);
  } catch {
    // The wait timed out, the browser refused the lock, or the task itself failed: its own promise below tells which.
  } finally {
    clearTimeout(timer);
  }

  return start();
};
