import { getBaseApiUrl, securityStore, useAuthStore } from '@resgrid/auth';
import { useBadgeCount } from '@resgrid/data';
import { Avatar, AvatarFallbackText, AvatarImage, CountBadge, leaveThrough, SideDrawer, Text, useThemeColors } from '@resgrid/ui';
import { type Href, usePathname, useRouter } from 'expo-router';
import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react-native';
import React, { type ReactNode, useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useShellTranslation } from '../i18n';
import { type NavGroup, type NavRegistry, normalizeHref } from '../nav/define-nav';
import { buildNavMenu, groupBadgeKeys, isPathInItems } from '../nav/menu';
import { type NavItem, useNavItems, useNavLabel } from '../nav/use-nav-items';
import { getShellState, setShellState, useShellStore } from '../runtime/shell-state';
import { type SidebarContentProps, useSidebarContent } from '../runtime/slots';
import { useShell } from './shell-context';
import { isInlineSidebarShown, PANEL_SIDEBAR_WIDTH, permanentSidebarWidth } from './sidebar-mode';

interface MenuRowProps {
  item: NavItem;
  active: boolean;
  onPress: (item: NavItem) => void;
  /** Listed under a group: set in from it, with the entry's label for that place. */
  nested?: boolean;
}

function MenuRow({ item, active, onPress, nested = false }: MenuRowProps) {
  const colors = useThemeColors();
  const { t } = useShellTranslation();
  const Icon = item.icon;
  const color = active ? colors.primaryStrong : colors.textMuted;
  // The entry's count (open calls, unread messages / chats / notifications, severe weather alerts); null hides it.
  const count = useBadgeCount(item.entry.badge);
  const label = nested ? item.groupLabel : item.label;

  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={count ? t('shell.nav_item_with_count', { label, count }) : label}
      accessibilityState={{ selected: active }}
      onPress={() => onPress(item)}
      style={({ pressed }) =>
        StyleSheet.flatten([styles.row, nested ? styles.rowNested : null, active ? { backgroundColor: colors.token('primary-500', 0.12) } : pressed ? { backgroundColor: colors.surfaceRaised } : null])
      }
      testID={item.testID}
    >
      {Icon ? (
        <View style={styles.rowIcon}>
          <Icon size={22} color={color} />
        </View>
      ) : null}
      <Text style={StyleSheet.flatten([styles.rowLabel, { color: active ? colors.primaryStrong : colors.icon }, active ? styles.rowLabelActive : null])} numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.rowBadge}>
        <CountBadge count={count} testID={`${item.testID}-badge`} />
      </View>
    </Pressable>
  );
}

interface MenuGroupProps {
  group: NavGroup;
  items: readonly NavItem[];
  /** The current screen's path. */
  pathname: string;
  onPress: (item: NavItem) => void;
}

/** An expandable parent row and, while open, its entries. Closed, it carries what they would show: their count and the highlight. */
function MenuGroup({ group, items, pathname, onPress }: MenuGroupProps) {
  const colors = useThemeColors();
  const { t } = useShellTranslation();
  const label = useNavLabel()(group);
  const holdsScreen = isPathInItems(pathname, items);
  const isOpen = useShellStore((state) => state.menuGroupsOpen[group.id]) ?? holdsScreen;
  const badge = useMemo(() => groupBadgeKeys(items), [items]);
  const total = useBadgeCount(badge);
  const count = isOpen ? null : total;
  const active = holdsScreen && !isOpen;
  const Icon = group.icon;
  const Chevron = isOpen ? ChevronUpIcon : ChevronDownIcon;
  const testID = `nav-group-${group.id}`;

  return (
    <>
      <Pressable
        accessibilityRole="menuitem"
        accessibilityLabel={count ? t('shell.nav_item_with_count', { label, count }) : label}
        aria-expanded={isOpen}
        onPress={() => setShellState({ menuGroupsOpen: { ...getShellState().menuGroupsOpen, [group.id]: !isOpen } })}
        style={({ pressed }) => StyleSheet.flatten([styles.row, active ? { backgroundColor: colors.token('primary-500', 0.12) } : pressed ? { backgroundColor: colors.surfaceRaised } : null])}
        testID={testID}
      >
        {Icon ? (
          <View style={styles.rowIcon}>
            <Icon size={22} color={active ? colors.primaryStrong : colors.textMuted} />
          </View>
        ) : null}
        <Text style={StyleSheet.flatten([styles.rowLabel, { color: active ? colors.primaryStrong : colors.icon }, active ? styles.rowLabelActive : null])} numberOfLines={1}>
          {label}
        </Text>
        <View style={styles.rowBadge}>
          <CountBadge count={count} testID={`${testID}-badge`} />
        </View>
        <View style={styles.rowChevron}>
          <Chevron size={18} color={colors.textMuted} />
        </View>
      </Pressable>
      {isOpen ? items.map((item) => <MenuRow key={item.id} item={item} active={normalizeHref(item.href) === pathname} onPress={onPress} nested />) : null}
    </>
  );
}

