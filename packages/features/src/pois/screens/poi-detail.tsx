import { useCapability } from '@resgrid/config';
import { formatInTimeZone } from '@resgrid/core/utils/dates';
import { usePoisStore } from '@resgrid/data';
import { useNavigationHandoff } from '@resgrid/features/contacts';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { type PoiResultData } from '@resgrid/models';
import { Box, Button, ButtonText, Heading, HStack, Loading, ScreenHeader, ScrollView, Text, TypeIcon, useThemeColors, View, VStack, ZeroState } from '@resgrid/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { Activity, MapPinned, Navigation } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';

import { PoiAvailabilityBadge } from '../components/destination-parts';
import { PoiAvailabilitySheet } from '../components/poi-availability-sheet';
import { availabilityExpiresAt, isPoiCapabilityUnavailable, poiAvailabilityStatus } from '../lib/poi-availability';
import { parsePoiId, poiLabel } from '../lib/poi-filters';

export interface PoiDetailScreenProps {
  poiId?: number;
  /** Map slot (MapLibre via @resgrid/maps, supplied by the app): the POI's position. */
  renderMap?: (poi: PoiResultData) => React.ReactNode;
}

const hasPosition = (poi: PoiResultData): boolean => Number.isFinite(poi.Latitude) && Number.isFinite(poi.Longitude) && !(poi.Latitude === 0 && poi.Longitude === 0);

