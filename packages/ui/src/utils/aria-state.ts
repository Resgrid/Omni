import type { AccessibilityRole, AccessibilityState, Role } from 'react-native';

type AriaChecked = boolean | 'mixed';

/** React Native's types have no `aria-pressed`; React Native Web reads it and native ignores it. */
export type AriaPressedProps = { 'aria-pressed'?: AriaChecked };

type StateSource = AriaPressedProps & {
  role?: Role;
  accessibilityRole?: AccessibilityRole;
  accessibilityState?: AccessibilityState;
  'aria-checked'?: AriaChecked;
  'aria-selected'?: boolean;
};

export type AriaStateProps = AriaPressedProps & { 'aria-checked'?: AriaChecked; 'aria-selected'?: boolean };

/**
 * React Native Web 0.21 drops `accessibilityState`, so on the web a radio, checkbox or switch has no `aria-checked`, a
 * tab no `aria-selected` and a toggle button no `aria-pressed`: a screen reader cannot say which option is on, which
 * tab is open or which toggle is down. These are the aria props that carry the same state (an explicit aria prop
 * wins). `selected` becomes `aria-selected` only on a tab and `aria-pressed` only on a button, the roles where ARIA
 * allows them. Native reads `aria-checked` and `aria-selected` before `accessibilityState`, so its state is unchanged.
 */
export const ariaStateProps = (props: StateSource, defaultRole?: Role): AriaStateProps => {
  const role = props.role ?? props.accessibilityRole ?? defaultRole;
  const selected = props.accessibilityState?.selected;

  return {
    'aria-checked': props['aria-checked'] ?? props.accessibilityState?.checked,
    'aria-selected': props['aria-selected'] ?? (role === 'tab' ? selected : undefined),
    'aria-pressed': props['aria-pressed'] ?? (role === 'button' ? selected : undefined),
  };
};