/** The member's avatar (Core serves a default image when none is uploaded). */
const avatarImageUrl = (userId: string): string => `${getBaseApiUrl()}/Avatars/Get?id=${encodeURIComponent(userId)}`;

/** Who is signed in, to which department: avatar, name and department from the rights DTO. Nothing until rights load. */
export function MenuProfile() {
  const colors = useThemeColors();
  const fullName = securityStore((state) => state.rights?.FullName?.trim() ?? '');
  const departmentName = securityStore((state) => state.rights?.DepartmentName?.trim() ?? '');
  const userId = useAuthStore((state) => state.userId);
  const photo = userId ? avatarImageUrl(userId) : null;
  // The initials stand in only until the photo is there: Core's default photo is see-through, and they showed behind it.
  const [loadedPhoto, setLoadedPhoto] = useState<string | null>(null);

  if (!fullName && !departmentName) {
    return null;
  }

  return (
    <View style={StyleSheet.flatten([styles.profile, { borderBottomColor: colors.border }])} testID="shell-nav-profile">
      <Avatar size="md">
        {photo !== null && loadedPhoto === photo ? null : <AvatarFallbackText testID="shell-nav-profile-initials">{fullName || departmentName}</AvatarFallbackText>}
        {photo ? <AvatarImage source={{ uri: photo }} onLoad={() => setLoadedPhoto(photo)} testID="shell-nav-profile-avatar" /> : null}
      </Avatar>
      <View style={styles.profileText}>
        {fullName ? (
          <Text style={StyleSheet.flatten([styles.profileName, { color: colors.text }])} numberOfLines={1} testID="shell-nav-profile-name">
            {fullName}
          </Text>
        ) : null}
        {departmentName ? (
          <Text style={StyleSheet.flatten([styles.profileDepartment, { color: colors.textMuted }])} numberOfLines={1} testID="shell-nav-profile-department">
            {departmentName}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export interface NavMenuProps extends SidebarContentProps {
  /** Shown between the profile and the entries (Responder's voice and stream buttons, `member-menu`). */
  actions?: ReactNode;
}

/** The built-in `menu` sidebar content: the variant's nav entries (tab + sidebar placements) in their groups, flag/capability filtered. */
export function NavMenu({ nav, onNavigate, actions }: NavMenuProps) {
  const items = useNavItems(nav, ['tab', 'sidebar']);
  const nodes = useMemo(() => buildNavMenu(items, nav.groups), [items, nav]);
  const pathname = normalizeHref(usePathname());
  const router = useRouter();
  const { variant } = useShell();
  const { t } = useShellTranslation();
  const isDrawerStack = variant.shell.kind === 'drawer-slot';

  const onPress = useCallback(
    (item: NavItem) => {
      // The section already showing stays as it is (its search, filters and tab); the menu just closes.
      if (normalizeHref(item.href) === pathname) {
        onNavigate();

        return;
      }

      // The drawer shells keep the screens under the current one mounted. `navigate` pushes, so a menu hop first goes
      // back to the first screen (normally Home, which keeps its tab and list) and opens the section from there: one
      // mounted screen per open section rather than one per hop. Unit and IC switch tabs as before.
      // That drops the page on screen, so one with unsaved work asks first. Unit and IC keep it under the new tab.
      onNavigate();

      const open = () => {
        if (isDrawerStack && router.canDismiss()) router.dismissAll();

        router.navigate(item.href as Href);
      };

      if (isDrawerStack) leaveThrough(open);
      else open();
    },
    [isDrawerStack, onNavigate, pathname, router]
  );

  return (
    <ScrollView contentContainerStyle={styles.menu} testID="shell-nav-menu">
      <MenuProfile />
      {actions ? (
        <View style={styles.actions} testID="shell-nav-actions">
          {actions}
        </View>
      ) : null}
      <View accessibilityRole="menu" accessibilityLabel={t('shell.navigation')}>
        {nodes.map((node) =>
          node.kind === 'group' ? (
            <MenuGroup key={`group-${node.group.id}`} group={node.group} items={node.items} pathname={pathname} onPress={onPress} />
          ) : (
            <MenuRow key={node.item.id} item={node.item} active={normalizeHref(node.item.href) === pathname} onPress={onPress} />
          )
        )}
      </View>
    </ScrollView>
  );
}

/**
 * Sidebar content for the manifest's `shell.sidebarContent`: a registered component (Unit's status console, Responder's
 * member menu), else the menu.
 */
export function SidebarContent({ nav, onNavigate }: SidebarContentProps) {
  const shell = useShell();
  const Registered = useSidebarContent(shell.variant.shell.sidebarContent);

  return Registered ? <Registered nav={nav} onNavigate={onNavigate} /> : <NavMenu nav={nav} onNavigate={onNavigate} />;
}

/** The inline sidebar (permanent column or Dispatch panel) when the current mode shows one. */
export function InlineSidebar({ nav }: { nav: NavRegistry }) {
  const shell = useShell();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const noop = useCallback(() => undefined, []);
  const isPermanent = shell.sidebarMode === 'permanent';

  if (!isInlineSidebarShown(shell.sidebarMode, shell.isMenuOpen)) {
    return null;
  }

  // The sidebar is the left edge of the screen, so it keeps the menu clear of a landscape phone's cutout (the shell's
  // content pads that inset only when no inline sidebar is showing).
  const width = isPermanent ? permanentSidebarWidth(shell.formFactor.width, insets.left) : PANEL_SIDEBAR_WIDTH + insets.left;
  const paddingLeft = insets.left;

  return (
    <View style={StyleSheet.flatten([styles.inline, { width, paddingLeft, backgroundColor: colors.canvas, borderRightColor: colors.border }])} testID={isPermanent ? 'shell-sidebar-permanent' : 'shell-sidebar-panel'}>
      <SidebarContent nav={nav} onNavigate={noop} />
    </View>
  );
}

/** The modal drawer (drawer mode). */
export function DrawerSidebar({ nav }: { nav: NavRegistry }) {
  const shell = useShell();

  if (shell.sidebarMode !== 'drawer') {
    return null;
  }

  // SideDrawer pads the panel for the safe area; padding again here left an empty band above the menu.
  return (
    <SideDrawer isOpen={shell.isMenuOpen} onClose={shell.closeMenu} testID="shell-sidebar-drawer">
      <View style={styles.drawerBody}>
        <SidebarContent nav={nav} onNavigate={shell.closeMenu} />
      </View>
    </SideDrawer>
  );
}

const styles = StyleSheet.create({
  menu: { paddingVertical: 8 },
  profile: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16, marginBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  profileText: { flex: 1, marginLeft: 12 },
  profileName: { fontSize: 17, fontWeight: '600' },
  profileDepartment: { fontSize: 14, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, minHeight: 48 },
  // Under the group's label rather than its icon; `Start` so it follows Arabic's direction.
  rowNested: { paddingStart: 32, minHeight: 44, paddingVertical: 10 },
  rowChevron: { marginStart: 8 },
  rowIcon: { marginRight: 12 },
  rowLabel: { fontSize: 16, fontWeight: '500', flexShrink: 1 },
  // Fills the rest of the row so the count sits at its end; the label still shrinks first.
  rowBadge: { flexGrow: 1, alignItems: 'flex-end' },
  rowLabelActive: { fontWeight: '600' },
  actions: { paddingHorizontal: 16, paddingBottom: 12 },
  inline: { borderRightWidth: StyleSheet.hairlineWidth },
  drawerBody: { flex: 1 },
});
