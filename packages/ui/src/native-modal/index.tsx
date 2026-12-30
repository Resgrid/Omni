import React, { useLayoutEffect } from 'react';
// eslint-disable-next-line no-restricted-imports -- this is the one sanctioned wrapper around React Native's Modal.
import { Keyboard, Modal, type ModalProps, Platform, StyleSheet, View, type ViewProps } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BottomInsetConsumedContext } from '../safe-area-view';
import { ModalToastHost } from '../toast/toast-container';
import { useIsScreenInFront } from './screen-in-front';
import { TopWindow, useIsInTopWindow } from './top-window';
import { MODAL_ANIMATED_DISMISS_MS, MODAL_INSTANT_DISMISS_MS, ModalWindowContext, useModalWindowTurn } from './window-turn';

/** iOS defaults a Modal to portrait-only, which rotates a landscape iPad/board back to portrait. */
export const ALL_ORIENTATIONS: NonNullable<ModalProps['supportedOrientations']> = ['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right'];

export interface NativeModalProps extends ModalProps {
  /**
   * For what the app shows by itself, at any moment (an incoming push, an offer, an identity check): on iOS it is drawn above
   * whatever sheet or dialog is open. Android and the web put the newest modal on top anyway.
   */
  aboveEverything?: boolean;
}

/**
 * React Native's Modal with a toast host inside it. Use it instead of importing Modal from
 * 'react-native' directly (ESLint enforces this).
 *
 * A native Modal is its own window above the app, so toasts drawn in the app window — every error
 * or confirmation shown while the modal is open — sit underneath it where nobody sees them.
 * All orientations are allowed unless the caller narrows them.
 *
 * Opening it puts the soft keyboard away: iOS leaves a field of the screen underneath focused, and its keyboard would cover
 * the modal's own buttons.
 *
 * On iOS it opens once a modal closing before it is gone (`useModalWindowTurn`), so closing a menu or sheet and opening a
 * dialog in the same press is safe. A dialog over a sheet that stays open must be rendered inside that sheet: beside it,
 * it waits for the sheet to close. A pop-up that belongs to no screen passes `aboveEverything` instead.
 *
 * It shows only while the screen it belongs to is in front: when a link or a tapped notification opens another page, the page
 * is not behind the sheet, and the sheet is there again on the way back.
 *
 * The modal gets its own SafeAreaProvider, so safe-area insets inside it describe the modal's window
 * rather than the app's: none at the top of an iOS page sheet, the status bar and cutout on Android
 * (where every modal is drawn edge to edge). The window covers any tab bar of the screen that opened it, so the bottom
 * inset is never consumed inside it (`useBottomSafeAreaInset`).
 */
export const NativeModal: React.FC<NativeModalProps> = ({ children, supportedOrientations = ALL_ORIENTATIONS, visible, animationType, onShow, onDismiss, aboveEverything, ...props }) => {
  const isAnimated = animationType === 'fade' || animationType === 'slide';
  const isInTopWindow = useIsInTopWindow(aboveEverything);
  const isScreenInFront = useIsScreenInFront();
  const isVisible = visible !== false && (isScreenInFront || isInTopWindow);
  const { windowId, isShown, onShown, onDismissed } = useModalWindowTurn(isVisible && !isInTopWindow, { dismissMs: isAnimated ? MODAL_ANIMATED_DISMISS_MS : MODAL_INSTANT_DISMISS_MS, reportsShown: true });

  // In a layout effect, before a field inside the modal can take the focus. The web needs nothing: focus moves with the modal.
  useLayoutEffect(() => {
    if (isVisible && Platform.OS !== 'web') Keyboard.dismiss();
  }, [isVisible]);

  const handleShow: ModalProps['onShow'] = (event) => {
    onShown();
    onShow?.(event);
  };

  const handleDismiss = () => {
    onDismissed();
    onDismiss?.();
  };

  if (isInTopWindow) {
    return isVisible ? (
      <TopWindow isFadingIn={isAnimated} testID={props.testID}>
        {children}
      </TopWindow>
    ) : null;
  }

  return (
    <Modal supportedOrientations={supportedOrientations} {...props} visible={isShown} animationType={animationType} onShow={handleShow} onDismiss={handleDismiss}>
      <SafeAreaProvider>
        <BottomInsetConsumedContext.Provider value={false}>
          <ModalWindowContext.Provider value={windowId}>
            {children}
            <ModalToastHost />
          </ModalWindowContext.Provider>
        </BottomInsetConsumedContext.Provider>
      </SafeAreaProvider>
    </Modal>
  );
};

export interface NativeModalScreenProps extends ViewProps {
  className?: string;
}

/**
 * Root view of an opaque (page-sheet or full-screen) NativeModal. It fills the modal and pads its
 * content clear of the status bar, camera cutout and home indicator, so a sheet's header and close
 * button are never drawn — or tapped — under the system bars. Give it the sheet's background.
 */
export const NativeModalScreen: React.FC<NativeModalScreenProps> = ({ children, style, ...props }) => {
  const insets = modalScreenInsets(useSafeAreaInsets());

  return (
    <View style={StyleSheet.flatten([styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }, style])} {...props}>
      {children}
    </View>
  );
};

const NO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };

/**
 * The padding a modal screen keeps clear of the system bars. On the web there are none, and the modal's own
 * SafeAreaProvider measures while the sheet is still sliding in from below the window, so it reports a bottom
 * inset as tall as the window: padded by that, the sheet's content collapsed to nothing (pickers opened empty).
 */
export const modalScreenInsets = (insets: { top: number; bottom: number; left: number; right: number }) => (Platform.OS === 'web' ? NO_INSETS : insets);

const styles = StyleSheet.create({
  screen: { flex: 1 },
});
