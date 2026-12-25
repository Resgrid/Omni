import { personalLockStore, useAuthStore, useSharedSessionStore } from '@resgrid/auth';
import { navigateToNotificationTarget, usePushNotificationModalStore } from '@resgrid/notifications';
import { getThemeColors, useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import { activateVariant } from '../../__tests__/helpers/variants';
import { startupInit } from '../../init/app-init';
import { defineRoutes } from '../../routes/define-routes';
import { setRouteContract } from '../../routes/href';
import { resetShellStateForTests, setShellState } from '../../runtime/shell-state';
import { registerShellPushModal } from '../../runtime/slots';
import { NAVIGATION_THEMES, RootProviders } from '../root-providers';

// The personal lock applies only where an unlock is possible: a password sign-in left its verifier.
jest.mock('@resgrid/auth/personal-lock/password-verifier', () => ({ ...jest.requireActual('@resgrid/auth/personal-lock/password-verifier'), hasPasswordVerification: () => true }));

const query = { includeHiddenElements: true } as const;

type ModalState = ReturnType<typeof usePushNotificationModalStore.getState>;

const openModal = async (notification: Partial<NonNullable<ModalState['notification']>>): Promise<void> => {
  await act(() => {
    usePushNotificationModalStore.setState({ isOpen: true, notification: { eventCode: 'C42', target: null, ...notification } as ModalState['notification'] });
  });
};

describe('RootProviders', () => {
  beforeEach(async () => {
    activateVariant('responder');
    resetShellStateForTests();
    setShellState({ onboardingRequired: false });
    useAuthStore.setState({ status: 'signedIn', accessToken: 'access', userId: 'user-1', authMethod: 'password' });
    personalLockStore.setState({ isLocked: false });
    useSharedSessionStore.setState({ locked: false });
    startupInit.reset();
    await startupInit.run();
    useToastStore.getState().clearToasts();
    usePushNotificationModalStore.setState({ isOpen: false, notification: null });
    setRouteContract(defineRoutes(['home']));
  });

  it('renders the app inside the provider tree with the toast host', async () => {
    await render(
      <RootProviders>
        <Text testID="child">app</Text>
      </RootProviders>
    );
    expect(screen.getByTestId('child')).toBeTruthy();
    await act(() => {
      useToastStore.getState().showToast('info', 'Saved');
    });
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('follows the stored theme choice without remounting the app', async () => {
    const mounts = jest.fn();

    function Child() {
      React.useEffect(() => mounts(), []);

      return <Text testID="child">app</Text>;
    }

    await render(
      <RootProviders>
        <Child />
      </RootProviders>
    );
    await act(() => setShellState({ themeMode: 'dark' }));
    expect(screen.getByTestId('child')).toBeTruthy();
    expect(mounts).toHaveBeenCalledTimes(1);
  });

  it('hands React Navigation the design tokens, so no other grey shows behind a sliding screen', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const colors = getThemeColors(scheme);

      expect(NAVIGATION_THEMES[scheme]).toMatchObject({
        dark: scheme === 'dark',
        colors: { background: colors.surface, card: colors.surface, text: colors.text, border: colors.border, primary: colors.primaryStrong },
      });
    }
  });

  it('shows the push modal; "View" appears only when the variant has a screen for the target', async () => {
    await render(<RootProviders />);
    await openModal({ title: 'Structure fire', body: '12 Main St', target: { kind: 'call', id: '42' } });
    expect(screen.getByText('Structure fire', query)).toBeTruthy();
    expect(screen.getByText('12 Main St', query)).toBeTruthy();
    expect(screen.queryByTestId('push-notification-view', query)).toBeNull();

    await fireEvent.press(screen.getByTestId('push-notification-close', query));
    expect(usePushNotificationModalStore.getState().isOpen).toBe(false);
  });

  it('"View" deep-links through the route contract', async () => {
    setRouteContract(defineRoutes(['home', 'callDetail']));
    await render(<RootProviders />);
    await openModal({ target: { kind: 'call', id: '42' } });
    expect(screen.getByText('New notification', query)).toBeTruthy();

    await act(async () => {
      await fireEvent.press(screen.getByTestId('push-notification-view', query));
    });

    expect(navigateToNotificationTarget).toHaveBeenCalledWith({ kind: 'call', id: '42' });
    expect(usePushNotificationModalStore.getState().isOpen).toBe(false);
  });

  it("draws the app layer's push modal in place of its own while one is registered", async () => {
    function AppModal() {
      const isOpen = usePushNotificationModalStore((state) => state.isOpen);

      return isOpen ? <Text testID="app-push-modal">app modal</Text> : null;
    }

    const unregister = registerShellPushModal(AppModal);
    await render(<RootProviders />);
    await openModal({ title: 'Communication test' });
    expect(screen.getByTestId('app-push-modal')).toBeTruthy();
    expect(screen.queryByTestId('push-notification-close', query)).toBeNull();

    await act(() => unregister());
    expect(screen.queryByTestId('app-push-modal')).toBeNull();
    expect(screen.getByTestId('push-notification-close', query)).toBeTruthy();
  });

  describe('while a gate covers the app', () => {
    const CALL_PUSH = { title: 'Cardiac arrest', body: '12 Main St', target: { kind: 'call' as const, id: '42' } };

    const expectOnlyAnAlert = (): void => {
      expect(screen.getByText('New notification', query)).toBeTruthy();
      expect(screen.queryByText('Cardiac arrest', query)).toBeNull();
      expect(screen.queryByText('12 Main St', query)).toBeNull();
      expect(screen.queryByTestId('push-notification-view', query)).toBeNull();
    };

    beforeEach(() => setRouteContract(defineRoutes(['home', 'callDetail'])));

    it('shows that a push arrived but nothing of it at the personal lock, and the push itself after the unlock', async () => {
      activateVariant('dispatch');
      personalLockStore.setState({ isLocked: true });
      await render(<RootProviders />);
      await openModal(CALL_PUSH);
      expectOnlyAnAlert();

      await fireEvent.press(screen.getByTestId('push-notification-close', query));
      expect(screen.queryByTestId('push-notification-modal', query)).toBeNull();

      await act(() => personalLockStore.setState({ isLocked: false }));
      expect(screen.getByText('Cardiac arrest', query)).toBeTruthy();
    });

    it("keeps the app layer's modal, which shows the content, behind the gate too", async () => {
      const unregister = registerShellPushModal(() => <Text testID="app-push-modal">Cardiac arrest</Text>);
      useAuthStore.setState({ status: 'signedOut', accessToken: null, refreshToken: null });
      await render(<RootProviders />);
      await openModal(CALL_PUSH);
      expectOnlyAnAlert();
      expect(screen.queryByTestId('app-push-modal')).toBeNull();
      await act(() => unregister());
    });

    it("never mounts the app layer's modal with the push of the operator before", async () => {
      const seen: (string | undefined)[] = [];

      const unregister = registerShellPushModal(() => {
        seen.push(usePushNotificationModalStore((state) => state.notification)?.title);

        return null;
      });

      activateVariant('unit');
      useSharedSessionStore.setState({ locked: true });
      await render(<RootProviders />);
      await openModal(CALL_PUSH);
      await act(() => useSharedSessionStore.setState({ locked: false }));
      expect(seen.length).toBeGreaterThan(0);
      expect(seen).not.toContain('Cardiac arrest');
      await act(() => unregister());
    });

    it('does not hand the push to the operator who unlocks a shared device', async () => {
      activateVariant('unit');
      useSharedSessionStore.setState({ locked: true });
      await render(<RootProviders />);
      await openModal(CALL_PUSH);
      expectOnlyAnAlert();

      await act(() => useSharedSessionStore.setState({ locked: false }));
      expect(screen.queryByTestId('push-notification-modal', query)).toBeNull();
      expect(usePushNotificationModalStore.getState().notification).toBeNull();
    });
  });
});
