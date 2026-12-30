import { isStationGroup, usePersonnelStore } from '@resgrid/data';
import { registerSettingsSection, type SettingsSection, ToggleRow } from '@resgrid/features/settings';
import { useTranslation } from '@resgrid/i18n';
import { chipHitSlop, Pressable, Text, View, VStack } from '@resgrid/ui';
import React, { useEffect, useMemo } from 'react';

import { useCallAlertSettings, useCallAlertSettingsStore } from '../../hooks/use-call-alert-settings-store';
import { AUTO_SCROLL_SPEEDS, type AutoScrollSpeed } from '../../lib/auto-scroll';
import { DISPLAY_MINUTES_MAX, DISPLAY_MINUTES_MIN, ROTATION_SECONDS_MAX, ROTATION_SECONDS_MIN, ROTATION_SECONDS_STEP, stationPoint } from '../../lib/call-alerts';
import { NumberStepper } from '../configure/setting-controls';

export const CALL_ALERT_SETTINGS_SECTION_ID = 'call-alerts';

/** What each speed is called in Settings. */
const SPEED_LABEL_KEYS: Record<AutoScrollSpeed, string> = {
  slow: 'call_alerts.auto_scroll_slow',
  normal: 'call_alerts.auto_scroll_normal',
  fast: 'call_alerts.auto_scroll_fast',
};

interface ChoiceOption<T extends string> {
  id: T;
  label: string;
}

interface ChoiceChipsProps<T extends string> {
  label: string;
  options: readonly ChoiceOption<T>[];
  selectedId: T;
  onChange: (id: T) => void;
  testID: string;
}

/** One choice out of a few, as chips. */
const ChoiceChips = <T extends string>({ label, options, selectedId, onChange, testID }: ChoiceChipsProps<T>) => (
  <View className="flex-row flex-wrap" accessibilityRole="radiogroup" accessibilityLabel={label} testID={testID}>
    {options.map((option) => {
      const selected = option.id === selectedId;

      return (
        <Pressable
          key={option.id || 'none'}
          onPress={() => onChange(option.id)}
          hitSlop={chipHitSlop(6)}
          className={selected ? 'mb-1.5 mr-1.5 rounded-full border border-primary-500 bg-primary-500 px-3 py-1.5' : 'mb-1.5 mr-1.5 rounded-full border border-outline-300 bg-background-0 px-3 py-1.5'}
          accessibilityRole="radio"
          accessibilityState={{ checked: selected }}
          testID={`${testID}-${option.id || 'none'}`}
        >
          <Text className={selected ? 'text-sm font-medium text-typography-0' : 'text-sm text-typography-800'}>{option.label}</Text>
        </Pressable>
      );
    })}
  </View>
);

/**
 * Settings → Call alerts (BigBoard): show new calls full screen, the station this board hangs in (its calls only, and
 * directions from it), how long each call stays up before the next one when several are up, how long a call stays in
 * the overlay, whether the route and directions show, and whether (and how fast) long text scrolls by itself. Saved on this device and kept across sign-outs.
 */
