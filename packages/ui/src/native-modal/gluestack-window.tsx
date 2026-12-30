import React from 'react';

import { useIsScreenInFront } from './screen-in-front';
import { MODAL_ANIMATED_DISMISS_MS, ModalWindowContext, useModalWindowTurn } from './window-turn';

interface GluestackModalWindow {
  /** What to pass as the overlay's `isOpen`. */
  isOpen: boolean | undefined;
  /** For the `ModalWindowScope` around its content; null while the overlay is not a native window. */
  windowId: string | null;
}

/**
 * A gluestack overlay with `useRNModal` opens its own native Modal: it takes its turn like a `NativeModal`. With or without
 * one, it shows only while its screen is in front.
 */
export function useGluestackModalWindow(wantsOpen: boolean | undefined, useRNModal: boolean | undefined): GluestackModalWindow {
  const isScreenInFront = useIsScreenInFront();
  const isOpen = wantsOpen === undefined ? undefined : wantsOpen && isScreenInFront;
  const isWindow = useRNModal === true && isOpen !== undefined;
  const turn = useModalWindowTurn(isWindow && isOpen, { dismissMs: MODAL_ANIMATED_DISMISS_MS, reportsShown: false });

  return isWindow ? { isOpen: turn.isShown, windowId: turn.windowId } : { isOpen, windowId: null };
}

/** Marks what is presented from inside a native window; draws nothing itself. */
export function ModalWindowScope({ windowId, children }: { windowId: string | null; children: React.ReactNode }) {
  const outer = React.useContext(ModalWindowContext);

  return <ModalWindowContext.Provider value={windowId ?? outer}>{children}</ModalWindowContext.Provider>;
}
