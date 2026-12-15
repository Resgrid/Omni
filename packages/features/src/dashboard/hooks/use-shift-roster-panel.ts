import { addLocalDays } from '@resgrid/core/utils/dates';
import { type ShiftRosterRangeRequest, useShiftRosterStore } from '@resgrid/data';
import { useDepartmentToday } from '@resgrid/features/shift-roster';
import { type RealtimeEventName, useRealtimeRefetch } from '@resgrid/realtime';
import { useCallback, useEffect, useMemo } from 'react';

/** A roster change (assignments, sign-ups, trades) or a hub rejoin (catch up on what was missed) reads the range again. */
export const SHIFT_ROSTER_PANEL_EVENTS: readonly RealtimeEventName[] = ['shiftRosterUpdated', 'eventingHubJoined'];

/**
 * The shift roster panel's range: yesterday to tomorrow in the department's zone (SF-17). Yesterday, because a range lists a shift day on
 * its start date only, so a night shift still running this morning started yesterday; tomorrow, for the next shift after tonight's.
 */
export function useShiftRosterPanelRequest(): ShiftRosterRangeRequest {
  const today = useDepartmentToday();

  return useMemo(() => ({ start: addLocalDays(today, -1), end: addLocalDays(today, 1) }), [today]);
}

/** Loads the panel's range while the board shows it and keeps it live; moves to the new range at the department's midnight. */
export function useShiftRosterPanelSync(enabled: boolean): void {
  const request = useShiftRosterPanelRequest();
  const load = useCallback((bypassCache: boolean) => useShiftRosterStore.getState().fetchRange(request, bypassCache ? { bypassCache: true } : undefined), [request]);

  useEffect(() => {
    if (enabled) void load(false);
  }, [enabled, load]);

  useRealtimeRefetch(SHIFT_ROSTER_PANEL_EVENTS, () => load(true), enabled);
}
