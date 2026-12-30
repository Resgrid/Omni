import { useRoutesStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { planPreviewLine } from '@resgrid/features/route-plans/lib/route-plan-preview';
import { useTranslation } from '@resgrid/i18n';
import type { RouteStopWithDetailsResultData } from '@resgrid/models';
import { HStack, Loading, RefreshControl, ScreenHeader, ScrollView, Text, useReadableColor, View, VStack, ZeroState } from '@resgrid/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { History } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';

import { RouteStats } from '../components/route-stats';
import { RunCallLink } from '../components/run-call-link';
import { StatusLookBadge, StopOrderDot } from '../components/status-look-badge';
import { formatDistance, formatDuration, formatRouteTime } from '../lib/route-format';
import { instanceMapStops, mapBounds, routeColor } from '../lib/route-map';
import { instanceStatusLook, sortStops, stopStatusLook } from '../lib/route-status';
import { type RenderRouteMap, RouteMapSlot } from '../map-slot';
import { readRouteParam, unitRoutesRoutes } from '../routes';

export interface RouteInstanceScreenProps {
  instanceId?: string;
  renderMap?: RenderRouteMap;
  /** Back when there is nothing to go back to (default: the Unit routes list). */
  onBack?: () => void;
}

const dwellText = (seconds: number | null, t: (key: string, options?: Record<string, unknown>) => string): string => (seconds && seconds > 0 ? `${t('routes.dwell_time')}: ${formatDuration(seconds, t)}` : '');

/**
 * A past run of a route (`/routes/history/instance/[id]`): status, start/end, distance, time, and every stop's check-in,
 * check-out, dwell, skip reason and notes, with a map of them and the plan's route line. Read into its own slot so the live route is never replaced
 * (Unit kept this in local screen state for the same reason).
 */
export default function RouteInstanceScreen({ instanceId: instanceIdProp, renderMap, onBack }: RouteInstanceScreenProps) {
  const { t } = useTranslation();
  const readable = useReadableColor();
  const timeZone = useDepartmentTimeZone();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const instanceId = instanceIdProp ?? readRouteParam(params.id);
  const detail = useRoutesStore((state) => (instanceId ? state.instanceDetailsById[instanceId] : undefined)) ?? null;
  const error = useRoutesStore((state) => state.errors.instanceDetail ?? null);
  const plans = useRoutesStore((state) => state.routePlans);
  const planId = detail?.progress?.Instance?.RoutePlanId ?? null;
  const planPreview = useRoutesStore((state) => (planId ? state.planPreviewsById[planId] : undefined)) ?? null;
  const [isLoading, setIsLoading] = useState(!detail && !!instanceId);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    if (!instanceId) return undefined;
    let active = true;
    void useRoutesStore
      .getState()
      .fetchInstanceDetail(instanceId)
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [instanceId]);

  useEffect(() => {
    if (planId) void useRoutesStore.getState().fetchRoutePlanPreview(planId);
  }, [planId]);

  const stops = useMemo(() => sortStops(detail?.stops ?? []), [detail?.stops]);
  const mapStops = useMemo(() => instanceMapStops(stops, null), [stops]);
  // The plan's line, else its stored directions' line (an empty or unreadable plan geometry falls through).
  const line = useMemo(() => (planPreview ? planPreviewLine(planPreview.plan, planPreview.directions) : null), [planPreview]);
  const instance = detail?.progress?.Instance ?? null;
  const back = () => (router.canGoBack() ? router.back() : onBack ? onBack() : router.replace(unitRoutesRoutes.list()));

  const reload = async () => {
    if (instanceId) await useRoutesStore.getState().fetchInstanceDetail(instanceId, { bypassCache: true });
  };

  // Pull to refresh: a run that is still going moves on (the desk watching it).
  const refresh = async () => {
    setIsRefreshing(true);

    try {
      await reload();
    } finally {
      setIsRefreshing(false);
    }
  };

  if (!instance) {
    return (
      <View className="flex-1 bg-background-50" testID="route-instance-screen">
        <ScreenHeader title={t('routes.instance_detail')} onBack={back} />
        {isLoading ? (
          <Loading />
        ) : (
          <ZeroState icon={History} isError={!!error} heading={t('routes.no_history')} description={error ? t(error.messageKey) : undefined} onRetry={instanceId ? reload : undefined} testID="route-instance-missing" />
        )}
      </View>
    );
  }

  const look = instanceStatusLook(instance.Status);
  // Nothing to place (no stops, no plan line) leaves the map out rather than show the whole world.
  const bounds = mapBounds(mapStops, line);
  // A run whose stop records are gone still carries its own counts, as the history list shows them.
  const progress = detail?.progress?.TotalStops ? detail.progress : null;
  const stopCount = `${progress?.CompletedStops ?? instance.StopsCompleted}/${progress?.TotalStops ?? instance.StopsTotal}`;
  const color = routeColor(plans.find((plan) => plan.RoutePlanId === instance.RoutePlanId)?.RouteColor ?? planPreview?.plan.RouteColor);

  const renderStop = (stop: RouteStopWithDetailsResultData) => {
    const id = stop.RouteInstanceStopId ?? stop.RouteStopId;
    const stopLook = stopStatusLook(stop.Status);

    const lines = [
      stop.CheckInOn ? t('unit_routes.checked_in_at', { time: formatRouteTime(stop.CheckInOn, timeZone) }) : '',
      stop.CheckOutOn ? t('unit_routes.checked_out_at', { time: formatRouteTime(stop.CheckOutOn, timeZone) }) : '',
      dwellText(stop.DwellSeconds, t),
      stop.SkipReason ? `${t('routes.skip_reason')}: ${stop.SkipReason}` : '',
      stop.InstanceNotes ? `${t('routes.notes')}: ${stop.InstanceNotes}` : '',
    ].filter((line) => line !== '');

    return (
      <HStack key={id} space="md" className="items-start border-b border-outline-100 py-3" testID={`route-instance-stop-${id}`}>
        <StopOrderDot color={stopLook.color} label={String(stop.StopOrder)} />
        <VStack className="flex-1" space="xs">
          <HStack space="sm" className="flex-wrap items-center">
            <Text className="font-semibold text-typography-900">{stop.Name}</Text>
            <Text className="text-xs font-semibold" style={{ color: readable.text(stopLook.color) }}>
              {t(stopLook.labelKey)}
            </Text>
          </HStack>
          {stop.Address ? <Text className="text-xs text-typography-500">{stop.Address}</Text> : null}
          {lines.map((line) => (
            <Text key={line} className="text-xs text-typography-600">
              {line}
            </Text>
          ))}
        </VStack>
      </HStack>
    );
  };

  return (
    <View className="flex-1 bg-background-50" testID="route-instance-screen">
      <ScreenHeader title={instance.RoutePlanName || t('routes.instance_detail')} onBack={back} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }} refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => void refresh()} />}>
        {bounds ? <RouteMapSlot kind="instance" renderMap={renderMap} height={240} stops={mapStops} line={line} geofence={null} color={color} bounds={bounds} showUserLocation={false} /> : null}
        <VStack space="md" className="px-4 pt-4">
          <VStack space="sm" className="rounded-xl bg-background-0 p-4">
            <HStack space="sm" className="items-center">
              <Text className="flex-1 text-lg font-bold text-typography-900">{t('routes.summary_stats')}</Text>
              <StatusLookBadge look={look} testID="route-instance-status" />
            </HStack>
            {instance.ActualStartOn ? <Text className="text-sm text-typography-700">{`${t('routes.start')}: ${formatRouteTime(instance.ActualStartOn, timeZone)}`}</Text> : null}
            {instance.ActualEndOn ? <Text className="text-sm text-typography-700">{`${t('routes.end')}: ${formatRouteTime(instance.ActualEndOn, timeZone)}`}</Text> : null}
            <RunCallLink instance={instance} testID="route-instance-call" />
            <RouteStats
              stats={[
                { id: 'stops', label: t('routes.stops_completed'), value: stopCount },
                { id: 'skipped', label: t('routes.skipped'), value: detail?.progress?.SkippedStops ? String(detail.progress.SkippedStops) : '' },
                { id: 'distance', label: t('routes.total_distance'), value: formatDistance(instance.TotalDistanceMeters) },
                { id: 'duration', label: t('routes.total_duration'), value: formatDuration(instance.TotalDurationSeconds, t) },
              ]}
            />
            {instance.Notes ? <Text className="text-sm text-typography-700">{instance.Notes}</Text> : null}
          </VStack>
          <VStack className="rounded-xl bg-background-0 p-4">
            <Text className="mb-1 text-lg font-bold text-typography-900">{t('routes.stops')}</Text>
            {stops.length > 0 ? stops.map(renderStop) : <Text className="py-2 text-typography-500">{t('routes.no_stops')}</Text>}
          </VStack>
        </VStack>
      </ScrollView>
    </View>
  );
}
