import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { selectCallById, selectUnitById, useCallDetailStore, useCallsStore, useUnitsStore } from '@resgrid/data';
import { CallCard, callRoutes, CallSummaryModal, isUnitDispatchedToCall, newerDispatches, resolvePriority, useReleaseFromCall } from '@resgrid/features/calls';
import { useNavigationHandoff } from '@resgrid/features/contacts';
import { useTranslation } from '@resgrid/i18n';
import type { DispatchedEventResultData } from '@resgrid/models';
import { HStack, Pressable, Text, useThemeColors, useToast, View, VStack } from '@resgrid/ui';
import { router } from 'expo-router';
import { ArrowLeftRight, CircleMinus, CircleX, Eye, type LucideIcon, MapPin, Navigation, Route } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';

import { useCallRoute } from '../hooks/use-call-route';
import { callDestinationTarget, callLocationTarget } from '../lib/call-location';
import { requestCallRouteLaunch } from '../lib/call-route-launch';
import { ActiveCallSheet } from './active-call-sheet';
import { callRouteActionKey, CallRouteStrip } from './call-route-actions';
import { ConfirmDialog } from './confirm-dialog';

export interface ActiveCallCardProps {
  activeCallId: string | null;
  /** Makes a call the crew's active call (StatusProvider `onActiveCallChange`); without it the card cannot change calls. */
  onSelectCall?: (callId: string) => void;
  /** Clears the active call; the deselect action is hidden when the shell offers no way to clear it. */
  onClearCall?: () => void;
  /** Called after navigating away (closes the drawer). */
  onNavigate?: () => void;
  buttonMinHeight?: number;
  iconSize?: number;
  testID?: string;
}

interface CallAction {
  id: string;
  labelKey: string;
  icon: LucideIcon;
  onPress: () => void;
}

const NO_DISPATCHES: readonly DispatchedEventResultData[] = [];

/**
 * The crew's active call on the console (Unit `call-sidebar`): the call card, or "No active call". Tapping the card opens
 * the call summary (nature, notes, images, files, video, protocols, site info, history and audio, with a way on to the
 * full detail); tapping "No active call" opens the call picker. Actions: call details, directions to the call,
 * directions to its destination (a POI or, Core M0322, a free location), the call's pre-defined route (start or continue
 * the unit's run of it — in-app navigation through its stops — with its progress and preview under the card), change the
 * active call, release the unit from the call ("we were stood down":
 * where the app releases its own unit, while the unit is dispatched to the call; confirmed, and the active call clears)
 * and deselect (confirmed). Directions hand off to the crew's navigation app — the app never calls a routing provider.
 */
