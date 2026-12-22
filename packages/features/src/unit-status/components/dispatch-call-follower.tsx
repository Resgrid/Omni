import { useCapability } from '@resgrid/config';
import { useAppLifecycle } from '@resgrid/core/lifecycle/app-lifecycle';
import { selectCallById, useCallDetailStore, useCallsStore, useUnitsStore, useUnitStatusStore } from '@resgrid/data';
import { revealedCallText } from '@resgrid/features/calls/lib/call-display';
import { getFollowDispatchPreference, usePreferencesVersion } from '@resgrid/features/settings/lib/preferences';
import { useStatusContext } from '@resgrid/features/status';
import { useTranslation } from '@resgrid/i18n';
import { onPushReceived } from '@resgrid/notifications';
import { createRealtimeRefetch, onRealtimeEvent, type RealtimeEventName } from '@resgrid/realtime';
import { useToast } from '@resgrid/ui';
import type React from 'react';
import { useEffect, useRef } from 'react';

import { followedDispatchCall, isDispatchPush, normalizeServerCallId } from '../lib/dispatch-follow';

/** Call events after which the unit's working call may have moved (a dispatch adds or updates a call; a close ends one). */
const CALL_EVENTS: readonly RealtimeEventName[] = ['callAdded', 'callsUpdated', 'callClosed', 'eventingHubJoined'];

/** A unit status ping for this unit, or one that names no unit. */
const isForUnit = (id: string | null, unitId: string): boolean => !id || id === '0' || id === unitId;

/** The call's name from the calls list or its loaded detail; null while neither has it or the name is withheld (ADP). */
const callName = (callId: string): string | null => {
  const call = selectCallById(useCallsStore.getState(), callId) ?? useCallDetailStore.getState().details[callId]?.call;
  const name = call ? (revealedCallText(call, 'Name')?.trim() ?? '') : '';

  return name ? name : null;
};

/**
 * Unit: keeps the unit's status and working call current while the app is open, and makes the call the unit is dispatched
 * to its active call (Settings → Unit, on by default), mounted once as a shell overlay. The server's answer for the unit
 * (`UnitInfo.ActiveCallId`) is re-read, bypassing caches, when the unit's status changes, a call is added, updated or
 * closed, the hub rejoins, a dispatch push arrives in the foreground and the app returns to the foreground — the moments
 * the crew otherwise had to pull to refresh. The current status is re-read with it, so the console shows a status the
 * server set on dispatch at once.
 *
 * The active call moves only when the server's answer changes (`followedDispatchCall`), so a call the crew picked stays
 * until the next dispatch (the console still refreshes while following is off). It is set as the crew's own pick is
 * (`onActiveCallChange`, announced), so a call with a pre-defined route starts the unit's run and opens navigation through
 * its stops (`CallRouteLauncher`; a run of another route asks first). A toast says which call it is.
 *
 * Inert where the device does not report status for a unit or no unit is chosen.
 */
export const DispatchCallFollower: React.FC = () => {
  const { t } = useTranslation();
  const toast = useToast();
  const { subject } = useCapability('status');
  const { activeUnitId, activeCallId, onActiveCallChange } = useStatusContext();
  usePreferencesVersion();
  const followEnabled = getFollowDispatchPreference();
  const { isActive } = useAppLifecycle();
  const enabled = subject === 'unit' && !!activeUnitId && !!onActiveCallChange;

  // What the refresh reads when it lands: the newest values, not the ones its subscription started with.
  const latest = useRef({ activeCallId, onActiveCallChange, t, toast });
  const refreshRef = useRef<(() => Promise<void>) | null>(null);
  const wasActive = useRef(isActive);
  const wasFollowing = useRef(followEnabled);

  useEffect(() => {
    latest.current = { activeCallId, onActiveCallChange, t, toast };
  }, [activeCallId, onActiveCallChange, t, toast]);

  useEffect(() => {
    if (!enabled || !activeUnitId) return undefined;

    const unitId = activeUnitId;
    // The server's answer last read for this unit this session; undefined until the first fresh read.
    let previous: string | null | undefined;
    let disposed = false;

    const refresh = createRealtimeRefetch(async () => {
      const before = useUnitsStore.getState().fetchedAt.unitInfos;

      await Promise.all([useUnitsStore.getState().fetchUnitInfos({ bypassCache: true }), useUnitStatusStore.getState().fetchCurrentStatus(unitId, { bypassCache: true })]);

      // A failed read leaves the list it had (possibly from the last session): never act on that.
      const units = useUnitsStore.getState();
      const after = units.fetchedAt.unitInfos;

      if (disposed || units.errors.unitInfos || after === undefined || after === before) return;

      const info = units.unitInfos.find((candidate) => candidate.UnitId === unitId);

      if (!info) return;

      // Turned off: nothing is followed, and turning it on again starts over (an empty active call is filled).
      if (!getFollowDispatchPreference()) {
        previous = undefined;

        return;
      }

      const next = normalizeServerCallId(info.ActiveCallId);
      const current = latest.current;
      const target = followedDispatchCall({ previous, next, activeCallId: current.activeCallId });

      previous = next;

      if (!target || !current.onActiveCallChange) return;

      // Announced: the route launcher starts a call's route (and opens navigation) as it does for the crew's own pick.
      current.onActiveCallChange(target);

      // The console's call card reads the calls list: the new call joins it (a list read fails quietly, the card retries).
      await useCallsStore
        .getState()
        .fetchCalls({ bypassCache: true })
        .catch(() => undefined);

      // Signed out or on another unit by now: the message would be about the earlier unit's call.
      if (disposed) return;

      const name = callName(target);

      current.toast.info(name ? current.t('unit_status.dispatch_active_call_set', { name }) : current.t('unit_status.dispatch_active_call_set_unnamed'));
    }, 'unit dispatch follow');

    refreshRef.current = refresh;

    const unsubscribes = [
      onRealtimeEvent('unitStatusUpdated', (id) => (isForUnit(id, unitId) ? void refresh() : undefined)),
      ...CALL_EVENTS.map((event) => onRealtimeEvent(event, () => void refresh())),
      onPushReceived((notification) => (isDispatchPush(notification.eventCode) ? void refresh() : undefined)),
    ];

    void refresh();

    return () => {
      disposed = true;
      refreshRef.current = null;
      unsubscribes.forEach((unsubscribe) => unsubscribe());
    };
  }, [activeUnitId, enabled]);

  // Back in the foreground: the hub may have missed the dispatch while the phone slept.
  useEffect(() => {
    if (isActive && !wasActive.current) void refreshRef.current?.();

    wasActive.current = isActive;
  }, [isActive]);

  // Turned back on in Settings: catch up with the server's answer now rather than at the next event.
  useEffect(() => {
    if (followEnabled && !wasFollowing.current) void refreshRef.current?.();

    wasFollowing.current = followEnabled;
  }, [followEnabled]);

  return null;
};
