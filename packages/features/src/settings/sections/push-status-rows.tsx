import { formatInTimeZone } from '@resgrid/core/utils/dates';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { pushNotificationService, type PushPermissionState, type PushRegistrationBlock, usePushRegistrationStatus } from '@resgrid/notifications';
import { Button, ButtonText, Text, VStack } from '@resgrid/ui';
import React, { useCallback, useState } from 'react';

import { SettingsRow } from '../components/settings-row';

const PERMISSION_KEYS: Readonly<Record<PushPermissionState, string>> = {
  granted: 'settings.push_status.permission_granted',
  denied: 'settings.push_status.permission_denied',
  undetermined: 'settings.push_status.permission_undetermined',
  provisional: 'settings.push_status.permission_provisional',
  unsupported: 'settings.push_status.permission_unsupported',
};

const BLOCK_KEYS: Readonly<Record<PushRegistrationBlock, string>> = {
  permission: 'settings.push_status.blocked_permission',
  unsupported: 'settings.push_status.blocked_unsupported',
  noToken: 'settings.push_status.blocked_no_token',
  tokenTimeout: 'settings.push_status.blocked_token_timeout',
  pendingSignOut: 'settings.push_status.blocked_pending_sign_out',
  notAccepted: 'settings.push_status.blocked_not_accepted',
  error: 'settings.push_status.blocked_error',
};

/**
 * This device's push registration, for the member and for support on the phone with them: whether the OS lets the app
 * notify, when the server last took this device's registration and its device code (the last characters of the push
 * token, which support compares with the token the server holds), why the last check did not register, and a way to
 * register again now. Every app and platform (`@resgrid/notifications` push status).
 */
export const PushStatusRows: React.FC = () => {
  const { t } = useTranslation();
  const status = usePushRegistrationStatus();
  const timeZone = useDepartmentTimeZone();
  const [registering, setRegistering] = useState(false);

  const registerAgain = useCallback(() => {
    setRegistering(true);
    pushNotificationService.resetRegistration();
    void pushNotificationService
      .registerForPushNotifications({ requestPermission: true })
      .catch(() => null)
      .finally(() => setRegistering(false));
  }, []);

  // Department time, as every time the app shows (support reads it against the server's records).
  const registration = status.registeredAt === null ? t('settings.push_status.not_registered') : formatInTimeZone(new Date(status.registeredAt), timeZone);
  const deviceCode = status.tokenSuffix ? t('settings.push_status.device_code', { code: status.tokenSuffix }) : null;
  const blocked = status.blocked === null ? null : status.blocked === 'notAccepted' ? t(BLOCK_KEYS.notAccepted, { status: status.serverStatus ?? '-' }) : t(BLOCK_KEYS[status.blocked]);

  return (
    <VStack space="xs" testID="settings-push-status">
      <Text size="sm" className="px-1 font-medium">
        {t('settings.push_status.title')}
      </Text>
      <SettingsRow label={t('settings.push_status.permission')} value={t(status.permission ? PERMISSION_KEYS[status.permission] : 'settings.push_status.permission_unknown')} testID="settings-push-permission" />
      <SettingsRow label={t('settings.push_status.registration')} value={registration} description={deviceCode} testID="settings-push-registration" />
      {blocked ? (
        <Text size="xs" className="px-1 text-warning-700" testID="settings-push-blocked">
          {blocked}
        </Text>
      ) : null}
      <Button size="sm" variant="outline" action="secondary" className="self-start" onPress={registerAgain} isDisabled={registering} testID="settings-push-register-again">
        <ButtonText>{registering ? t('settings.push_status.registering') : t('settings.push_status.register_again')}</ButtonText>
      </Button>
    </VStack>
  );
};
