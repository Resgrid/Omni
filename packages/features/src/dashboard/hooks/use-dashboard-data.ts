import { useCallsStore, useNotesStore, usePersonnelStore, useUnitsStore, useWeatherAlertsStore } from '@resgrid/data';
import { useDepartmentConfigStore } from '@resgrid/features/department-config';
import { useNavigationEtaFlag, useNavigationEtaSync } from '@resgrid/features/navigation-eta';
import { useShiftsWorkspaceEnabled } from '@resgrid/features/shift-roster';
import { useUnitAlertsSync } from '@resgrid/features/unit-status-alerts';
import { useWeatherAlertsRealtime } from '@resgrid/features/weather-alerts';
import { type RealtimeEventName, useRealtimeEvent, useRealtimeRefetch } from '@resgrid/realtime';
import { useCallback, useEffect, useMemo, useRef } from 'react';

import { type DashboardDataSource, dataSourcesFor, type WidgetType } from '../lib/widget-types';
import { useShiftRosterPanelSync } from './use-shift-roster-panel';

const CALL_EVENTS: readonly RealtimeEventName[] = ['callsUpdated', 'callAdded', 'callClosed', 'eventingHubJoined'];
const UNIT_EVENTS: readonly RealtimeEventName[] = ['unitStatusUpdated', 'eventingHubJoined'];
const PERSONNEL_EVENTS: readonly RealtimeEventName[] = ['personnelStatusUpdated', 'personnelStaffingUpdated', 'eventingHubJoined'];
/** Department settings changed (status timers, map centre, weather key). */
const CONFIG_EVENTS: readonly RealtimeEventName[] = ['departmentUpdated'];
/** Notes have no push; a wall board re-reads them now and then. */
export const NOTES_REFRESH_MS = 15 * 60 * 1000;

/** What call pings asked to read again: the calls they name, or every open call (a ping without an id, a hub join). */
interface PingedCalls {
  all: boolean;
  ids: Set<string>;
}

const noPingedCalls = (): PingedCalls => ({ all: false, ids: new Set() });

/**
 * Loads the dispatch badges of the open calls (the call rows' ticker). Each call is its own request, so only the calls a
 * ping is about are read past the store's per-call cache; the others are read again once theirs has aged out.
 */
const loadCallDispatches = async (pinged: PingedCalls): Promise<void> => {
  const store = useCallsStore.getState();
  const open = store.calls.map((call) => call.CallId);
  const changed = pinged.all ? open : open.filter((id) => pinged.ids.has(id));
  const rest = open.filter((id) => !changed.includes(id));

  await Promise.all([changed.length > 0 ? store.fetchCallDispatches(changed, { bypassCache: true }) : Promise.resolve(), rest.length > 0 ? store.fetchCallDispatches(rest, { bypassCache: false }) : Promise.resolve()]);
};

/**
 * Loads — and keeps live — only the data the widgets on the board read (BigBoard had every widget subscribe and fetch on
 * its own, so two widgets doubled every request). Reads come from the persisted @resgrid/data stores, so a board that
 * starts offline shows its last data; id-only realtime pings refetch bypassing caches (resgrid-realtime-push).
 */
