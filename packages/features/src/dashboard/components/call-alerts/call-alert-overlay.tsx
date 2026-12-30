import { ProtectedFieldIds, revealedValue } from '@resgrid/auth';
import { selectCallById, useCallsStore, usePersonnelStore } from '@resgrid/data';
import { readableColors } from '@resgrid/features/calls/lib/call-colors';
import { getDispatchTypeStyle, getUniqueDispatches } from '@resgrid/features/calls/lib/call-dispatch';
import { callDisplayName, callDisplayText } from '@resgrid/features/calls/lib/call-display';
import { isCallLocationWithheld } from '@resgrid/features/calls/lib/call-location';
import { elapsedSince, TIME_AGO_KEYS } from '@resgrid/features/calls/lib/call-time';
import { useTranslation } from '@resgrid/i18n';
import { useMapRouting } from '@resgrid/maps';
import type { CallResultData, DispatchedEventResultData, GroupResultData } from '@resgrid/models';
import { type DistanceUnits, unitsForLocale } from '@resgrid/navigation/engine/format';
import { NativeModal, NativeModalScreen, Pressable, richTextToPlain, Text, TypeIcon, useFormFactor } from '@resgrid/ui';
import { BookOpen, ChevronLeft, ChevronRight, MapPin, Pause, Play, TriangleAlert, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useCallAlertsQueueStore } from '../../hooks/use-call-alerts-queue-store';
import { usePriorityLookup } from '../../hooks/use-priority-lookup';
import { useStationCallRoute } from '../../hooks/use-station-call-route';
import { type CallAlertSettings, callDispatchedAt, callPoint, displayMs, rotationMs, splitStationDispatches, stationGroupIds, stationPoint } from '../../lib/call-alerts';
import { DashboardMapProvider } from '../dashboard-map-provider';
import { type AutoScrollOptions, AutoScrollView } from './auto-scroll-view';
import { CallAlertDirections } from './call-alert-directions';
import { CallAlertRotationBar } from './call-alert-rotation-bar';
import { CallAlertRouteMap } from './call-alert-route-map';

export interface CallAlertOverlayProps {
  settings: CallAlertSettings;
}

const NO_DISPATCHES: readonly DispatchedEventResultData[] = [];

/** The "x min ago" line moves on this often. */
const ELAPSED_TICK_MS = 30 * 1000;

const deviceUnits = (): DistanceUnits => {
  try {
    return unitsForLocale(Intl.NumberFormat().resolvedOptions().locale);
  } catch {
    return 'metric';
  }
};

const useElapsedNow = (): number => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ELAPSED_TICK_MS);

    return () => clearInterval(timer);
  }, []);

  return now;
};

// ---- Pieces ------------------------------------------------------------------------------------------------------

interface HeaderButtonProps {
  label: string;
  onPress: () => void;
  color: string;
  testID: string;
  children: React.ReactNode;
}

const HeaderButton: React.FC<HeaderButtonProps> = ({ label, onPress, color, testID, children }) => (
  <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8} style={StyleSheet.flatten([styles.headerButton, { borderColor: color }])} testID={testID}>
    {children}
  </Pressable>
);

const DispatchChips: React.FC<{ dispatches: readonly DispatchedEventResultData[]; large: boolean; muted?: boolean; testID: string }> = ({ dispatches, large, muted = false, testID }) => (
  <View style={styles.chips} testID={testID}>
    {dispatches.map((dispatch, index) => {
      const style = getDispatchTypeStyle(dispatch.Type);

      return (
        <View key={`${dispatch.Type}-${dispatch.Id || dispatch.Name}-${index}`} style={StyleSheet.flatten([styles.chip, muted ? styles.chipMuted : null])} className="border-outline-200 bg-background-50">
          <View style={StyleSheet.flatten([styles.chipBadge, { backgroundColor: style.backgroundColor }])}>
            <Text style={StyleSheet.flatten([styles.chipBadgeText, { color: style.textColor }])}>{style.label}</Text>
          </View>
          {style.kind === 'unit' ? (
            <View style={styles.chipIcon}>
              <TypeIcon iconUrl={dispatch.TypeIconUrl} mapIcon={dispatch.TypeMapIcon} size={large ? 24 : 18} />
            </View>
          ) : null}
          <Text className={large ? (muted ? 'text-lg text-typography-700' : 'text-2xl font-semibold text-typography-900') : muted ? 'text-sm text-typography-700' : 'text-base font-semibold text-typography-900'}>
            {dispatch.Name}
          </Text>
          {dispatch.ResponseCode ? (
            <View style={StyleSheet.flatten([styles.code, { backgroundColor: dispatch.ResponseCodeColor || '#374151' }])} accessible accessibilityLabel={dispatch.ResponseCodeName || dispatch.ResponseCode}>
              <Text style={styles.codeText}>{dispatch.ResponseCode}</Text>
            </View>
          ) : null}
        </View>
      );
    })}
  </View>
);

