import { formatDuration } from '@resgrid/features/unit-routes/lib/route-format';
import { useTranslation } from '@resgrid/i18n';
import { ManeuverIcon } from '@resgrid/navigation/components/maneuver-icon';
import { useDistanceText } from '@resgrid/navigation/components/use-distance-text';
import type { DistanceUnits } from '@resgrid/navigation/engine/format';
import { Spinner, Text, useThemeColors } from '@resgrid/ui';
import { Navigation } from 'lucide-react-native';
import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import type { StationCallRoute } from '../../hooks/use-station-call-route';
import { type AutoScrollOptions, AutoScrollView } from './auto-scroll-view';

export interface CallAlertDirectionsProps {
  /** The call the drive is to; another one starts the turn list at the top. */
  callId: string;
  route: StationCallRoute;
  stationName: string;
  units: DistanceUnits;
  /** Larger text for a wall screen. */
  large: boolean;
  /** Cap the list's height (phones, where the page scrolls instead). */
  scrollable: boolean;
  autoScroll: AutoScrollOptions;
}

/**
 * The drive from the station, as text: how far and how long, then each turn with its arrow and distance (the provider's
 * instructions, in the app's language where it has them). A straight-line estimate says so.
 */
export const CallAlertDirections: React.FC<CallAlertDirectionsProps> = ({ callId, route, stationName, units, large, scrollable, autoScroll }) => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const distanceText = useDistanceText(units);

  const steps = useMemo(
    () =>
      (route.route?.steps ?? []).flatMap((step) => {
        const text = (step.maneuver.instruction ?? step.name).trim();

        return text ? [{ key: `${step.legIndex}-${step.index}`, text, type: step.maneuver.type, modifier: step.maneuver.modifier, distance: step.distance }] : [];
      }),
    [route.route]
  );

  if (route.status === 'loading' || route.status === 'idle') {
    return (
      <View style={styles.row} testID="call-alert-directions-loading">
        <Spinner size="small" />
        <Text className="ml-2 text-typography-600">{t('call_alerts.directions_loading')}</Text>
      </View>
    );
  }

  if (route.status === 'unavailable') {
    return (
      <Text className="text-typography-600" testID="call-alert-directions-unavailable">
        {t('call_alerts.directions_unavailable')}
      </Text>
    );
  }

  const summary = [distanceText(route.distanceMeters), formatDuration(route.durationSeconds, t), route.isTrafficAware ? t('navigation.traffic_aware') : ''].filter((part) => part !== '').join(' · ');

  const list = steps.map((step, index) => (
    <View key={step.key} style={styles.step} testID={`call-alert-direction-${index}`}>
      <View style={styles.stepIcon}>
        <ManeuverIcon type={step.type} modifier={step.modifier} size={large ? 26 : 20} color={colors.primary} />
      </View>
      <Text className={large ? 'flex-1 text-xl text-typography-900' : 'flex-1 text-base text-typography-900'}>{step.text}</Text>
      {step.distance > 0 ? <Text className={large ? 'ml-3 text-lg text-typography-500' : 'ml-3 text-sm text-typography-500'}>{distanceText(step.distance)}</Text> : null}
    </View>
  ));

  const listView = scrollable ? (
    <AutoScrollView autoScroll={autoScroll} contentKey={callId} style={styles.fill} testID="call-alert-directions-scroll">
      {list}
    </AutoScrollView>
  ) : (
    <View>{list}</View>
  );

  return (
    <View style={scrollable ? styles.fill : undefined} testID="call-alert-directions">
      <View style={styles.row}>
        <View style={styles.summaryIcon}>
          <Navigation size={large ? 24 : 18} color={colors.primary} />
        </View>
        <View style={styles.fill}>
          <Text className={large ? 'text-2xl font-bold text-typography-900' : 'text-lg font-bold text-typography-900'} testID="call-alert-directions-summary">
            {summary}
          </Text>
          <Text className={large ? 'text-lg text-typography-600' : 'text-sm text-typography-600'}>{t('call_alerts.directions_from', { station: stationName })}</Text>
        </View>
      </View>
      {route.isEstimate ? (
        <Text className="mt-1 text-sm font-medium text-warning-700" testID="call-alert-directions-estimate">
          {t('call_alerts.directions_estimate')}
        </Text>
      ) : null}
      {list.length > 0 ? listView : null}
      {route.attribution ? <Text className="mt-1 text-xs text-typography-500">{route.attribution}</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  summaryIcon: { marginRight: 10 },
  step: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#d4d4d8' },
  stepIcon: { width: 36, alignItems: 'center', marginRight: 8 },
});
