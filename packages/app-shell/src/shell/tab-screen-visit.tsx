import { useNavigationState } from 'expo-router/react-navigation';
import React, { Fragment, type ReactElement, useState } from 'react';

/** The parts of a tab navigator's route and state this reads (expo-router's tab router keeps `history` as visited route keys). */
interface TabRoute {
  key: string;
  name: string;
  params?: object;
}

export interface TabHistory {
  history?: readonly { key: string }[];
}

interface TabState extends TabHistory {
  index: number;
  routes: readonly { key: string }[];
}

const PATH_PARAM = /\[(?:\.\.\.)?([^\]]+)\]/g;

/** What the route's path names (`call/[id]/edit` with id 7 → `7`); query parameters (a call's open tab) are not part of it. */
export const pathParamsKey = (route: Pick<TabRoute, 'name' | 'params'>): string => {
  // expo-router hands a path parameter over as text, or as the segments of a catch-all.
  const params = new Map<string, string | readonly string[]>(Object.entries(route.params ?? {}));

  return [...route.name.matchAll(PATH_PARAM)].map((match) => [params.get(match[1]) ?? ''].flat().join('/')).join('|');
};

/** Whether Back can still reach the route: going back from a tab takes it out of the history, opening another over it does not. */
export const isInTabHistory = (state: TabHistory, routeKey: string): boolean => (state.history ?? []).some((entry) => entry.key === routeKey);

export interface TabScreenVisitProps {
  route: TabRoute;
  children: ReactElement;
}

/**
 * Gives a detail or form route in a tabs shell (Unit, IC) the lifetime it has on the drawer shells' stack. A tab navigator
 * keeps every screen mounted for good and only swaps its params, so a form left with Back came back filled in, and state of
 * one call (its values, an open sheet, a chat draft) was applied to the next one opened. Here the screen unmounts once it
 * was left with Back, and opening it again, or for another id, mounts a new one. Going Back to a screen another one was
 * opened over finds it as it was.
 */
export function TabScreenVisit({ route, children }: TabScreenVisitProps): ReactElement | null {
  // SAFETY: only create-app-shell's tab navigator renders this, and the tab router's history entries are `{ type: 'route', key }`.
  const tabs = useNavigationState((state) => state) as TabState;
  const historyLength = tabs.history?.length ?? 0;
  // The tab navigator's own focus: a screen the root stack puts over the whole shell is not a visit elsewhere.
  const isShown = tabs.routes[tabs.index]?.key === route.key;
  const [visit, setVisit] = useState(0);
  /** The history's length while another screen shows (null while this one does). */
  const [awayLength, setAwayLength] = useState<number | null>(null);

  // Adjusted while rendering, so nothing of the last visit is drawn. Back shortens the history; opening a screen never does.
  if (!isShown && awayLength !== historyLength) setAwayLength(historyLength);

  if (isShown && awayLength !== null) {
    setAwayLength(null);

    if (historyLength >= awayLength) setVisit(visit + 1);
  }

  return isShown || isInTabHistory(tabs, route.key) ? <Fragment key={`${visit}:${pathParamsKey(route)}`}>{children}</Fragment> : null;
}