/** A POI at the canonical `/poi/[id]` (Responder/Dispatch): type, address, note, capabilities, directions hand-off and a map slot. */
export default function PoiDetailScreen({ poiId: poiIdProp, renderMap }: PoiDetailScreenProps) {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const poiId = poiIdProp ?? parsePoiId(params.id);
  const handoff = useNavigationHandoff();
  const cached = usePoisStore((state) => (poiId ? (state.poiDetailsById[poiId] ?? state.pois.find((poi) => poi.PoiId === poiId)) : undefined));
  const [poi, setPoi] = useState<PoiResultData | null | undefined>(cached);
  const [isLoading, setIsLoading] = useState(!cached && !!poiId);
  const [isAvailabilityOpen, setIsAvailabilityOpen] = useState(false);
  const { destinationAvailability } = useCapability('calls');
  const timeZone = useDepartmentTimeZone();

  useEffect(() => {
    if (!poiId) return;
    let active = true;
    setIsLoading(!cached);
    void usePoisStore
      .getState()
      .fetchPoi(poiId)
      .then((result) => {
        if (active) setPoi(result ?? cached ?? null);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
    // Re-read per id; the cached copy only seeds the first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poiId]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/pois'));
  // The store's copy first: it is the one an availability change and a list refresh keep up to date.
  const current = cached ?? (poi?.PoiId === poiId ? poi : null);

  const reload = async () => {
    if (!poiId) return;

    setPoi((await usePoisStore.getState().fetchPoi(poiId, { bypassCache: true })) ?? null);
  };

  if (!current) {
    return (
      <View className="flex-1 bg-background-50" testID="poi-detail-screen">
        <ScreenHeader title={t('pois.title')} onBack={back} />
        {isLoading ? <Loading text={t('pois.loading_detail')} /> : <ZeroState icon={MapPinned} heading={t('pois.not_found')} onRetry={poiId ? reload : undefined} testID="poi-detail-missing" />}
      </View>
    );
  }

  const positioned = hasPosition(current);
  // When the current report lapses, in the department's time ('' when it is open or lasts until changed).
  const expiresAtMs = availabilityExpiresAt(current);
  const expiresAt = expiresAtMs === null ? '' : formatInTimeZone(new Date(expiresAtMs), timeZone);

  return (
    <View className="flex-1 bg-background-50" testID="poi-detail-screen">
      <ScreenHeader title={poiLabel(current)} onBack={back} />
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        {positioned && renderMap ? <VStack className="mx-4 mt-4 h-56 overflow-hidden rounded-xl">{renderMap(current)}</VStack> : null}
        <Box className="mx-4 mt-4 rounded-xl border border-outline-200 bg-background-0 p-4">
          <HStack space="md" className="items-center">
            <TypeIcon iconUrl={current.IconUrl ?? null} size={36} fallback={<MapPinned size={28} color={colors.token('typography-500')} />} />
            <VStack className="flex-1">
              <Heading size="md" className="text-typography-900">
                {poiLabel(current)}
              </Heading>
              <Text className="text-sm text-typography-500">{current.PoiTypeName}</Text>
            </VStack>
          </HStack>
          {current.Address ? <Text className="mt-3 text-sm text-typography-900">{current.Address}</Text> : null}
          {positioned ? <Text className="mt-1 text-xs text-typography-500">{`${current.Latitude.toFixed(5)}, ${current.Longitude.toFixed(5)}`}</Text> : null}
          {current.Note ? <Text className="mt-3 text-sm text-typography-700">{current.Note}</Text> : null}
          {current.IsDestination || (current.Capabilities ?? []).length > 0 ? (
            <HStack space="xs" className="mt-3 flex-wrap">
              {current.IsDestination ? <Text className="rounded-full bg-info-50 px-2 py-0.5 text-xs text-info-700">{t('pois.destination')}</Text> : null}
              {(current.Capabilities ?? []).map((capability, index) => {
                const capabilityId = current.CapabilityIds?.[index] ?? capability;
                const isDown = isPoiCapabilityUnavailable(current, capabilityId);

                return (
                  <Text
                    key={capability}
                    className={`rounded-full px-2 py-0.5 text-xs ${isDown ? 'bg-error-50 text-error-700 line-through' : 'bg-background-100 text-typography-700'}`}
                    testID={`poi-detail-capability-${capabilityId}`}
                  >
                    {capability}
                  </Text>
                );
              })}
            </HStack>
          ) : null}
        </Box>
        {current.IsDestination ? (
          <Box className="mx-4 mt-4 rounded-xl border border-outline-200 bg-background-0 p-4" testID="poi-detail-availability">
            <HStack space="sm" className="items-center justify-between">
              <Text className="text-sm font-semibold text-typography-700">{t('pois.availability.title')}</Text>
              <PoiAvailabilityBadge poi={current} showOpen testID="poi-detail-availability-badge" />
            </HStack>
            {poiAvailabilityStatus(current) !== 0 && current.AvailabilityNote ? <Text className="mt-2 text-sm text-typography-900">{current.AvailabilityNote}</Text> : null}
            {expiresAt ? <Text className="mt-1 text-xs text-typography-500">{t('pois.availability.until', { time: expiresAt })}</Text> : null}
            {destinationAvailability ? (
              <Button variant="outline" size="sm" className="mt-3" onPress={() => setIsAvailabilityOpen(true)} testID="poi-detail-set-availability">
                <Activity size={14} color="#3b82f6" />
                <ButtonText>{t('pois.availability.set')}</ButtonText>
              </Button>
            ) : null}
          </Box>
        ) : null}
        {positioned || current.Address ? (
          <Button
            className="mx-4 mt-4"
            onPress={() => void handoff.navigateTo(positioned ? { latitude: current.Latitude, longitude: current.Longitude, label: poiLabel(current) } : { address: current.Address, label: poiLabel(current) })}
            testID="poi-detail-directions"
          >
            <Navigation size={16} color={colors.textInverse} />
            <ButtonText>{t('common.route')}</ButtonText>
          </Button>
        ) : null}
      </ScrollView>
      {destinationAvailability && current.IsDestination ? (
        <PoiAvailabilitySheet isOpen={isAvailabilityOpen} onClose={() => setIsAvailabilityOpen(false)} poi={current} onSaved={(saved) => (saved ? setPoi(saved) : undefined)} />
      ) : null}
    </View>
  );
}
