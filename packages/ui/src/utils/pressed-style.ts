import { type PressableStateCallbackType, type StyleProp, StyleSheet, type ViewStyle } from 'react-native';

/** How far a control fades while a finger is on it (`data-[active=true]:opacity-70` in the `Pressable` primitive). */
export const PRESSED_OPACITY = 0.7;

/**
 * The `style` of a React Native `Pressable` that is styled with plain styles (no className): the same press feedback the
 * `Pressable` primitive gives. A backdrop or any other pressable that should not react keeps a plain style.
 */
export const withPressedStyle =
  (style?: StyleProp<ViewStyle>) =>
  ({ pressed }: PressableStateCallbackType): ViewStyle => {
    const base = StyleSheet.flatten(style) ?? {};

    return pressed ? { ...base, opacity: PRESSED_OPACITY } : base;
  };