const InfoLine: React.FC<{ icon: React.ReactNode; text: string; large: boolean; testID: string }> = ({ icon, text, large, testID }) => (
  <View style={styles.infoLine} testID={testID}>
    <View style={styles.infoIcon}>{icon}</View>
    <Text className={large ? 'flex-1 text-2xl text-typography-900' : 'flex-1 text-base text-typography-900'}>{text}</Text>
  </View>
);

interface CallDetailsProps {
  call: CallResultData;
  dispatches: readonly DispatchedEventResultData[];
  station: GroupResultData | null;
  stationIds: ReadonlySet<string>;
  large: boolean;
  /** The whole nature and note (they scroll by themselves); otherwise a wall screen shows their first lines. */
  fullText: boolean;
}

/** What the crew reads first: the call, its nature and where, then who is going from this station and who else is on it. */
const CallDetails: React.FC<CallDetailsProps> = ({ call, dispatches, station, stationIds, large, fullText }) => {
  const { t } = useTranslation();
  const protectedLabel = t('data_protection.protected_value');
  const name = callDisplayName(call, protectedLabel);
  const nature = callDisplayText(call, 'Nature', protectedLabel).trim();
  const address = callDisplayText(call, 'Address', protectedLabel).trim();
  const noteValue = revealedValue(call.RedactedFields, ProtectedFieldIds.callNotes, call.Note);
  const note = noteValue === null ? protectedLabel : richTextToPlain(noteValue).trim();
  const split = useMemo(() => splitStationDispatches(getUniqueDispatches(dispatches), stationIds), [dispatches, stationIds]);
  const fromStation = [...split.units, ...split.groups, ...split.personnel];
  const iconSize = large ? 26 : 18;
  const iconColor = '#6b7280';
  const type = call.Type && call.Type !== 'No Type' ? call.Type : '';

  return (
    <View testID="call-alert-details">
      <Text className={large ? 'text-5xl font-bold text-typography-900' : 'text-2xl font-bold text-typography-900'} testID="call-alert-name">
        {name}
      </Text>
      {type ? (
        <Text className={large ? 'mt-1 text-2xl font-semibold text-typography-600' : 'mt-1 text-base font-semibold text-typography-600'} testID="call-alert-type">
          {type}
        </Text>
      ) : null}
      {nature ? (
        <Text className={large ? 'mt-3 text-3xl text-typography-900' : 'mt-2 text-lg text-typography-900'} numberOfLines={large && !fullText ? 6 : undefined} testID="call-alert-nature">
          {nature}
        </Text>
      ) : null}
      <View style={styles.section}>
        {address ? <InfoLine icon={<MapPin size={iconSize} color={iconColor} />} text={address} large={large} testID="call-alert-address" /> : null}
        {call.LocationPoiName ? <InfoLine icon={<MapPin size={iconSize} color={iconColor} />} text={call.LocationPoiName} large={large} testID="call-alert-poi" /> : null}
        {call.MapPage ? <InfoLine icon={<BookOpen size={iconSize} color={iconColor} />} text={`${t('calls.map_page')}: ${call.MapPage}`} large={large} testID="call-alert-map-page" /> : null}
        {note ? (
          <Text className={large ? 'mt-2 text-xl text-typography-700' : 'mt-2 text-sm text-typography-700'} numberOfLines={large && !fullText ? 4 : undefined} testID="call-alert-note">
            {note}
          </Text>
        ) : null}
      </View>

      <View style={styles.section} testID="call-alert-station-dispatches">
        <Text className={large ? 'text-xl font-bold uppercase text-typography-600' : 'text-sm font-bold uppercase text-typography-600'}>
          {station ? t('call_alerts.dispatched_from', { station: station.Name }) : t('call_alerts.dispatched')}
        </Text>
        {station ? (
          fromStation.length > 0 ? (
            <DispatchChips dispatches={fromStation} large={large} testID="call-alert-from-station" />
          ) : (
            <Text className={large ? 'mt-1 text-xl text-typography-600' : 'mt-1 text-sm text-typography-600'}>{t('call_alerts.none_from_station')}</Text>
          )
        ) : split.others.length > 0 ? (
          <DispatchChips dispatches={split.others} large={large} testID="call-alert-all-dispatched" />
        ) : (
          <Text className={large ? 'mt-1 text-xl text-typography-600' : 'mt-1 text-sm text-typography-600'}>{t('call_detail.no_dispatched')}</Text>
        )}
      </View>
      {station && split.others.length > 0 ? (
        <View style={styles.section}>
          <Text className={large ? 'text-lg font-bold uppercase text-typography-500' : 'text-xs font-bold uppercase text-typography-500'}>{t('call_alerts.also_dispatched')}</Text>
          <DispatchChips dispatches={split.others} large={large} muted testID="call-alert-also-dispatched" />
        </View>
      ) : null}
    </View>
  );
};

