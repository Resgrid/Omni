import { CHIP_HIT_SLOP, HStack, Pressable, Text, VStack } from '@resgrid/ui';
import React, { useState } from 'react';
import { View } from 'react-native';

export interface ReporterMapPoint {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  accuracy?: number | null;
}

const metersPerDegree = 111_320;
const percent = (value: number): `${number}%` => `${value}%`;

/** Relative location review using the points already returned by Core. No tile or geocoding request. */
export function ReporterLocationMap({ points }: { points: ReporterMapPoint[] }) {
  const [selection, setSelection] = useState<string>();
  const usable = points.filter((point) => Number.isFinite(point.latitude) && Math.abs(point.latitude) <= 90 && Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180);

  if (usable.length === 0) return null;

  const origin = usable[0];
  const longitudeScale = metersPerDegree * Math.max(0.0001, Math.cos((origin.latitude * Math.PI) / 180));

  const offsets = usable.map((point) => ({
    ...point,
    east: (((point.longitude - origin.longitude + 540) % 360) - 180) * longitudeScale,
    north: (point.latitude - origin.latitude) * metersPerDegree,
    radius: Math.max(0, Math.min(point.accuracy ?? 0, 100_000)),
  }));

  const eastMin = Math.min(...offsets.map((point) => point.east - point.radius));
  const eastMax = Math.max(...offsets.map((point) => point.east + point.radius));
  const northMin = Math.min(...offsets.map((point) => point.north - point.radius));
  const northMax = Math.max(...offsets.map((point) => point.north + point.radius));
  const span = Math.max(25, eastMax - eastMin, northMax - northMin) / 0.8;
  const eastCenter = (eastMin + eastMax) / 2;
  const northCenter = (northMin + northMax) / 2;
  const selected = offsets.find((point) => point.id === selection) ?? offsets[0];

  return (
    <VStack space="sm" testID="desk-reporter-location-map">
      <View className="relative w-full max-w-sm overflow-hidden rounded-lg border border-outline-200 bg-background-50" style={{ aspectRatio: 1 }}>
        <View className="absolute left-1/2 top-0 h-full border-l border-outline-200" />
        <View className="absolute left-0 top-1/2 w-full border-t border-outline-200" />
        {offsets.map((point) => {
          const x = 50 + ((point.east - eastCenter) / span) * 100;
          const y = 50 - ((point.north - northCenter) / span) * 100;
          const radius = (point.radius / span) * 100;

          return (
            <React.Fragment key={point.id}>
              {radius > 0 ? (
                <View
                  className="absolute rounded-full border border-info-500 bg-info-50 opacity-50"
                  style={{ left: percent(x - radius), top: percent(y - radius), width: percent(radius * 2), height: percent(radius * 2) }}
                />
              ) : null}
              <View
                className={point.id === selected.id ? 'absolute h-3 w-3 rounded-full bg-primary-600' : 'absolute h-3 w-3 rounded-full bg-typography-600'}
                style={{ left: percent(x), top: percent(y), marginLeft: -6, marginTop: -6 }}
              />
            </React.Fragment>
          );
        })}
      </View>
      <HStack className="flex-wrap" space="sm">
        {usable.map((point) => (
          <Pressable
            key={point.id}
            accessibilityRole="button"
            accessibilityState={{ selected: point.id === selected.id }}
            onPress={() => setSelection(point.id)}
            hitSlop={CHIP_HIT_SLOP}
            className="rounded border border-outline-200 px-2 py-1"
          >
            <Text size="sm" bold={point.id === selected.id}>
              {point.label}
            </Text>
          </Pressable>
        ))}
      </HStack>
      <Text selectable accessibilityLiveRegion="polite">
        {selected.latitude}, {selected.longitude}
        {selected.accuracy ? ` (±${selected.accuracy} m)` : ''}
      </Text>
    </VStack>
  );
}
