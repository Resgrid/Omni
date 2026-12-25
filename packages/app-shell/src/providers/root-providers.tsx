import { FormFactorProvider, getThemeColors, GluestackUIProvider, ThemedStatusBar, ToastContainer, useResolvedColorScheme } from '@resgrid/ui';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import React, { type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { getAppShellOptions } from '../runtime/shell-config';
import { useShellStore } from '../runtime/shell-state';
import { ShellInboxProvider } from './inbox-provider';
import { PushNotificationModalHost } from './push-modal-host';

type NavigationThemeValue = typeof DefaultTheme;

/**
 * React Navigation's own light and dark greys are not the app's: they showed behind a screen while it slid in, and under
 * a rubber-banding list, as a flash of another background. These are its themes in the design tokens (its fonts stay). The
 * background is the page colour screens paint (`bg-background-50`), so one that returns a bare empty state has it too.
 */
const navigationTheme = (scheme: 'light' | 'dark'): NavigationThemeValue => {
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const colors = getThemeColors(scheme);

  return {
    ...base,
    colors: { ...base.colors, primary: colors.primaryStrong, background: colors.surface, card: colors.surface, text: colors.text, border: colors.border, notification: colors.error },
  };
};

/** Built once: a new object each render would re-render every navigator. */
export const NAVIGATION_THEMES = { light: navigationTheme('light'), dark: navigationTheme('dark') } as const;

/** React Navigation's theme follows the resolved scheme (must sit inside GluestackUIProvider, which publishes it). */
function NavigationTheme({ children }: { children?: ReactNode }) {
  const scheme = useResolvedColorScheme();

  return <ThemeProvider value={NAVIGATION_THEMES[scheme]}>{children}</ThemeProvider>;
}

/**
 * The one provider order for every variant (omni-plan §5.4): GestureHandlerRootView → KeyboardProvider →
 * SafeAreaProvider → FormFactorProvider → GluestackUIProvider (stored theme) → navigation theme → Novu inbox provider
 * (always mounted) → app, with the push modal and toast hosts drawn above it. No flash-message, no gorhom.
 */
export function RootProviders({ children }: { children?: ReactNode }) {
  // The user's choice, not the resolved scheme: handing the provider 'light'/'dark' pinned Appearance and a 'system'
  // choice stopped following the OS (Responder).
  const themeMode = useShellStore((state) => state.themeMode);
  const kiosk = getAppShellOptions().kiosk;

  return (
    <GestureHandlerRootView style={styles.root}>
      <KeyboardProvider>
        <SafeAreaProvider>
          <FormFactorProvider kiosk={kiosk}>
            <GluestackUIProvider mode={themeMode}>
              <NavigationTheme>
                <ShellInboxProvider>{children}</ShellInboxProvider>
              </NavigationTheme>
              <ThemedStatusBar />
              <PushNotificationModalHost />
              <ToastContainer />
            </GluestackUIProvider>
          </FormFactorProvider>
        </SafeAreaProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