interface RoutePanelProps {
  call: CallResultData;
  station: GroupResultData | null;
  large: boolean;
  /** Phones: the map gets a fixed height and the page scrolls. */
  stacked: boolean;
  autoScroll: AutoScrollOptions;
}

/**
 * The route map and the turn list, or why there are none (the call's location is withheld, no station chosen, the station
 * has no location, no routing). A withheld location is never routed to: the line and its turns would reveal it.
 */
const RoutePanel: React.FC<RoutePanelProps> = ({ call, station, large, stacked, autoScroll }) => {
  const { t, i18n } = useTranslation();
  const routing = useMapRouting();
  const units = useMemo(deviceUnits, []);
  const origin = stationPoint(station);
  const routingAvailable = routing.provider !== null;
  const locationWithheld = isCallLocationWithheld(call);
  const route = useStationCallRoute(call.CallId, origin, i18n.language || 'en', units === 'metric', routingAvailable && !locationWithheld);
  const destination = callPoint(call);
  let notice: string | null = null;

  if (locationWithheld) notice = t('data_protection.protected_value');
  else if (!station) notice = t('call_alerts.no_station');
  else if (!origin) notice = t('call_alerts.station_no_location', { station: station.Name });
  else if (!routingAvailable) notice = t('call_alerts.routing_unavailable');

  return (
    <View style={stacked ? undefined : styles.fill} testID="call-alert-route-panel">
      <View style={stacked ? styles.mapStacked : styles.mapSide} className="border-outline-200 bg-background-100">
        <CallAlertRouteMap line={route.route?.coordinates ?? null} station={origin} call={destination} />
      </View>
      <View style={stacked ? styles.directionsStacked : styles.directionsSide}>
        {notice ? (
          <Text className={large ? 'text-xl text-typography-600' : 'text-sm text-typography-600'} testID="call-alert-route-notice">
            {notice}
          </Text>
        ) : station ? (
          <CallAlertDirections callId={call.CallId} route={route} stationName={station.Name} units={units} large={large} scrollable={!stacked} autoScroll={autoScroll} />
        ) : null}
      </View>
    </View>
  );
};

// ---- The overlay -------------------------------------------------------------------------------------------------

/**
 * The call alert overlay (BigBoard): the call that just came in, full screen over the board, readable across the
 * station — its priority, number, name, nature and address, who is dispatched from this station (and who else), and the
 * route map with driving directions from the station. With several calls up it rotates through them (the bar at the
 * bottom counts down to the next); text too long for the screen scrolls by itself. The crew can step through them, pause the rotation, or close a call or all of them.
 */
