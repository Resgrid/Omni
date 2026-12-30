import '../../calls/__tests__/test-setup';

import { act, renderHook } from '@testing-library/react-native';
import { router, useFocusEffect, usePreventRemove } from 'expo-router';
import React from 'react';
import { BackHandler, Platform } from 'react-native';

import { useLeaveGuard } from '../hooks/use-leave-guard';
import { goBackOr } from '../lib/navigation';

const ask = jest.fn<void, [() => void]>();
const disablePrevention = jest.fn();
let onHardwareBack: Parameters<typeof BackHandler.addEventListener>[1] | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  onHardwareBack = null;
  jest.mocked(router.canGoBack).mockReturnValue(true);
  jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
  jest.mocked(usePreventRemove).mockReturnValue(disablePrevention);

  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    onHardwareBack = handler;

    return {
      remove: () => {
        onHardwareBack = null;
      },
    };
  });
});

const guard = (isDirty: boolean) => renderHook((props: { isDirty: boolean }) => useLeaveGuard(props.isDirty, ask), { initialProps: { isDirty } });

describe('useLeaveGuard', () => {
  it('leaves a page without unsaved work alone', async () => {
    const { unmount } = await guard(false);
    goBackOr('/calls');
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(ask).not.toHaveBeenCalled();
    expect(onHardwareBack).toBeNull();
    await unmount();
  });

  it('asks on Back in every shell, and runs the held navigation once the user agrees', async () => {
    const { unmount } = await guard(true);
    goBackOr('/calls');
    expect(router.back).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalledTimes(1);

    await act(async () => ask.mock.calls[0][0]());
    expect(disablePrevention).toHaveBeenCalledTimes(1);
    expect(router.back).toHaveBeenCalledTimes(1);
    await unmount();
  });

  it('adds no Back listener where there is no such button: the browser logs an error for one', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'web');
    const { unmount } = await guard(true);
    expect(BackHandler.addEventListener).not.toHaveBeenCalled();
    await unmount();
    platform.restore();
  });

  it('holds back Android’s back button', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    const { unmount } = await guard(true);
    // SAFETY: the guard does not read the event.
    expect(onHardwareBack?.({} as Parameters<NonNullable<typeof onHardwareBack>>[0])).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(router.back).not.toHaveBeenCalled();
    await unmount();
    platform.restore();
  });

  it('is off once released, and with the page gone; new work is guarded again', async () => {
    const { result, rerender, unmount } = await guard(true);
    await act(async () => result.current());
    goBackOr('/calls');
    expect(ask).not.toHaveBeenCalled();

    await rerender({ isDirty: false });
    await rerender({ isDirty: true });
    goBackOr('/calls');
    expect(ask).toHaveBeenCalledTimes(1);

    await unmount();
    goBackOr('/calls');
    expect(router.back).toHaveBeenCalledTimes(2);
  });
});
