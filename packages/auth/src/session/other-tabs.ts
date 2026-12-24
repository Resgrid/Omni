import { isWebPlatform } from '../runtime/platform';
import { adoptStoredSession, AUTH_STORE_NAME, storedSessionState, useAuthStore } from './auth-store';

// Tabs of one site share localStorage, and with it the stored session, but each keeps its own copy in memory. A tab left
// behind would go on refreshing a token another tab has already rotated, or keep showing (and later store) a member who has
// signed out or been replaced.

const signInUnderWay = (): boolean => {
  const { status } = useAuthStore.getState();

  return status === 'loading' || status === 'mfaRequired';
};

/** Follows the stored session: newer tokens of the same member are taken over; any other change restarts this tab on what is stored now. */
export const followStoredSession = (restart: () => void): void => {
  const stored = storedSessionState();

  if (stored === 'same-member') {
    adoptStoredSession();
  } else if (stored === 'ended' || stored === 'other-member' || (stored === 'signed-in-elsewhere' && !signInUnderWay())) {
    restart();
  }
};

/**
 * Web only: listens for another tab changing the stored session. A restart is a page load: it is the one way that leaves
 * nothing of the previous member in this tab without wiping the storage the other tab is using. Returns the stop function.
 */
export const followOtherTabs = (restart: () => void = () => window.location.reload()): (() => void) => {
  if (!isWebPlatform() || typeof window === 'undefined' || !window.addEventListener) return () => undefined;

  const onStorage = (event: StorageEvent): void => {
    // A null key is localStorage.clear(). The key carries the storage instance's prefix in every app but BigBoard.
    if (event.key === null || event.key.endsWith(AUTH_STORE_NAME)) followStoredSession(restart);
  };

  window.addEventListener('storage', onStorage);

  return () => window.removeEventListener('storage', onStorage);
};
