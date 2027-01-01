'use client';
import { createContext, useContext, useMemo } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export { SafeAreaView } from 'react-native-safe-area-context';

/**
 * True for screens drawn above a bottom tab bar: the tab bar already keeps itself clear of the home indicator and the
 * Android navigation bar, so a control pinned to the bottom of such a screen must not add that inset again. The app
 * shell provides it around its tab navigators (Unit, IC, Responder's home tabs); a native modal resets it, as its window
 * reaches the bottom of the display. Default: not consumed (a screen in a stack reaches the bottom edge).
 */
export const BottomInsetConsumedContext = createContext(false);

/**
 * The bottom safe-area inset a control pinned to the bottom of the current screen (a FAB, a composer, an alert) has to
 * keep clear of: the device's inset, or 0 above a bottom tab bar that already pads it.
 */
export function useBottomSafeAreaInset(): number {
  const insets = useSafeAreaInsets();
  const consumed = useContext(BottomInsetConsumedContext);

  return consumed ? 0 : insets.bottom;
}

/**
 * What a tab bar keeps clear for the iPhone home indicator. The indicator ends 13 pt above the edge, but the portrait
 * inset is 34 pt: under a tab bar the rest is an empty strip that makes the bar look far taller than on Android.
 */
const IOS_TAB_BAR_MAX_BOTTOM_INSET = 22;

/**
 * `safeAreaInsets` for a bottom tab navigator inside the app shell (its tabs, Responder's home tabs). The shell's content
 * already pads the left and right insets of a landscape phone, so the bar pads only the bottom one: on iOS just enough to
 * clear the home indicator, elsewhere the whole inset (Android's three-button bar covers all of it).
 */
export function useTabBarSafeAreaInsets(): { left: number; right: number; bottom: number } {
  const inset = useBottomSafeAreaInset();
  const bottom = Platform.OS === 'ios' ? Math.min(inset, IOS_TAB_BAR_MAX_BOTTOM_INSET) : inset;

  return useMemo(() => ({ left: 0, right: 0, bottom }), [bottom]);
}
