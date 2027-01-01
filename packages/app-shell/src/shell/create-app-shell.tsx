import { reportOperatorActivity, updateActivity } from '@resgrid/auth';
import type { VariantManifest } from '@resgrid/config';
import { isDev, recordUserActivity } from '@resgrid/core';
import { useBadgeCountLookup } from '@resgrid/data';
import { AppBarExitContext, BottomInsetConsumedContext, countBadgeColors, formatBadgeCount, useFormFactor, useTabBarSafeAreaInsets, useThemeColors } from '@resgrid/ui';
import { Stack, Tabs } from 'expo-router';
import React, { type ComponentProps, type ComponentType, useCallback, useEffect, useMemo, useRef } from 'react';
import { type ColorValue, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ShellGate } from '../gate/shell-gate';
import { useShellTranslation } from '../i18n';
import { type NavRegistry, navRouteName } from '../nav/define-nav';
import { buildTabScreens, findUnregisteredRoutes } from '../nav/filter';
import { useNavFilterContext, useNavLabel } from '../nav/use-nav-items';
import { getShellNav } from '../runtime/shell-config';
import { ShellUpdateNotice } from '../updates/update-notice';
import { ShellBadgeCounts } from './badge-counts';
import { ShellHeader, useHeaderLeading } from './header';
import { PushAlertsOffBanner, RegisteredBanners, RegisteredOverlays, SessionInitFailedBanner, ShellRealtimeBanner, ShellSyncAttentionToast } from './overlays';
import { RegisteredProviders } from './registered-providers';
import { ShellProvider, useShell } from './shell-context';
import { DrawerSidebar, InlineSidebar } from './sidebar';
import { isInlineSidebarShown } from './sidebar-mode';
import { TabScreenVisit } from './tab-screen-visit';

/**
 * Activity for the personal lock, the shared-session idle timer and the wall-display update restart, at most every 5 s
 * (a write per touch is too many).
 */
const ACTIVITY_THROTTLE_MS = 5_000;

/** At a desk most work is typing and scrolling, which the shell's touch responder never sees, nor anything inside a dialog. */
const WEB_ACTIVITY_EVENTS = ['keydown', 'pointerdown', 'wheel'] as const;

const WEB_ACTIVITY_LISTENER = { capture: true, passive: true } as const;

function useActivityCapture(): () => boolean {
  const last = useRef(0);

  const onActivity = useCallback(() => {
    const now = Date.now();

    if (now - last.current >= ACTIVITY_THROTTLE_MS) {
      last.current = now;
      updateActivity(now);
      reportOperatorActivity(false, now);
      recordUserActivity(now);
    }

    // Observe only: never take the responder from the touched control.
    return false;
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;

    for (const name of WEB_ACTIVITY_EVENTS) document.addEventListener(name, onActivity, WEB_ACTIVITY_LISTENER);

    return () => {
      for (const name of WEB_ACTIVITY_EVENTS) document.removeEventListener(name, onActivity, WEB_ACTIVITY_LISTENER);
    };
  }, [onActivity]);

  return onActivity;
}

/** Padding that keeps content clear of a landscape phone's notch; what is painted behind it runs edge to edge. */
interface SideInsets {
  paddingLeft: number;
  paddingRight: number;
}

const NO_SIDE_INSETS: SideInsets = { paddingLeft: 0, paddingRight: 0 };

/** The label pins its line: without one the web draws a line as tall as the font size and cuts the tails of "g" and "p".
 * The tab button keeps 5 pt clear on both sides, which the label takes back: Unit's eight tabs leave a 390 pt phone 49 pt each, and
 * "Contacts" needs 45 of them. The browser also caps a one-line text at its parent's width, hence the wider maximum.
 */
const TAB_LABEL_BELOW_ICON = { fontSize: 10, lineHeight: 13, marginHorizontal: -5, maxWidth: '130%' } as const;

/** Beside the icon the label's own end margin (12 pt) would cut "Contacts" and "Protocols" short. */
const TAB_LABEL_BESIDE_ICON = { marginEnd: 0 } as const;

type TabScreenLayout = NonNullable<ComponentProps<typeof Tabs>['screenLayout']>;