export function useDashboardData(widgetTypes: readonly WidgetType[], enabled: boolean = true): Set<DashboardDataSource> {
  // Keyed on the sorted type list, not the array identity (a new array every render must not refetch).
  const key = [...widgetTypes].sort().join('|');
  const sources = useMemo(() => dataSourcesFor(key ? (key.split('|') as WidgetType[]) : []), [key]);
  const has = (source: DashboardDataSource): boolean => enabled && sources.has(source);
  const wantsCalls = has('calls');
  const wantsPriorities = has('callPriorities');
  const wantsScheduled = has('scheduledCalls');
  const wantsUnits = has('units');
  const wantsPersonnel = has('personnel');
  const wantsPersonnelOptions = has('personnelOptions');
  const wantsNotes = has('notes');
  const wantsWeatherAlerts = has('weatherAlerts');
  const wantsUnitAlerts = has('unitAlerts');
  const wantsConfig = has('config');
  // The dashboard is an ETA module (MapLibre plan §9.4): only the department flag decides.
  const navigationEtaFlag = useNavigationEtaFlag();
  const wantsNavigations = has('navigations') && navigationEtaFlag;
  // The shift roster panel (Shifts SM2) reads only while Shifts.Workspace is on.
  const shiftsWorkspace = useShiftsWorkspaceEnabled();
  const wantsShiftRoster = has('shiftRoster') && shiftsWorkspace;

  const pingedCallsRef = useRef(noPingedCalls());

  const notePingedCall = (id: string | null): void => {
    if (id) pingedCallsRef.current.ids.add(id);
    else pingedCallsRef.current.all = true;
  };

  useRealtimeEvent('callsUpdated', notePingedCall, wantsCalls);
  useRealtimeEvent('callAdded', notePingedCall, wantsCalls);
  useRealtimeEvent('eventingHubJoined', () => notePingedCall(null), wantsCalls);

  const refreshCalls = useCallback(async () => {
    const tasks: Promise<void>[] = [];
    if (wantsCalls)
      tasks.push(
        useCallsStore
          .getState()
          .fetchCalls({ bypassCache: true })
          .then(() => {
            // Taken once the calls are in: a new call's own ping is then among the open calls.
            const pinged = pingedCallsRef.current;

            pingedCallsRef.current = noPingedCalls();

            return loadCallDispatches(pinged);
          })
      );
    if (wantsScheduled) tasks.push(useCallsStore.getState().fetchScheduledCalls({ bypassCache: true }));
    await Promise.all(tasks);
  }, [wantsCalls, wantsScheduled]);
  const refreshUnits = useCallback(() => useUnitsStore.getState().fetchUnitInfos({ bypassCache: true }), []);
  const refreshPersonnel = useCallback(() => usePersonnelStore.getState().fetchPersonnel({ bypassCache: true }), []);
  const refreshConfig = useCallback(() => useDepartmentConfigStore.getState().load({ bypassCache: true }), []);

  useEffect(() => {
    if (wantsCalls)
      void useCallsStore
        .getState()
        .fetchCalls()
        .then(() => loadCallDispatches(noPingedCalls()));
  }, [wantsCalls]);
  useEffect(() => {
    if (wantsPriorities) void useCallsStore.getState().fetchCallPriorities();
  }, [wantsPriorities]);
  useEffect(() => {
    if (wantsScheduled) void useCallsStore.getState().fetchScheduledCalls();
  }, [wantsScheduled]);
  useEffect(() => {
    if (wantsUnits) void useUnitsStore.getState().fetchUnitInfos();
  }, [wantsUnits]);
  useEffect(() => {
    if (wantsPersonnel) void usePersonnelStore.getState().fetchPersonnel();
  }, [wantsPersonnel]);
  useEffect(() => {
    if (wantsPersonnelOptions) void usePersonnelStore.getState().fetchStatusOptions();
  }, [wantsPersonnelOptions]);
  useEffect(() => {
    if (wantsWeatherAlerts) void useWeatherAlertsStore.getState().fetchActiveAlerts();
  }, [wantsWeatherAlerts]);
  useEffect(() => {
    if (wantsConfig && !useDepartmentConfigStore.getState().config) void useDepartmentConfigStore.getState().load();
  }, [wantsConfig]);
  useEffect(() => {
    if (!wantsNotes) return undefined;
    void useNotesStore.getState().fetchNotes();
    const timer = setInterval(() => void useNotesStore.getState().fetchNotes({ bypassCache: true }), NOTES_REFRESH_MS);
    return () => clearInterval(timer);
  }, [wantsNotes]);

  useRealtimeRefetch(CALL_EVENTS, refreshCalls, wantsCalls || wantsScheduled);
  useRealtimeRefetch(UNIT_EVENTS, refreshUnits, wantsUnits);
  useRealtimeRefetch(PERSONNEL_EVENTS, refreshPersonnel, wantsPersonnel);
  // Acknowledgements (and the department's timers) stay live through the shared unit status timer sync.
  useUnitAlertsSync(wantsUnitAlerts);
  useRealtimeRefetch(CONFIG_EVENTS, refreshConfig, wantsConfig);
  useWeatherAlertsRealtime(wantsWeatherAlerts);
  // Loads the navigating units' ETAs and keeps them live (`unitNavigationUpdated`, hub rejoins).
  useNavigationEtaSync(wantsNavigations);
  // The shift days from yesterday to tomorrow, live on `shiftRosterUpdated` and hub rejoins.
  useShiftRosterPanelSync(wantsShiftRoster);

  return sources;
}
