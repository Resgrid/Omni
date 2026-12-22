import { useTranslation } from '@resgrid/i18n';
import { Camera, computeBounds, MapView, MarkerView, RouteLine } from '@resgrid/maps';
import { Text } from '@resgrid/ui';
import { House, Siren } from 'lucide-react-native';
import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import type { LonLat } from '../../lib/call-alerts';

export interface CallAlertRouteMapProps {
  /** The drive, `[lon, lat]`; null while loading or when there is none. */
  line: readonly LonLat[] | null;
  station: LonLat | null;
  /** The call's point; the route's end stands in when the call has none of its own (a withheld location gets no route at all). */
  call: LonLat | null;
  testID?: string;
}

const STATION_COLOR = '#2563eb';
const CALL_COLOR = '#dc2626';
const PADDING = { paddingTop: 56, paddingRight: 56, paddingBottom: 56, paddingLeft: 56 };
const CENTER_ANCHOR = { x: 0.5, y: 0.5 };

/**
 * The drive from the station to the call on the department's map (MapLibre; the line is the Resgrid server's route): the
 * route, the station in blue and the call in red, framed to fit. Not interactive — it hangs on a wall. Without a route the
 * points alone are framed.
 */
export const CallAlertRouteMap: React.FC<CallAlertRouteMapProps> = ({ line, station, call, testID = 'call-alert-route-map' }) => {
  const { t } = useTranslation();
  const destination = call ?? (line && line.length > 0 ? line[line.length - 1] : null);
  const fit = useMemo(() => computeBounds([...(line ?? []), station, destination]), [destination, line, station]);
  const bounds = useMemo(() => (fit && !fit.single ? { ne: fit.ne, sw: fit.sw, ...PADDING } : undefined), [fit]);
  const center = fit ? (fit.single ?? fit.ne) : null;

  if (!center) {
    return (
      <View style={styles.empty} testID={`${testID}-empty`}>
        <Text className="text-center text-typography-500">{t('call_alerts.no_map_location')}</Text>
      </View>
    );
  }

  return (
    <MapView style={styles.map} interactive={false} testID={testID} unavailableFallback={<Text className="p-4 text-typography-500">{t('dashboard.map_unavailable')}</Text>}>
      <Camera defaultSettings={{ centerCoordinate: center, zoomLevel: 14 }} centerCoordinate={bounds ? undefined : center} zoomLevel={bounds ? undefined : 15} bounds={bounds} animationDuration={0} />
      <RouteLine id="call-alert-route" line={line} />
      {station ? (
        <MarkerView id="call-alert-station" coordinate={station} anchor={CENTER_ANCHOR} testID={`${testID}-station`}>
          <View style={StyleSheet.flatten([styles.marker, { backgroundColor: STATION_COLOR }])} accessibilityLabel={t('call_alerts.station_marker')}>
            <House size={18} color="#ffffff" />
          </View>
        </MarkerView>
      ) : null}
      {destination ? (
        <MarkerView id="call-alert-call" coordinate={destination} anchor={CENTER_ANCHOR} testID={`${testID}-call`}>
          <View style={StyleSheet.flatten([styles.marker, { backgroundColor: CALL_COLOR }])} accessibilityLabel={t('call_alerts.call_marker')}>
            <Siren size={18} color="#ffffff" />
          </View>
        </MarkerView>
      ) : null}
    </MapView>
  );
};

const styles = StyleSheet.create({
  map: { flex: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  marker: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#ffffff' },
});
