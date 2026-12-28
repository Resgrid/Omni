// A passkey prompt or a sign-in browser covers the app and, on Android, sends it to the background while the member is still
// using it. Conceal-on-background waits for these to finish. A leaf module: the ceremonies run through it, the grant store reads it.

import { useSyncExternalStore } from 'react';

let running = 0;

const listeners = new Set<() => void>();

const changeListeners = new Set<() => void>();

export const isSystemCeremonyRunning = (): boolean => running > 0;

/** Runs when the last ceremony finishes. Returns the unsubscribe. */
export const onSystemCeremoniesEnd = (listener: () => void): (() => void) => {
  listeners.add(listener);

  return () => listeners.delete(listener);
};

const onChange = (listener: () => void): (() => void) => {
  changeListeners.add(listener);

  return () => changeListeners.delete(listener);
};

/** Whether the system's own page (a passkey prompt, the sign-in browser) is up: what is drawn above every page hides for it. */
export const useIsSystemCeremonyRunning = (): boolean => useSyncExternalStore(onChange, isSystemCeremonyRunning, isSystemCeremonyRunning);

const setRunning = (count: number): void => {
  running = count;

  for (const listener of [...changeListeners]) listener();
};

export const duringSystemCeremony = async <T>(ceremony: () => Promise<T>): Promise<T> => {
  setRunning(running + 1);

  try {
    return await ceremony();
  } finally {
    setRunning(running - 1);

    if (running === 0) for (const listener of [...listeners]) listener();
  }
};
