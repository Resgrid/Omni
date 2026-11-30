import { useTranslation } from '@resgrid/i18n';
import { hasStatusTimerNotifications, type NotificationSound, notificationSoundService, useExactAlarmAccess } from '@resgrid/notifications';
import { Button, ButtonText, HStack, Text, VStack } from '@resgrid/ui';
import React from 'react';
import { Linking, Platform } from 'react-native';

import { SettingsRow } from '../components/settings-row';
import { PushStatusRows } from './push-status-rows';

/** One test button per alert family the member is most likely to want to hear (omni-plan D17: modern sounds only). */
const TEST_SOUNDS: readonly { sound: NotificationSound; key: string }[] = [
  { sound: 'moderncallemergency', key: 'settings.sounds.call_emergency' },
  { sound: 'moderncallhigh', key: 'settings.sounds.call_high' },
  { sound: 'moderncallmedium', key: 'settings.sounds.call_medium' },
  { sound: 'moderncalllow', key: 'settings.sounds.call_low' },
  // The reminder for a dispatch the member has not acknowledged (Dispatch Re-notification), the loudest call sound.
  { sound: 'moderncallrenotify', key: 'settings.sounds.call_renotify' },
  { sound: 'modernmessage', key: 'settings.sounds.message' },
  { sound: 'modernnotification', key: 'settings.sounds.notification' },
];

/**
 * Notifications and sounds (Unit/Dispatch sound items). First this device's push registration (`PushStatusRows`: OS
 * permission, last registration and device code, Register again). Omni ships the modern sound set only — there is no
 * classic toggle; the member can play each alert tone and, on a phone, open the system notification settings (channels,
 * volume, DND). Apps that schedule the unit's status timer notifications offer, on Android while it is off, to allow
 * exact alarms so those arrive on time.
 */
export const NotificationsSection: React.FC = () => {
  const { t } = useTranslation();
  const isNative = Platform.OS === 'ios' || Platform.OS === 'android';
  const exactAlarms = useExactAlarmAccess(hasStatusTimerNotifications());
  return (
    <VStack space="sm">
      <PushStatusRows />
      <Text size="sm" className="px-1 text-typography-600">
        {t('settings.sounds.modern_only')}
      </Text>
      <Text size="sm" className="px-1 font-medium">
        {t('settings.sounds.test_title')}
      </Text>
      <HStack className="flex-wrap px-1" space="sm">
        {TEST_SOUNDS.map(({ sound, key }) => (
          <Button
            key={sound}
            size="xs"
            variant="outline"
            action="secondary"
            className="mb-2"
            onPress={() => void notificationSoundService.play(sound)}
            accessibilityLabel={t('settings.sounds.play', { name: t(key) })}
            testID={`settings-sound-${sound}`}
          >
            <ButtonText>{t(key)}</ButtonText>
          </Button>
        ))}
      </HStack>
      {exactAlarms.access === 'denied' ? (
        <SettingsRow label={t('unit_status.timer_exact_alarms_allow')} description={t('unit_status.timer_exact_alarms_hint')} onPress={() => void exactAlarms.request()} testID="settings-exact-alarms" />
      ) : null}
      {isNative ? <SettingsRow label={t('settings.notifications_open_system')} onPress={() => void Linking.openSettings()} testID="settings-notifications-system" /> : null}
    </VStack>
  );
};