export const ActiveCallCard: React.FC<ActiveCallCardProps> = ({ activeCallId, onSelectCall, onClearCall, onNavigate, buttonMinHeight = 44, iconSize = 18, testID = 'unit-active-call' }) => {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const toast = useToast();
  const handoff = useNavigationHandoff();
  const call = useCallsStore((state) => (activeCallId ? selectCallById(state, activeCallId) : undefined));
  const priorities = useCallsStore((state) => state.callPriorities);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);

  // The release reports back once its reads settle; the crew may have picked another call by then, which stays active.
  const activeCallRef = useRef(activeCallId);

  useEffect(() => {
    activeCallRef.current = activeCallId;
  }, [activeCallId]);

  // Releasing the crew's own unit from this call (calls.releaseOwnUnit): offered while the unit is on the call's dispatches.
  const release = useReleaseFromCall({
    call,
    onReleased: (released) => {
      if (activeCallRef.current === released.callId) onClearCall?.();
    },
    testID: `${testID}-release-dialog`,
  });

  const ownUnitId = release.permissions.ownUnitId;
  const ownUnitName = useUnitsStore((state) => (ownUnitId ? (selectUnitById(state, ownUnitId)?.Name ?? state.unitInfos.find((info) => info.UnitId === ownUnitId)?.Name) : undefined)) || ownUnitId || '';
  // The call list's copy is re-read when the call or unit changes and after every release; the detail's copy when the
  // summary opened. The newer read wins, empty or not: an old empty list never hides Release, an old dispatch never brings it back.
  const listDispatches = useCallsStore((state) => (activeCallId ? state.callDispatches[activeCallId] : undefined));
  const listFetchedAt = useCallsStore((state) => (activeCallId ? state.callDispatchesFetchedAt[activeCallId] : undefined));
  const detailDispatches = useCallDetailStore((state) => (activeCallId ? state.details[activeCallId]?.extraData?.Dispatches : undefined));
  const detailFetchedAt = useCallDetailStore((state) => (activeCallId ? state.details[activeCallId]?.fetchedAt : undefined));
  const dispatches = newerDispatches({ dispatches: listDispatches, fetchedAt: listFetchedAt }, { dispatches: detailDispatches, fetchedAt: detailFetchedAt }) ?? NO_DISPATCHES;
  const canReleaseOwnUnit = !!ownUnitId && isUnitDispatchedToCall({ UnitId: ownUnitId, Name: ownUnitName }, dispatches);
  const requestRelease = release.requestRelease;

  useEffect(() => {
    // The call's dispatches decide whether the unit is still on it: read them now, not from a copy cached before the
    // unit was dispatched (a release re-reads them too).
    if (activeCallId && ownUnitId) void useCallsStore.getState().fetchCallDispatches([activeCallId], { bypassCache: true });
  }, [activeCallId, ownUnitId]);

  const priority = useMemo(() => (call ? resolvePriority(priorities, call.Priority) : null), [call, priorities]);
  const location = useMemo(() => (call ? callLocationTarget(call) : null), [call]);
  const destination = useMemo(() => (call ? callDestinationTarget(call) : null), [call]);
  const route = useCallRoute(call);

  const navigate = useCallback(
    async (target: typeof location) => {
      if (!target) return;
      const opened = await handoff.navigateTo(target);

      if (!opened) toast.error(t('map.failed_to_open_maps'));
    },
    [handoff, t, toast]
  );

  const openDetails = useCallback(
    (callId: string) => {
      pushRoutePath(router, callRoutes.callDetail(callId));
      onNavigate?.();
    },
    [onNavigate]
  );

  const actions = useMemo<CallAction[]>(() => {
    if (!call) return [];
    const list: CallAction[] = [{ id: 'details', labelKey: 'map.view_call_details', icon: Eye, onPress: () => openDetails(call.CallId) }];

    if (location) list.push({ id: 'directions', labelKey: 'calls.directions', icon: MapPin, onPress: () => void navigate(location) });

    if (destination) list.push({ id: 'destination', labelKey: 'calls.directions_to_destination', icon: Navigation, onPress: () => void navigate(destination) });

    if (route.canRun) list.push({ id: 'route', labelKey: callRouteActionKey(route), icon: Route, onPress: () => requestCallRouteLaunch(call.CallId) });

    // The card itself opens the call summary, so changing the call is a button of its own.
    if (onSelectCall) list.push({ id: 'change', labelKey: 'calls.select_active_call', icon: ArrowLeftRight, onPress: () => setIsPickerOpen(true) });

    if (canReleaseOwnUnit && ownUnitId) list.push({ id: 'release', labelKey: 'calls.release.action', icon: CircleMinus, onPress: () => requestRelease({ kind: 'unit', id: ownUnitId, name: ownUnitName }) });

    if (onClearCall) list.push({ id: 'deselect', labelKey: 'calls.deselect', icon: CircleX, onPress: () => setIsConfirmOpen(true) });

    return list;
  }, [call, canReleaseOwnUnit, destination, location, navigate, onClearCall, onSelectCall, openDetails, ownUnitId, ownUnitName, requestRelease, route]);

  const onCardPress = call ? () => setIsSummaryOpen(true) : onSelectCall ? () => setIsPickerOpen(true) : undefined;

  const handleSelect = useCallback(
    (callId: string) => {
      setIsPickerOpen(false);
      onSelectCall?.(callId);
    },
    [onSelectCall]
  );

  return (
    <VStack space="xs" testID={testID}>
      <Pressable onPress={onCardPress} disabled={!onCardPress} accessibilityRole="button" accessibilityHint={call ? t('calls.call_summary_hint') : t('calls.select_active_call')} testID={`${testID}-trigger`}>
        {call ? (
          <CallCard
            call={call}
            priorityColor={priority?.color ?? null}
            priorityLabel={priority ? (priority.isLabelKey ? t(priority.label) : priority.label) : null}
            density="compact"
            showDispatchTicker={false}
            testID={`${testID}-card`}
          />
        ) : (
          <VStack className="rounded-xl border border-outline-100 bg-background-50 p-3" testID={`${testID}-none`}>
            <Text className="font-semibold text-typography-900">{t('calls.no_call_selected')}</Text>
            <Text className="text-sm text-typography-500">{t('calls.no_call_selected_info')}</Text>
          </VStack>
        )}
      </Pressable>
      {call ? <CallRouteStrip call={call} testID={`${testID}-route-strip`} /> : null}
      {actions.length > 0 ? (
        <HStack className="w-full">
          {actions.map((action) => {
            const Icon = action.icon;

            return (
              <Pressable
                key={action.id}
                onPress={action.onPress}
                accessibilityRole="button"
                accessibilityLabel={t(action.labelKey)}
                testID={`${testID}-${action.id}`}
                className="flex-1 items-center justify-center rounded-lg border border-outline-200 bg-background-0"
                style={StyleSheet.flatten([styles.action, { minHeight: buttonMinHeight }])}
              >
                <View>
                  <Icon size={iconSize} color={colors.primaryStrong} />
                </View>
              </Pressable>
            );
          })}
        </HStack>
      ) : null}
      {call ? <CallSummaryModal isOpen={isSummaryOpen} onClose={() => setIsSummaryOpen(false)} callId={call.CallId} onOpenDetails={openDetails} testID={`${testID}-summary`} /> : null}
      {onSelectCall ? <ActiveCallSheet isOpen={isPickerOpen} onClose={() => setIsPickerOpen(false)} activeCallId={activeCallId} onSelect={handleSelect} rowMinHeight={buttonMinHeight + 8} /> : null}
      {release.dialog}
      <ConfirmDialog
        isOpen={isConfirmOpen}
        title={t('calls.confirm_deselect_title')}
        message={t('calls.confirm_deselect_message')}
        confirmLabel={t('calls.deselect')}
        cancelLabel={t('common.cancel')}
        destructive
        onCancel={() => setIsConfirmOpen(false)}
        onConfirm={() => {
          setIsConfirmOpen(false);
          onClearCall?.();
        }}
        testID={`${testID}-deselect-dialog`}
      />
    </VStack>
  );
};

const styles = StyleSheet.create({
  action: { marginHorizontal: 2 },
});
