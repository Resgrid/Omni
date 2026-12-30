import { useIsFocused } from 'expo-router';
import { NavigationContext } from 'expo-router/react-navigation';
import { useContext } from 'react';

/**
 * Whether the screen around this component is the one in front. True outside the navigator (the shell's own pop-ups belong
 * to no screen). A navigator keeps the screens underneath mounted, open sheets included, so a link or a tapped notification
 * would otherwise open its page behind the sheet of the page before.
 */
export function useIsScreenInFront(): boolean {
  const isInNavigator = useContext(NavigationContext) !== undefined;

  // `useIsFocused` throws outside a navigator. A mounted component never moves in or out of one, so the order of hooks holds.
  // eslint-disable-next-line react-hooks/rules-of-hooks -- see above
  return isInNavigator ? useIsFocused() : true;
}
