import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

// Reanimated follows the system setting by itself; React Native's `Animated` and CSS animations set inline do not. One
// subscription for the app, so the answer is already known when a sheet opens.
let isReduced = false;
let isWatching = false;
const listeners = new Set<() => void>();

const update = (next: boolean): void => {
  if (next === isReduced) return;

  isReduced = next;
  listeners.forEach((listener) => listener());
};

const watch = (): void => {
  if (isWatching) return;

  isWatching = true;
  AccessibilityInfo.addEventListener('reduceMotionChanged', update);
  // Not every platform can answer; without an answer, animations stay on.
  AccessibilityInfo.isReduceMotionEnabled().then(update, () => undefined);
};

const subscribe = (listener: () => void): (() => void) => {
  watch();
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

/** The system's "Reduce motion" setting right now, for code that animates outside a render (a gesture handler). */
export const isReduceMotionEnabled = (): boolean => {
  watch();

  return isReduced;
};

/** Whether the system asks for less motion: skip slides, loops and pulses, and show the end state (a fade is fine). */
export const useReduceMotion = (): boolean => useSyncExternalStore(subscribe, isReduceMotionEnabled, () => false);
