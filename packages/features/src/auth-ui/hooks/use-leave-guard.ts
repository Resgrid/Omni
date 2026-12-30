import { type AskToLeave, setLeaveGuard } from '@resgrid/ui';
import { useFocusEffect, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Platform } from 'react-native';

import { goBackOr } from '../lib/navigation';

/**
 * Has `ask` called before a page with unsaved work is left: by the app bar, a gesture, Android's back, the menu, or closing
 * the browser tab. `usePreventRemove` alone sees only a page its stack removes; in the tab shells (Unit, IC) a form is the
 * one page of a hidden tab, where Back switches tabs and the router reports nothing.
 *
 * Returns `release`: call it once the work is saved, before leaving.
 */
export function useLeaveGuard(isDirty: boolean, ask: AskToLeave): () => void {
  const [isReleased, setIsReleased] = useState(false);
  const isGuarding = isDirty && !isReleased;
  const removeGuard = useRef<(() => void) | null>(null);
  const latestAsk = useRef(ask);

  useEffect(() => {
    latestAsk.current = ask;
  }, [ask]);

  // Work done after the last was saved or discarded is guarded again.
  if (!isDirty && isReleased) setIsReleased(false);

  const disablePrevention = usePreventRemove(isGuarding, ({ repeat }) =>
    latestAsk.current(() => {
      setIsReleased(true);
      repeat();
    })
  );

  const release = useCallback(() => {
    removeGuard.current?.();
    disablePrevention();
    setIsReleased(true);
  }, [disablePrevention]);

  const latestRelease = useRef(release);

  useEffect(() => {
    latestRelease.current = release;
  }, [release]);

  useFocusEffect(
    useCallback(() => {
      if (!isGuarding) return undefined;

      const remove = setLeaveGuard((leave) =>
        latestAsk.current(() => {
          latestRelease.current();
          leave();
        })
      );

      // Only Android has a hardware Back; the browser logs an error for a listener.
      const subscription =
        Platform.OS === 'android'
          ? BackHandler.addEventListener('hardwareBackPress', () => {
              goBackOr(null);

              return true;
            })
          : null;

      removeGuard.current = remove;

      return () => {
        remove();
        subscription?.remove();
      };
    }, [isGuarding])
  );

  return release;
}
