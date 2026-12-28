import { OverlayProvider } from '@gluestack-ui/core/overlay/creator';
import React, { createContext, useContext, useEffect } from 'react';
import { Keyboard, Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';

import { BottomInsetConsumedContext } from '../safe-area-view';
import { ModalToastHost } from '../toast/toast-container';

const FADE_IN_MS = 200;

const TopWindowContext = createContext(false);

/**
 * Whether a modal is drawn in a `TopWindow`: iOS only, where it asks to be above everything or is opened from inside a
 * modal that is. A view above the screens has no screen to present from, so iOS could not show a native modal from there.
 */
export const useIsInTopWindow = (aboveEverything = false): boolean => {
  const isInsideOne = useContext(TopWindowContext);

  return Platform.OS === 'ios' && (aboveEverything || isInsideOne);
};

interface TopWindowProps {
  children: React.ReactNode;
  isFadingIn?: boolean;
  testID?: string;
}

/**
 * Content over the whole iOS window: above every sheet, drawer and dialog that is open, wherever it is mounted. It is a
 * view, not a presented modal, so it never waits for one to close, and one closing underneath does not take it along.
 */
export function TopWindow({ children, isFadingIn = false, testID }: TopWindowProps) {
  // The keyboard of a field underneath is above even this, and would go on typing into that field.
  useEffect(() => Keyboard.dismiss(), []);

  return (
    <TopWindowContext.Provider value={true}>
      <FullWindowOverlay>
        <GestureHandlerRootView style={styles.fill} testID={testID}>
          <SafeAreaProvider>
            <BottomInsetConsumedContext.Provider value={false}>
              <Animated.View style={styles.fill} entering={isFadingIn ? FadeIn.duration(FADE_IN_MS) : undefined}>
                <OverlayProvider>{children}</OverlayProvider>
              </Animated.View>
              <ModalToastHost />
            </BottomInsetConsumedContext.Provider>
          </SafeAreaProvider>
        </GestureHandlerRootView>
      </FullWindowOverlay>
    </TopWindowContext.Provider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
