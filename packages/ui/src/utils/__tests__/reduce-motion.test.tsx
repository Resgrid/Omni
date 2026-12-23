import { act, render, renderHook } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo, Animated, Text } from 'react-native';

import { CustomBottomSheet } from '../../bottom-sheet';
import { isReduceMotionEnabled, useReduceMotion } from '../reduce-motion';

// One subscription serves the whole app and lasts as long as it runs, so it is caught before anything is rendered.
const subscribed = jest.spyOn(AccessibilityInfo, 'addEventListener');
let setReduced: (isReduced: boolean) => void = () => undefined;

beforeAll(async () => {
  await renderHook(() => useReduceMotion());
  const listener: unknown = subscribed.mock.calls.find(([event]) => String(event) === 'reduceMotionChanged')?.[1];
  // SAFETY: React Native calls a `reduceMotionChanged` listener with the setting's new value.
  setReduced = listener as typeof setReduced;
});

afterEach(async () => {
  await act(() => setReduced(false));
});

describe('reduced motion', () => {
  it('follows the system setting, also outside a render', async () => {
    const { result } = await renderHook(() => useReduceMotion());
    expect(result.current).toBe(false);

    await act(() => setReduced(true));

    expect(result.current).toBe(true);
    expect(isReduceMotionEnabled()).toBe(true);
  });

  it('opens a sheet in place under a backdrop that still fades', async () => {
    await act(() => setReduced(true));
    const timing = jest.spyOn(Animated, 'timing');

    await render(
      <CustomBottomSheet isOpen onClose={jest.fn()}>
        <Text>Sheet body</Text>
      </CustomBottomSheet>
    );

    expect(timing.mock.calls.slice(0, 2).map(([, config]) => (config.duration ?? 0) > 0)).toEqual([false, true]);
    timing.mockRestore();
  });
});