/**
 * Tabs generated from the nav registry: every registered route gets a screen; only available `tab` entries a button.
 * The tab bar keeps itself clear of the home indicator, so the screens above it tell their bottom controls (FABs,
 * composers) not to (`BottomInsetConsumedContext`); the screens and the bar pad the sides, each over its own colour. Tabs and
 * menu screens stay mounted; detail and form routes (placement `hidden`) live for one visit (`TabScreenVisit`).
 */
export function RegistryTabs({ nav, sideInsets = NO_SIDE_INSETS }: { nav: NavRegistry; sideInsets?: SideInsets }) {
  const context = useNavFilterContext();
  const label = useNavLabel();
  const colors = useThemeColors();
  const { formFactor, isLandscape } = useFormFactor();
  const tabBarInsets = useTabBarSafeAreaInsets();
  const { t } = useShellTranslation();
  const screens = useMemo(() => buildTabScreens(nav.entries, context, label), [nav, context, label]);
  // Tab badges (open calls, severe weather alerts…): ShellBadgeCounts asks for every visible entry's count.
  const badgeCount = useBadgeCountLookup();
  const badgeColors = countBadgeColors(colors);

  // Dev-time registry check: an (app) route without a nav entry would become an unlabeled tab.
  const screenListeners = useCallback(
    ({ route }: { route: { name: string } }) => {
      if (isDev()) {
        const missing = findUnregisteredRoutes([route.name], nav.entries);

        if (missing.length > 0) {
          throw new Error(`Route "(app)/${missing[0]}" has no nav registry entry. Add it to variants/<variant>/nav.ts (placement 'hidden' if it has no link).`);
        }
      }

      return {};
    },
    [nav]
  );

  // Expo Router drops a `layout` given to one Tabs.Screen, so the navigator's layout picks the detail and form routes.
  const visitRoutes = useMemo(() => new Set(nav.entries.filter((entry) => !(entry.staysMounted ?? entry.placement !== 'hidden')).map((entry) => navRouteName(entry))), [nav]);
  const screenLayout = useCallback<TabScreenLayout>(({ route, children }) => (visitRoutes.has(route.name.replace(/\/index$/, '')) ? <TabScreenVisit route={route}>{children}</TabScreenVisit> : children), [visitRoutes]);

  const hasLabelsBesideIcons = formFactor === 'phone' && isLandscape;

  return (
    <BottomInsetConsumedContext.Provider value>
      <Tabs
        backBehavior="history"
        screenLayout={screenLayout}
        safeAreaInsets={tabBarInsets}
        screenListeners={screenListeners}
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.primaryStrong,
          tabBarInactiveTintColor: colors.textMuted,
          // A phone held sideways has little height: the low bar, its labels beside the icons.
          tabBarLabelPosition: hasLabelsBesideIcons ? 'beside-icon' : undefined,
          sceneStyle: { ...sideInsets, backgroundColor: colors.surface },
          tabBarStyle: { ...sideInsets, backgroundColor: colors.background, borderTopColor: colors.border },
          // Unit has eight tabs: on a phone each label needs its tab's whole width, not what the tab's padding leaves.
          tabBarItemStyle: { paddingHorizontal: 0 },
          tabBarLabelStyle: hasLabelsBesideIcons ? TAB_LABEL_BESIDE_ICON : TAB_LABEL_BELOW_ICON,
        }}
      >
        {screens.map((screen) => {
          const Icon = screen.entry.icon;
          const badge = badgeCount(screen.entry.badge);

          return (
            <Tabs.Screen
              key={screen.name}
              name={screen.name}
              options={{
                title: screen.title,
                tabBarLabel: screen.tabLabel,
                tabBarButtonTestID: screen.entry.testID ?? `${screen.entry.id}-tab`,
                tabBarBadge: badge ? formatBadgeCount(badge) : undefined,
                tabBarBadgeStyle: { backgroundColor: badgeColors.background, color: badgeColors.text },
                tabBarAccessibilityLabel: badge ? t('shell.nav_item_with_count', { label: screen.title, count: badge }) : screen.title,
                ...(Icon
                  ? {
                      tabBarIcon: ({ color, size }: { color: ColorValue; size: number }) => (
                        <View>
                          <Icon color={typeof color === 'string' ? color : undefined} size={size} />
                        </View>
                      ),
                    }
                  : {}),
                // Expo Router 58 treats href: null as an inactive route and redirects away from it.
                // Hide only the button so drawer and detail routes remain navigable.
                ...(screen.visible ? {} : { tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }),
              }}
            />
          );
        })}
      </Tabs>
    </BottomInsetConsumedContext.Provider>
  );
}

