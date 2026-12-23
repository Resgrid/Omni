import { clearStepUp, dataProtectionStore, ensureGrant, isStepUpActive, openStepUpPrompt, useAuthStore, useHasGrantToken, useStepUpExpiresAt } from '@resgrid/auth';
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';

export type ProtectedRefreshReason = 'revealed' | 'concealed';

export interface ProtectedRevealState {
  /** A live grant is held: values fetched now come back decrypted. */
  isRevealed: boolean;
  isRequesting: boolean;
  /** Obtains a grant (silently when the department exempted this app, else via the single step-up prompt). */
  reveal: () => Promise<void>;
  /** Drops the grant at once. */
  conceal: () => void;
}

/**
 * Reveal / conceal for protected values (Dispatch baseline). The token is part of the invariant, not just the expiry:
 * without it a request carries no grant header and values come back redacted. `Date.now()` is read at render; the
 * store's expiry timer drops the token when the absolute window ends, which re-renders here.
 *
 * `onChange` re-reads what the screen shows, bypassing caches. It runs whenever a grant arrives or goes, whatever caused it:
 * the step-up prompt, another screen, a manual conceal, expiry, a lock or leaving the app (then on return, when a request can
 * get through). Values only change with a new read, so a screen that skipped one would keep showing plaintext, or placeholders.
 */
export const useProtectedReveal = (onChange?: (reason: ProtectedRefreshReason) => void): ProtectedRevealState => {
  const expiresAt = useStepUpExpiresAt();
  const hasGrantToken = useHasGrantToken();
  const isRequesting = dataProtectionStore((state) => state.isRequestingGrant);
  const isRevealed = hasGrantToken && expiresAt != null && Date.now() < expiresAt;

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const wasRevealed = useRef(isRevealed);
  useEffect(() => {
    if (wasRevealed.current === isRevealed) return undefined;
    wasRevealed.current = isRevealed;

    // Signing out ends the grant too; there is no session left to read with.
    if (!isRevealed && useAuthStore.getState().status !== 'signedIn') return undefined;

    if (AppState.currentState !== 'background') {
      onChangeRef.current?.(isRevealed ? 'revealed' : 'concealed');

      return undefined;
    }

    const onReturn = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      onReturn.remove();
      onChangeRef.current?.(isRevealed ? 'revealed' : 'concealed');
    });

    return () => onReturn.remove();
  }, [isRevealed]);

  const reveal = useCallback(async () => {
    if (isStepUpActive()) {
      // Revealed already, yet the member asks: this screen still shows what it read before.
      onChangeRef.current?.('revealed');

      return;
    }

    // A grant changes `isRevealed`, which re-reads. 'unavailable' prompts too: the prompt is where the member learns
    // grants are not configured.
    if ((await ensureGrant()) !== 'granted') openStepUpPrompt();
  }, []);

  const conceal = useCallback(() => clearStepUp(), []);

  return { isRevealed, isRequesting, reveal, conceal };
};
