import { type DataLocationFix, getDataLocationFix, timePayErrorCode, useTimecardsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { acquireLocationFix, getLocationFixErrorMessage } from '@resgrid/location';
import { TimePunchGeofenceMode, TimePunchKind } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonSpinner, ButtonText, HStack, Loading, RefreshFailedNotice, showToast, Switch, Text, useThemeColors, View, VStack, ZeroState } from '@resgrid/ui';
import { MapPin, Timer } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { effectivePunches, formatPunchTime, punchGeofenceMode, timecardErrorKey } from '../lib/timecard-format';
import { TimecardScroll } from './timecard-scroll';
import { TimecardSection } from './timecard-sections';

export interface TimeClockPanelProps {
  timeZone: string | null;
}

/** Where the punch is made from, and why there is none when the device could not say. */
interface PunchLocation {
  location: DataLocationFix | null;
  /** The obstacle (permission, location services, no fix) in the location package's own words; null when none was asked for or one was had. */
  problem: string | null;
}

/**
 * The time clock: whether the member is clocked in, Clock in / Clock out (the server's clock stamps the punch, so it needs a connection;
 * the app sends it as a Mobile punch), and today's punches. While the department checks where members punch (GetPunchStatus
 * `GeofenceMode` Warn or Require) each punch takes a fresh position, asking for location permission when it is still undecided; the
 * server records it (Warn notes one away from every punch site on the card) or refuses it (Require: LocationRequired, OutsideGeofence).
 * Otherwise the position goes only when the member turns it on.
 */