export const CallAlertOverlay: React.FC<CallAlertOverlayProps> = ({ settings }) => {
  const { t } = useTranslation();
  const { isPhone } = useFormFactor();
  const large = !isPhone;
  const now = useElapsedNow();
  const currentCallId = useCallAlertsQueueStore((state) => state.currentCallId);
  const count = useCallAlertsQueueStore((state) => state.entries.length);
  const position = useCallAlertsQueueStore((state) => state.entries.findIndex((entry) => entry.callId === state.currentCallId) + 1);
  const paused = useCallAlertsQueueStore((state) => state.pausedRemainingMs !== null);
  const call = useCallsStore((state) => (currentCallId ? (selectCallById(state, currentCallId) ?? null) : null));
  const dispatches = useCallsStore((state) => (currentCallId ? (state.callDispatches[currentCallId] ?? NO_DISPATCHES) : NO_DISPATCHES));
  const priorities = useCallsStore((state) => state.callPriorities);
  const groups = usePersonnelStore((state) => state.groups);
  const priorityOf = usePriorityLookup(priorities);
  const station = useMemo(() => (settings.stationGroupId ? (groups.find((group) => String(group.GroupId) === settings.stationGroupId) ?? null) : null), [groups, settings.stationGroupId]);
  const stationIds = useMemo(() => stationGroupIds(settings.stationGroupId, groups), [groups, settings.stationGroupId]);
  const rotationTimeMs = rotationMs(settings);
  // A call has its turn when several rotate, else its whole display time.
  const autoScroll: AutoScrollOptions = { enabled: settings.autoScroll, speed: settings.autoScrollSpeed, availableMs: count > 1 ? Math.min(rotationTimeMs, displayMs(settings)) : displayMs(settings) };

  // The call on screen shows who is on it even when the station filter did not need its dispatches.
  useEffect(() => {
    if (currentCallId) void useCallsStore.getState().fetchCallDispatches([currentCallId]);
  }, [currentCallId]);

  const dismiss = useCallback(() => {
    const id = useCallAlertsQueueStore.getState().currentCallId;

    if (id) useCallAlertsQueueStore.getState().dismiss(id, Date.now());
  }, []);

  const dismissAll = useCallback(() => useCallAlertsQueueStore.getState().clear(), []);
  const previous = useCallback(() => useCallAlertsQueueStore.getState().step(-1, Date.now(), rotationTimeMs), [rotationTimeMs]);
  const next = useCallback(() => useCallAlertsQueueStore.getState().step(1, Date.now(), rotationTimeMs), [rotationTimeMs]);
  const togglePause = useCallback(() => useCallAlertsQueueStore.getState().togglePause(Date.now(), rotationTimeMs), [rotationTimeMs]);

  if (!currentCallId || !call) return null;
  const priority = priorityOf(call.Priority);
  const band = readableColors(priority.color);
  // Elapsed from when the call went out (as the alert selection reads it), even if the board saw it later.
  const dispatchedAt = callDispatchedAt(call);
  const elapsed = dispatchedAt === null ? null : elapsedSince(dispatchedAt, now);
  const elapsedLabel = elapsed ? t(TIME_AGO_KEYS[elapsed.unit], { count: elapsed.count }) : '';
  const headerText = { color: band.textColor };
  const iconSize = large ? 28 : 20;
  const stacked = isPhone || !settings.showDirections;

  const details = <CallDetails call={call} dispatches={dispatches} station={station} stationIds={stationIds} large={large} fullText={settings.autoScroll} />;
  const routePanel = settings.showDirections ? <RoutePanel call={call} station={station} large={large} stacked={isPhone} autoScroll={autoScroll} /> : null;

  return (
    <NativeModal visible aboveEverything animationType="fade" onRequestClose={dismiss} testID="call-alert-overlay">
      <NativeModalScreen className="bg-background-0">
        <DashboardMapProvider>
          <View style={StyleSheet.flatten([styles.header, { backgroundColor: band.backgroundColor }])} accessibilityRole="alert" accessibilityLiveRegion="assertive" testID="call-alert-header">
            <View style={styles.headerIcon}>
              <TypeIcon iconUrl={call.TypeIconUrl} mapIcon={call.TypeMapIcon} size={large ? 44 : 28} fallback={<TriangleAlert size={large ? 36 : 24} color={band.textColor} />} />
            </View>
            <View style={styles.fill}>
              <Text style={StyleSheet.flatten([large ? styles.headerTitleLarge : styles.headerTitle, headerText])} numberOfLines={1}>
                {[t('call_alerts.title'), call.Number ? `#${call.Number}` : null, priority.label].filter(Boolean).join(' · ')}
              </Text>
              {elapsedLabel ? (
                <Text style={StyleSheet.flatten([large ? styles.headerSubLarge : styles.headerSub, headerText])} numberOfLines={1} testID="call-alert-elapsed">
                  {elapsedLabel}
                </Text>
              ) : null}
            </View>
            {count > 1 ? (
              <Text style={StyleSheet.flatten([large ? styles.headerSubLarge : styles.headerSub, headerText, styles.position])} testID="call-alert-position">
                {t('call_alerts.position', { position, count })}
              </Text>
            ) : null}
            {count > 1 ? (
              <>
                <HeaderButton label={t('common.previous')} onPress={previous} color={band.textColor} testID="call-alert-previous">
                  <ChevronLeft size={iconSize} color={band.textColor} />
                </HeaderButton>
                <HeaderButton label={paused ? t('call_alerts.resume') : t('call_alerts.pause')} onPress={togglePause} color={band.textColor} testID="call-alert-pause">
                  {paused ? <Play size={iconSize} color={band.textColor} /> : <Pause size={iconSize} color={band.textColor} />}
                </HeaderButton>
                <HeaderButton label={t('common.next')} onPress={next} color={band.textColor} testID="call-alert-next">
                  <ChevronRight size={iconSize} color={band.textColor} />
                </HeaderButton>
              </>
            ) : null}
            <HeaderButton label={t('call_alerts.dismiss')} onPress={dismiss} color={band.textColor} testID="call-alert-dismiss">
              <X size={iconSize} color={band.textColor} />
            </HeaderButton>
          </View>

          {stacked ? (
            <AutoScrollView autoScroll={autoScroll} contentKey={currentCallId} style={styles.fill} contentContainerStyle={styles.stackedContent} testID="call-alert-scroll">
              {details}
              {routePanel ? <View style={styles.section}>{routePanel}</View> : null}
            </AutoScrollView>
          ) : (
            <View style={styles.columns}>
              {/* The column's share sits on a View: a ScrollView's own flexGrow of 1 wins over the `flex` it is given. */}
              <View style={styles.detailsColumn} testID="call-alert-details-column">
                <AutoScrollView autoScroll={autoScroll} contentKey={currentCallId} style={styles.fill} contentContainerStyle={styles.columnContent} testID="call-alert-scroll">
                  {details}
                </AutoScrollView>
              </View>
              <View style={styles.routeColumn}>{routePanel}</View>
            </View>
          )}

          <View style={styles.footer} className="border-outline-200 bg-background-50">
            <View style={styles.fill}>
              <CallAlertRotationBar rotationTimeMs={rotationTimeMs} displayTimeMs={displayMs(settings)} large={large} />
            </View>
            {count > 1 ? (
              <Pressable onPress={dismissAll} accessibilityRole="button" hitSlop={8} style={styles.dismissAll} testID="call-alert-dismiss-all">
                <Text className={large ? 'text-lg font-semibold text-primary-600' : 'text-sm font-semibold text-primary-600'}>{t('call_alerts.dismiss_all')}</Text>
              </Pressable>
            ) : null}
          </View>
        </DashboardMapProvider>
      </NativeModalScreen>
    </NativeModal>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  headerIcon: { marginRight: 12 },
  headerTitle: { fontSize: 20, fontWeight: '700' },
  headerTitleLarge: { fontSize: 34, fontWeight: '800' },
  headerSub: { fontSize: 14, fontWeight: '600' },
  headerSubLarge: { fontSize: 22, fontWeight: '600' },
  position: { marginHorizontal: 12 },
  headerButton: { marginLeft: 8, padding: 8, borderRadius: 8, borderWidth: 1 },
  columns: { flex: 1, flexDirection: 'row' },
  detailsColumn: { flex: 5 },
  columnContent: { padding: 24 },
  routeColumn: { flex: 6, padding: 16 },
  stackedContent: { padding: 16 },
  section: { marginTop: 16 },
  infoLine: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  infoIcon: { marginRight: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, marginRight: 8, marginBottom: 8 },
  chipMuted: { opacity: 0.85 },
  chipBadge: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  chipBadgeText: { fontSize: 12, fontWeight: '700' },
  chipIcon: { marginRight: 6 },
  code: { marginLeft: 8, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  codeText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  mapSide: { flex: 3, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  mapStacked: { height: 280, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  directionsSide: { flex: 2, marginTop: 12 },
  directionsStacked: { marginTop: 12 },
  footer: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1 },
  dismissAll: { marginLeft: 16 },
});
