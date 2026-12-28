import { badgeKeysOf, type NavBadgeKey } from '@resgrid/data';

import { type NavGroup, normalizeHref } from './define-nav';
import type { NavItem } from './use-nav-items';

/** A menu row: an entry, or a group with the entries it opens to. */
export type NavMenuNode = { kind: 'item'; item: NavItem } | { kind: 'group'; group: NavGroup; items: NavItem[] };

/**
 * The menu's rows from the available entries (in registry order). A group takes the place of its first entry; one with a
 * single available entry gives way to that entry, so a department without the rest gets a plain link.
 */
export function buildNavMenu(items: readonly NavItem[], groups: readonly NavGroup[]): NavMenuNode[] {
  const placed = new Set<string>();

  return items.flatMap((item): NavMenuNode[] => {
    const group = groups.find((candidate) => candidate.id === item.entry.group);

    if (!group) return [{ kind: 'item', item }];

    if (placed.has(group.id)) return [];
    placed.add(group.id);
    const members = items.filter((candidate) => candidate.entry.group === group.id);

    return members.length === 1 ? [{ kind: 'item', item }] : [{ kind: 'group', group, items: members }];
  });
}

/** Whether the path is one of the entries' screens or a screen below it (`/shifts`, `/shifts/12`). */
export const isPathInItems = (pathname: string, items: readonly NavItem[]): boolean =>
  items.some((item) => {
    const href = normalizeHref(item.href);

    return pathname === href || pathname.startsWith(`${href}/`);
  });

/** Every count of the entries, each once: a closed group shows their sum. */
export const groupBadgeKeys = (items: readonly NavItem[]): NavBadgeKey[] => [...new Set(items.flatMap((item) => badgeKeysOf(item.entry.badge)))];