export const TimeClockPanel: React.FC<TimeClockPanelProps> = ({ timeZone }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const locale = i18n.language;
  const clock = useTimecardsStore((state) => state.clock);
  const isLoading = useTimecardsStore((state) => state.loading.clock === true);
  const loadFailed = useTimecardsStore((state) => (state.errors.clock ?? null) !== null);
  const readOnly = useTimecardsStore((state) => state.access?.ReadOnly === true);
  // Without a punch-location check the position goes only when the member says so (off each time the tab opens).
  const [withLocation, setWithLocation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [locationProblem, setLocationProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    await useTimecardsStore.getState().fetchClock({ bypassCache: true });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const today = useMemo(() => effectivePunches(clock?.Today ?? []), [clock?.Today]);

  if (!clock) {
    return (
      <TimecardScroll onRefresh={load} testID="timecard-clock">
        {isLoading || !loadFailed ? <Loading testID="timecard-clock-loading" /> : <ZeroState isError icon={Timer} heading={t('timecards.clock.load_failed')} onRetry={load} testID="timecard-clock-failed" />}
      </TimecardScroll>
    );
  }

  if (!clock.Enabled) {
    return (
      <TimecardScroll onRefresh={load} testID="timecard-clock">
        <ZeroState icon={Timer} heading={t('timecards.clock.off')} onRetry={load} testID="timecard-clock-off" />
      </TimecardScroll>
    );
  }

  const kind = clock.ClockedIn ? TimePunchKind.Out : TimePunchKind.In;
  const geofence = punchGeofenceMode(clock);
  const checked = geofence !== TimePunchGeofenceMode.Off;

  /** A checked clock takes a fresh fix (asking for permission when undecided); otherwise the last known position, only when turned on. */
  const locate = async (): Promise<PunchLocation> => {
    if (!checked) return { location: withLocation ? getDataLocationFix() : null, problem: null };
    const fix = await acquireLocationFix();

    if (fix.outcome === 'acquired' && fix.location) return { location: fix.location.coords, problem: null };

    return { location: null, problem: getLocationFixErrorMessage(fix.outcome === 'acquired' ? 'unavailable' : fix.outcome) };
  };

  const punch = async () => {
    if (busy) return;
    setBusy(true);

    try {
      const { location, problem } = await locate();

      setLocationProblem(problem);

      // Sent without a position too: the server decides (Warn records it, Require answers LocationRequired).
      if (await useTimecardsStore.getState().punch(kind, location)) {
        showToast('success', t(kind === TimePunchKind.In ? 'timecards.clock.clocked_in_done' : 'timecards.clock.clocked_out_done'));

        if (useTimecardsStore.getState().clock?.LastPunchOutsideGeofence === true) showToast('warning', t('timecards.clock.last_outside'));
        else if ((checked || withLocation) && !location) showToast('info', t('timecards.clock.no_location'));
      } else showToast('error', t(timecardErrorKey(timePayErrorCode(useTimecardsStore.getState().actionError))));
    } finally {
      setBusy(false);
    }
  };

  return (
    <TimecardScroll onRefresh={load} testID="timecard-clock">
      <VStack space="md">
        {loadFailed && !isLoading ? <RefreshFailedNotice message={t('timecards.clock.load_failed')} onRetry={load} testID="timecard-clock-refresh-failed" /> : null}
        <VStack space="sm" className="items-center rounded-xl border border-outline-100 bg-background-0 p-4" testID="timecard-clock-state">
          <Badge action={clock.ClockedIn ? 'success' : 'muted'} size="lg">
            <BadgeText>{clock.ClockedIn ? t('timecards.clock.clocked_in') : t('timecards.clock.clocked_out')}</BadgeText>
          </Badge>
          {clock.LastPunch ? (
            <Text size="sm" className="text-typography-600" testID="timecard-clock-last">
              {t(clock.LastPunch.Kind === TimePunchKind.In ? 'timecards.clock.since' : 'timecards.clock.last_out', { time: formatPunchTime(clock.LastPunch.PunchedOn, timeZone, locale, true) })}
            </Text>
          ) : null}
          {clock.LastPunchOutsideGeofence === true ? (
            <Text size="sm" className="text-center text-warning-700" testID="timecard-clock-last-outside">
              {t('timecards.clock.last_outside')}
            </Text>
          ) : null}
          <Button
            size="xl"
            action={clock.ClockedIn ? 'negative' : 'positive'}
            className="mt-2 min-h-[56px] w-full"
            onPress={() => void punch()}
            isDisabled={busy || readOnly}
            accessibilityState={{ disabled: busy || readOnly, busy }}
            testID="timecard-clock-punch"
          >
            {busy ? <ButtonSpinner /> : null}
            <ButtonText>{clock.ClockedIn ? t('timecards.clock.clock_out') : t('timecards.clock.clock_in')}</ButtonText>
          </Button>
          {locationProblem ? (
            <Text size="sm" className="text-center text-error-600" accessibilityRole="alert" testID="timecard-clock-location-problem">
              {locationProblem}
            </Text>
          ) : null}
          {checked ? (
            <HStack space="sm" className="min-h-[44px] w-full items-center" testID="timecard-clock-geofence">
              <View>
                <MapPin size={16} color={colors.textMuted} />
              </View>
              <Text size="sm" className="flex-1 text-typography-700">
                {t(geofence === TimePunchGeofenceMode.Require ? 'timecards.clock.geofence_require' : 'timecards.clock.geofence_warn')}
              </Text>
            </HStack>
          ) : (
            <HStack space="sm" className="min-h-[44px] w-full items-center">
              <Text size="sm" className="flex-1 text-typography-700">
                {t('timecards.clock.with_location')}
              </Text>
              <Switch value={withLocation} onValueChange={setWithLocation} accessibilityLabel={t('timecards.clock.with_location')} aria-label={t('timecards.clock.with_location')} testID="timecard-clock-location" />
            </HStack>
          )}
        </VStack>

        <TimecardSection title={t('timecards.clock.today')} testID="timecard-clock-today">
          {today.length === 0 ? (
            <Text size="sm" className="text-typography-500" testID="timecard-clock-today-empty">
              {t('timecards.clock.no_punches')}
            </Text>
          ) : null}
          {today.map((row) => (
            <HStack key={row.Id} space="sm" className="min-h-[36px] items-center border-t border-outline-50" testID={`timecard-clock-punch-${row.Id}`}>
              <Badge action={row.Kind === TimePunchKind.In ? 'success' : 'muted'} size="sm">
                <BadgeText>{row.Kind === TimePunchKind.In ? t('timecards.punches.in') : t('timecards.punches.out')}</BadgeText>
              </Badge>
              <Text size="sm" className="flex-1 text-typography-900">
                {formatPunchTime(row.PunchedOn, timeZone, locale)}
              </Text>
            </HStack>
          ))}
        </TimecardSection>
      </VStack>
    </TimecardScroll>
  );
};
