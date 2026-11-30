/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories run before imports, so they require their stand-ins. */
import './test-setup';

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { PushStatusRows } from '../sections/push-status-rows';
import { mockPushService, mockPushStatus } from './native-mocks';
import { activateTestVariant } from './variant';

jest.mock('@resgrid/notifications', () => require('./native-mocks').notificationsModule());

const EMPTY = { permission: null, registeredAt: null, tokenSuffix: null, blocked: null, serverStatus: null, checkedAt: null } as const;

describe('Settings → Notifications → push status', () => {
  beforeEach(() => {
    activateTestVariant('responder');
    mockPushStatus.current = { ...EMPTY };
    mockPushService.resetRegistration.mockClear();
    mockPushService.registerForPushNotifications.mockClear();
  });

  it('shows the permission, when the server last took this device and its device code', async () => {
    mockPushStatus.current = { ...EMPTY, permission: 'granted', registeredAt: Date.UTC(2026, 10, 30, 4, 54), tokenSuffix: '7833be', checkedAt: Date.now() };
    await render(<PushStatusRows />);

    expect(screen.getByText('settings.push_status.permission_granted')).toBeTruthy();
    expect(screen.getByText('settings.push_status.device_code [code=7833be]')).toBeTruthy();
    expect(screen.queryByText('settings.push_status.not_registered')).toBeNull();
    expect(screen.queryByTestId('settings-push-blocked')).toBeNull();
  });

  it('says why this device is not registered: notifications off, or the server refused it', async () => {
    mockPushStatus.current = { ...EMPTY, permission: 'denied', blocked: 'permission', checkedAt: Date.now() };
    const { rerender } = await render(<PushStatusRows />);

    expect(screen.getByText('settings.push_status.permission_denied')).toBeTruthy();
    expect(screen.getByText('settings.push_status.not_registered')).toBeTruthy();
    expect(screen.getByText('settings.push_status.blocked_permission')).toBeTruthy();

    mockPushStatus.current = { ...EMPTY, permission: 'granted', blocked: 'notAccepted', serverStatus: 'Failure', checkedAt: Date.now() };
    await rerender(<PushStatusRows />);
    expect(screen.getByText('settings.push_status.blocked_not_accepted [status=Failure]')).toBeTruthy();
  });

  it('says nothing was checked yet before the first check', async () => {
    await render(<PushStatusRows />);

    expect(screen.getByText('settings.push_status.permission_unknown')).toBeTruthy();
  });

  it('registers again on request, prompting for permission where it was never answered', async () => {
    let finish: (token: string | null) => void = () => undefined;
    mockPushService.registerForPushNotifications.mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          finish = resolve;
        })
    );
    await render(<PushStatusRows />);

    await fireEvent.press(screen.getByTestId('settings-push-register-again'));
    expect(mockPushService.resetRegistration).toHaveBeenCalledTimes(1);
    expect(mockPushService.registerForPushNotifications).toHaveBeenCalledWith({ requestPermission: true });
    expect(screen.getByText('settings.push_status.registering')).toBeTruthy();

    await act(async () => {
      finish('device-token');
    });
    expect(screen.getByText('settings.push_status.register_again')).toBeTruthy();
  });
});
