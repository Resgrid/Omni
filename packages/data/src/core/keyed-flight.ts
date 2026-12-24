/**
 * Per-key request de-duplication. A caller arriving while a request for the same key is out shares it;
 * with `trailing` (realtime pings, pull-to-refresh) it instead queues one trailing run that starts when
 * the current one settles, because the change it is refreshing for may have been saved after the
 * in-flight request left (same rule as `singleFlight` in @resgrid/core, keyed).
 *
 * Trailing callers in the same synchronous turn (several components answering one ping) are the exception: a trailing run
 * started in that turn cannot be older than what they refresh for, so they share it instead of reading everything twice.
 */
export interface KeyedFlight {
  run<T>(key: string, fn: () => Promise<T>, options?: { trailing?: boolean }): Promise<T>;
  /**
   * Forgets every key, so the next call starts a fresh run. A trailing run already queued still starts when the run it
   * waits on settles (its caller holds that promise): callers that must not act after a reset check their own generation
   * when the run starts (`createSliceRunner` does).
   */
  clear(): void;
}

export function createKeyedFlight(): KeyedFlight {
  const inFlight = new Map<string, Promise<unknown>>();
  const trailing = new Map<string, Promise<unknown>>();
  const startedThisTurn = new Set<Promise<unknown>>();

  const start = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    let result: Promise<T>;
    try {
      result = Promise.resolve(fn());
    } catch (error) {
      result = Promise.reject(error);
    }
    const current = result.finally(() => {
      if (inFlight.get(key) === current) inFlight.delete(key);
    });
    inFlight.set(key, current);
    return current;
  };

  return {
    run<T>(key: string, fn: () => Promise<T>, options: { trailing?: boolean } = {}): Promise<T> {
      const current = inFlight.get(key) as Promise<T> | undefined;
      if (!current) {
        const started = start(key, fn);

        // Only a trailing (cache-bypassing) run may stand in for another one; a plain read may answer from the cache.
        if (options.trailing) {
          startedThisTurn.add(started);
          void Promise.resolve().then(() => startedThisTurn.delete(started));
        }

        return started;
      }

      if (!options.trailing || startedThisTurn.has(current)) return current;
      const queued = trailing.get(key) as Promise<T> | undefined;
      if (queued) return queued;
      const next = current
        .catch(() => undefined)
        .then(() => {
          trailing.delete(key);
          return start(key, fn);
        });
      trailing.set(key, next);
      return next;
    },
    clear() {
      inFlight.clear();
      trailing.clear();
    },
  };
}