export const CallAlertSettingsSection: React.FC = () => {
  const { t } = useTranslation();
  const settings = useCallAlertSettings();
  const update = useCallAlertSettingsStore((state) => state.updateCallAlertSettings);
  const groups = usePersonnelStore((state) => state.groups);
  const groupsLoaded = usePersonnelStore((state) => state.fetchedAt.groups !== undefined);

  useEffect(() => {
    void usePersonnelStore.getState().fetchGroups();
  }, []);

  const options = useMemo(() => {
    const stations = groups.filter(isStationGroup);
    const listed = stations.length > 0 ? stations : groups;

    const named = listed.map((group) => ({ id: String(group.GroupId), label: group.Name })).sort((a, b) => a.label.localeCompare(b.label));

    // The board's station: none, or one of the department's stations (every group when it has no station groups).
    return [{ id: '', label: t('call_alerts.station_none') }, ...named];
  }, [groups, t]);

  const station = settings.stationGroupId ? (groups.find((group) => String(group.GroupId) === settings.stationGroupId) ?? null) : null;
  const missing = settings.stationGroupId !== '' && groupsLoaded && station === null;

  return (
    <VStack space="md" className="px-1 py-1" testID="call-alert-settings">
      <ToggleRow label={t('call_alerts.enable')} value={settings.enabled} onValueChange={(enabled) => update({ enabled })} note={t('call_alerts.enable_note')} testID="call-alert-settings-enabled" />
      {settings.enabled ? (
        <>
          <VStack space="xs">
            <Text className="text-sm font-medium text-typography-800">{t('call_alerts.station')}</Text>
            <Text className="text-xs text-typography-500">{t('call_alerts.station_hint')}</Text>
            <ChoiceChips label={t('call_alerts.station')} options={options} selectedId={settings.stationGroupId} onChange={(stationGroupId) => update({ stationGroupId })} testID="call-alert-settings-station" />
            {missing ? (
              <Text className="text-xs text-warning-700" testID="call-alert-settings-station-missing">
                {t('call_alerts.station_missing')}
              </Text>
            ) : null}
            {station && !stationPoint(station) ? (
              <Text className="text-xs text-warning-700" testID="call-alert-settings-station-no-location">
                {t('call_alerts.station_no_location', { station: station.Name })}
              </Text>
            ) : null}
          </VStack>
          {settings.stationGroupId ? (
            <ToggleRow
              label={t('call_alerts.station_calls_only')}
              value={settings.stationCallsOnly}
              onValueChange={(stationCallsOnly) => update({ stationCallsOnly })}
              note={t('call_alerts.station_calls_only_note')}
              testID="call-alert-settings-station-only"
            />
          ) : null}
          <VStack space="xs">
            <NumberStepper
              label={t('call_alerts.rotation')}
              value={settings.rotationSeconds}
              min={ROTATION_SECONDS_MIN}
              max={ROTATION_SECONDS_MAX}
              step={ROTATION_SECONDS_STEP}
              onChange={(rotationSeconds) => update({ rotationSeconds })}
              format={(seconds) => t('call_alerts.seconds_value', { seconds })}
              testID="call-alert-settings-rotation"
            />
            <Text className="text-xs text-typography-500">{t('call_alerts.rotation_hint')}</Text>
          </VStack>
          <VStack space="xs">
            <NumberStepper
              label={t('call_alerts.display')}
              value={settings.displayMinutes}
              min={DISPLAY_MINUTES_MIN}
              max={DISPLAY_MINUTES_MAX}
              onChange={(displayMinutes) => update({ displayMinutes })}
              format={(minutes) => t('unit_routes.duration_minutes', { minutes })}
              testID="call-alert-settings-display"
            />
            <Text className="text-xs text-typography-500">{t('call_alerts.display_hint')}</Text>
          </VStack>
          <ToggleRow label={t('call_alerts.show_directions')} value={settings.showDirections} onValueChange={(showDirections) => update({ showDirections })} testID="call-alert-settings-directions" />
          <ToggleRow
            label={t('call_alerts.auto_scroll')}
            value={settings.autoScroll}
            onValueChange={(autoScroll) => update({ autoScroll })}
            note={t('call_alerts.auto_scroll_note')}
            testID="call-alert-settings-auto-scroll"
          />
          {settings.autoScroll ? (
            <VStack space="xs">
              <Text className="text-sm font-medium text-typography-800">{t('call_alerts.auto_scroll_speed')}</Text>
              <ChoiceChips
                label={t('call_alerts.auto_scroll_speed')}
                options={AUTO_SCROLL_SPEEDS.map((speed) => ({ id: speed, label: t(SPEED_LABEL_KEYS[speed]) }))}
                selectedId={settings.autoScrollSpeed}
                onChange={(autoScrollSpeed) => update({ autoScrollSpeed })}
                testID="call-alert-settings-auto-scroll-speed"
              />
              <Text className="text-xs text-typography-500">{t('call_alerts.auto_scroll_speed_hint')}</Text>
            </VStack>
          ) : null}
        </>
      ) : null}
    </VStack>
  );
};

/**
 * Adds Settings → Call alerts where the app has the dashboard module (BigBoard), in the board display slot (45, after
 * Notifications). Call once from the app shell; returns the disposer.
 */
export function registerCallAlertSettings(): () => void {
  const section: SettingsSection = {
    id: CALL_ALERT_SETTINGS_SECTION_ID,
    order: 45,
    title: 'call_alerts.settings_title',
    visible: (context) => context.isAuthenticated && context.manifest.modules.includes('dashboard'),
    render: () => <CallAlertSettingsSection />,
  };

  return registerSettingsSection(section);
}