/**
 * The drawer shells' routes (Responder, Dispatch, BigBoard): a header-less stack, so the screens below the current one stay
 * mounted. A Slot rendered only the current route, so opening a call or a chat channel threw away the screen underneath —
 * Back rebuilt it, and nested layouts (Home's Status / Calls tabs) came back on their first screen. Legacy Responder kept
 * them mounted by pushing details onto its root stack. No transition: switching screens looks as it did under the Slot.
 */
const DRAWER_STACK_OPTIONS = { headerShown: false, animation: 'none' } as const;

/**
 * The shell's left and right safe-area padding (a landscape phone's notch or Dynamic Island, and the opposite edge):
 * the banners and the content keep clear of both. The left edge belongs to an inline sidebar while one shows, which
 * pads it itself.
 */
export function shellSideInsets(insets: { left: number; right: number }, isSidebarShown: boolean) {
  return {
    banners: { paddingLeft: insets.left, paddingRight: insets.right },
    content: { paddingLeft: isSidebarShown ? 0 : insets.left, paddingRight: insets.right },
  };
}

function ShellFrame({ variant, nav }: { variant: VariantManifest; nav: NavRegistry }) {
  const colors = useThemeColors();
  const shell = useShell();
  const insets = useSafeAreaInsets();
  const onTouchCapture = useActivityCapture();
  // The app bar owns leaving the screen (back, or the menu at the top level): in-content headers title it instead.
  const { exit } = useHeaderLeading(nav);
  const isTabs = variant.shell.kind === 'tabs';
  const sides = shellSideInsets(insets, isInlineSidebarShown(shell.sidebarMode, shell.isMenuOpen));

  return (
    <View style={StyleSheet.flatten([styles.fill, { backgroundColor: colors.background }])} onStartShouldSetResponderCapture={onTouchCapture} testID={`app-shell-${variant.shell.kind}`}>
      <ShellHeader nav={nav} />
      <View style={sides.banners} testID="shell-banners">
        <SessionInitFailedBanner />
        <PushAlertsOffBanner />
        <ShellRealtimeBanner />
        <RegisteredBanners />
      </View>
      <View style={styles.body}>
        <InlineSidebar nav={nav} />
        <View style={StyleSheet.flatten([styles.content, { backgroundColor: colors.surface }, isTabs ? undefined : sides.content])} testID="shell-content">
          <AppBarExitContext.Provider value={exit}>{isTabs ? <RegistryTabs nav={nav} sideInsets={sides.content} /> : <Stack screenOptions={DRAWER_STACK_OPTIONS} />}</AppBarExitContext.Provider>
        </View>
      </View>
      <DrawerSidebar nav={nav} />
      <ShellBadgeCounts nav={nav} />
      <ShellSyncAttentionToast />
      <ShellUpdateNotice />
      <RegisteredOverlays />
    </View>
  );
}

export interface CreateAppShellOptions {
  /** Defaults to the nav registered with `configureAppShell`. */
  nav?: NavRegistry;
}

/**
 * The `(app)` group layout for a variant (`variants/<v>/app/(app)/_layout.tsx`):
 *
 * ```ts
 * export default createAppShell(variant);
 * ```
 *
 * `shell.kind` picks the frame — `drawer-slot` (header + header-less stack: Responder, Dispatch, BigBoard) or `tabs` (header + tab
 * bar from the nav registry: Unit, IC) — and `shell.sidebar` the sidebar per form factor. Everything inside is gated by
 * ShellGate.
 */
export function createAppShell(variant: VariantManifest, options: CreateAppShellOptions = {}): ComponentType {
  function AppShellLayout() {
    const nav = options.nav ?? getShellNav();

    return (
      <ShellGate>
        <ShellProvider variant={variant}>
          <RegisteredProviders>
            <ShellFrame variant={variant} nav={nav} />
          </RegisteredProviders>
        </ShellProvider>
      </ShellGate>
    );
  }

  AppShellLayout.displayName = `AppShell(${variant.id})`;

  return AppShellLayout;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: { flex: 1, flexDirection: 'row' },
  content: { flex: 1 },
});
