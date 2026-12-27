import { createContext, useCallback, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

/**
 * iOS presents one modal at a time from the same place, and drops a modal opened while another is still up, even one that
 * is closing. React Native then believes the dropped modal is showing: it never appears, opening it again does nothing,
 * and the screen takes no more touches until the app restarts. Modals therefore take turns: one waits until the modal
 * before it is gone. A modal inside another is presented by that one, so it waits only for its own siblings.
 */
interface WindowTurn {
  /** The modal this one is presented from; null for the app window. */
  parentId: string | null;
  /** `unseen`: allowed to open but not on screen (its screen is covered), so it holds nobody back. */
  state: 'waiting' | 'open' | 'unseen' | 'closing';
  /** Has been on screen. */
  isSeen: boolean;
  onTurn: () => void;
}

/** A modal that was allowed to open and has not appeared by now is in a covered screen, and must not hold others back. */
export const MODAL_UNSEEN_AFTER_MS = 1500;

/** The longest iOS takes to fade or slide a modal out, for one that cannot report it (removed while open). */
export const MODAL_ANIMATED_DISMISS_MS = 700;

/** The same for a modal that closes without an animation. */
export const MODAL_INSTANT_DISMISS_MS = 50;

let turns: WindowTurn[] = [];

const startNext = (parentId: string | null): void => {
  const siblings = turns.filter((turn) => turn.parentId === parentId);

  if (siblings.some((turn) => turn.state === 'open' || turn.state === 'closing')) return;

  const next = siblings.find((turn) => turn.state === 'waiting');

  if (!next) return;
  next.state = 'open';
  next.onTurn();
};

const endTurn = (turn: WindowTurn): void => {
  if (!turns.includes(turn)) return;
  turns = turns.filter((entry) => entry !== turn);
  startNext(turn.parentId);
};

let waitsForDismissal = true;

/**
 * For tests: forgets the turns of the test before. Jest shows no native window, so by default a modal is gone as soon as it
 * closes; pass `waitsForDismissal` to keep the wait.
 */
export const resetModalWindowTurns = (options: { waitsForDismissal: boolean }): void => {
  turns = [];
  waitsForDismissal = options.waitsForDismissal;
};

/** The native modal around this component, null in the app window. */
export const ModalWindowContext = createContext<string | null>(null);

export interface ModalWindowTurn {
  /** Give this to the `ModalWindowContext` around the modal's content. */
  windowId: string;
  /** Whether the modal may be on screen: `visible`, once the modal before it is gone. */
  isShown: boolean;
  onShown: () => void;
  onDismissed: () => void;
}

export interface ModalWindowOptions {
  /** How long the modal takes to go when it cannot report it. */
  dismissMs: number;
  /** The caller passes on `onShown`; without it, a modal allowed to open counts as shown. */
  reportsShown: boolean;
}

/** A native modal's turn on screen (iOS). Android and the web stack modals themselves, so there `isShown` is `visible`. */
export function useModalWindowTurn(visible: boolean, { dismissMs, reportsShown }: ModalWindowOptions): ModalWindowTurn {
  const windowId = useId();
  const parentId = useContext(ModalWindowContext);
  const takesTurns = Platform.OS === 'ios';
  const [hasTurn, setHasTurn] = useState(false);
  const current = useRef<WindowTurn | null>(null);
  const closing = useRef<WindowTurn | null>(null);
  const latestDismissMs = useRef(dismissMs);

  useLayoutEffect(() => {
    latestDismissMs.current = dismissMs;
  }, [dismissMs]);

  useLayoutEffect(() => {
    if (!takesTurns || !visible) return undefined;

    let unseenTimer: ReturnType<typeof setTimeout> | null = null;

    const turn: WindowTurn = {
      parentId,
      state: 'waiting',
      isSeen: false,
      onTurn: () => {
        setHasTurn(true);

        if (!reportsShown) return;
        unseenTimer = setTimeout(() => {
          if (turn.state !== 'open' || turn.isSeen) return;
          turn.state = 'unseen';
          startNext(turn.parentId);
        }, MODAL_UNSEEN_AFTER_MS);
      },
    };

    current.current = turn;
    turns = [...turns, turn];
    startNext(parentId);

    return () => {
      if (unseenTimer) clearTimeout(unseenTimer);
      current.current = null;
      setHasTurn(false);

      if (turn.state !== 'open' || !waitsForDismissal) {
        endTurn(turn);

        return;
      }

      turn.state = 'closing';
      closing.current = turn;
      setTimeout(() => endTurn(turn), latestDismissMs.current);
    };
  }, [parentId, reportsShown, takesTurns, visible]);

  const onShown = useCallback(() => {
    if (!current.current) return;
    current.current.isSeen = true;
    current.current.state = 'open';
  }, []);

  const onDismissed = useCallback(() => {
    if (closing.current) endTurn(closing.current);
    closing.current = null;
  }, []);

  return useMemo(() => ({ windowId, isShown: visible && (hasTurn || !takesTurns), onShown, onDismissed }), [hasTurn, onDismissed, onShown, takesTurns, visible, windowId]);
}
