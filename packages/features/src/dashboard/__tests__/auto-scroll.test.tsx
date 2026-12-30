import './test-setup';

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import { type AutoScrollOptions, AutoScrollView } from '../components/call-alerts/auto-scroll-view';
import { AUTO_SCROLL_HOLD_MS, AUTO_SCROLL_START, type AutoScrollMotion, type AutoScrollPace, autoScrollPace, holdAfterUserScroll, MAX_PIXELS_PER_SECOND, stepAutoScroll, USER_SCROLL_HOLD_MS } from '../lib/auto-scroll';

const mockScrollTo = jest.fn();

jest.mock('@resgrid/ui', () => {
  const mockReact = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');

  return {
    ScrollView: ({ ref, ...props }: { ref: React.Ref<object> }) => {
      mockReact.useImperativeHandle(ref, () => ({ scrollTo: mockScrollTo }));

      return mockReact.createElement(View, props);
    },
  };
});

const FIVE_MINUTES = 5 * 60_000;

const run = (motion: AutoScrollMotion, ms: number, overflow: number, pace: AutoScrollPace): AutoScrollMotion => {
  let current = motion;

  for (let at = 0; at < ms; at += 10) current = stepAutoScroll(current, 10, overflow, pace);

  return current;
};

describe('the pace', () => {
  it('keeps the chosen speed while everything fits in the time the call is up', () => {
    expect(autoScrollPace(600, 'slow', FIVE_MINUTES)).toEqual({ pixelsPerSecond: 15, holdMs: AUTO_SCROLL_HOLD_MS });
    expect(autoScrollPace(600, 'fast', FIVE_MINUTES).pixelsPerSecond).toBeGreaterThan(autoScrollPace(600, 'normal', FIVE_MINUTES).pixelsPerSecond);
  });

  it('speeds up so the end is reached before the call goes', () => {
    const pace = autoScrollPace(900, 'slow', 20_000);

    expect(pace.pixelsPerSecond).toBeGreaterThan(15);
    expect(run(AUTO_SCROLL_START, 20_000 - pace.holdMs, 900, pace).offset).toBe(900);
  });

  it('never goes faster than can be read, and holds less in a short turn', () => {
    expect(autoScrollPace(100_000, 'slow', 5_000)).toEqual({ pixelsPerSecond: MAX_PIXELS_PER_SECOND, holdMs: 750 });
  });
});

describe('the motion', () => {
  const pace: AutoScrollPace = { pixelsPerSecond: 100, holdMs: 1_000 };

  it('holds at the top, moves to the end, holds there and starts again', () => {
    expect(run(AUTO_SCROLL_START, 900, 200, pace).offset).toBe(0);
    const moving = run(AUTO_SCROLL_START, 2_000, 200, pace);

    expect(moving.offset).toBeGreaterThan(90);
    expect(moving.offset).toBeLessThan(110);
    const end = run(moving, 1_100, 200, pace);

    expect(end.offset).toBe(200);
    expect(run(end, 1_100, 200, pace).offset).toBeLessThan(20);
  });

  it('stays where someone scrolled to, then carries on from there', () => {
    const held = run(holdAfterUserScroll(50), USER_SCROLL_HOLD_MS, 200, pace);

    expect(held.offset).toBe(50);
    expect(run(held, 500, 200, pace).offset).toBeCloseTo(100);
  });

  it('does not leap after a timer slept', () => {
    expect(stepAutoScroll({ offset: 10, heldMs: 0, userHoldMs: 0 }, 60_000, 200, pace).offset).toBe(35);
  });
});

describe('AutoScrollView', () => {
  const ON: AutoScrollOptions = { enabled: true, speed: 'normal', availableMs: FIVE_MINUTES };

  const view = (autoScroll: AutoScrollOptions, contentKey = '1') => (
    <AutoScrollView autoScroll={autoScroll} contentKey={contentKey} testID="scroller">
      <Text>text</Text>
    </AutoScrollView>
  );

  const measure = async (contentHeight: number) => {
    await fireEvent(screen.getByTestId('scroller'), 'layout', { nativeEvent: { layout: { height: 400 } } });
    await fireEvent(screen.getByTestId('scroller'), 'contentSizeChange', 300, contentHeight);
    mockScrollTo.mockClear();
  };

  const advance = (ms: number) =>
    act(async () => {
      jest.advanceTimersByTime(ms);
    });

  const lastOffset = (): number => mockScrollTo.mock.lastCall?.[0].y;

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    mockScrollTo.mockClear();
  });

  afterEach(() => jest.useRealTimers());

  it('scrolls content taller than the view, and starts another call at the top', async () => {
    await render(view(ON));
    await measure(1_000);
    await advance(2_500);
    expect(mockScrollTo).not.toHaveBeenCalled();
    await advance(2_500);
    expect(lastOffset()).toBeGreaterThan(50);
    expect(lastOffset()).toBeLessThan(70);

    await screen.rerender(view(ON, '2'));
    expect(lastOffset()).toBe(0);
  });

  it('stays still when everything fits or it is turned off', async () => {
    await render(view(ON));
    await measure(400);
    await advance(10_000);
    expect(mockScrollTo).not.toHaveBeenCalled();

    await screen.rerender(view({ ...ON, enabled: false }));
    await measure(1_000);
    await advance(10_000);
    expect(mockScrollTo).not.toHaveBeenCalled();
  });

  it('waits after someone scrolls, but not for the events of its own scrolling', async () => {
    await render(view(ON));
    await measure(1_000);
    await advance(5_000);
    await fireEvent(screen.getByTestId('scroller'), 'scroll', { nativeEvent: { contentOffset: { y: lastOffset() - 3 } } });
    mockScrollTo.mockClear();
    await advance(500);
    expect(mockScrollTo).toHaveBeenCalled();

    await fireEvent(screen.getByTestId('scroller'), 'scroll', { nativeEvent: { contentOffset: { y: 300 } } });
    mockScrollTo.mockClear();
    await advance(USER_SCROLL_HOLD_MS - 500);
    expect(mockScrollTo).not.toHaveBeenCalled();
    await advance(1_500);
    expect(lastOffset()).toBeGreaterThan(300);
  });
});
