import { ScrollView } from '@resgrid/ui';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, StyleProp, ViewStyle } from 'react-native';

import { AUTO_SCROLL_START, autoScrollPace, type AutoScrollSpeed, holdAfterUserScroll, stepAutoScroll } from '../../lib/auto-scroll';

export interface AutoScrollOptions {
  enabled: boolean;
  speed: AutoScrollSpeed;
  /** How long the content is on screen; everything is shown once within it where that stays readable. */
  availableMs: number;
}

export interface AutoScrollViewProps {
  autoScroll: AutoScrollOptions;
  /** What is shown (the call id): another one starts at the top again. */
  contentKey: string;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  testID?: string;
}

/** Less overflow than this is rounding or padding, not hidden text. */
const MIN_OVERFLOW = 4;

/** A scroll event this far from where the text was put is someone scrolling (native events arrive a frame or two late). */
const USER_SCROLL_DISTANCE = 24;

/** Late events from before a jump to the top are ignored for this long. */
const JUMP_SETTLE_MS = 500;

/**
 * A scroller that reads itself out on a wall screen: content taller than the view moves up slowly and starts again at
 * the end (`lib/auto-scroll`). Scrolling by hand holds it for a while. It moves even when the device asks for reduced
 * motion: nobody is at the board to scroll it, text would stay unread, and Settings → Call alerts turns it off.
 */
export const AutoScrollView: React.FC<AutoScrollViewProps> = ({ autoScroll, contentKey, style, contentContainerStyle, children, testID }) => {
  const { enabled, speed, availableMs } = autoScroll;
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const motion = useRef(AUTO_SCROLL_START);
  const jumpedAt = useRef(0);
  const [viewHeight, setViewHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const overflow = viewHeight > 0 ? contentHeight - viewHeight : 0;
  const running = enabled && overflow > MIN_OVERFLOW;

  const moveTo = useCallback((offset: number) => scrollRef.current?.scrollTo({ y: offset, animated: false }), []);

  useEffect(() => {
    motion.current = AUTO_SCROLL_START;
    jumpedAt.current = Date.now();
    moveTo(0);
  }, [contentKey, moveTo]);

  useEffect(() => {
    if (!running) return undefined;
    const pace = autoScrollPace(overflow, speed, availableMs);
    let last = Date.now();
    let frame = 0;

    const tick = () => {
      const now = Date.now();
      const before = motion.current.offset;

      motion.current = stepAutoScroll(motion.current, now - last, overflow, pace);
      last = now;

      if (motion.current.offset !== before) {
        if (motion.current.offset < before) jumpedAt.current = now;
        moveTo(motion.current.offset);
      }

      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(frame);
  }, [availableMs, moveTo, overflow, running, speed]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offset = event.nativeEvent.contentOffset.y;
    const distance = Math.abs(offset - motion.current.offset);

    if (motion.current.userHoldMs > 0) {
      if (distance >= 1) motion.current = holdAfterUserScroll(offset);
    } else if (distance > USER_SCROLL_DISTANCE && Date.now() - jumpedAt.current > JUMP_SETTLE_MS) {
      motion.current = holdAfterUserScroll(offset);
    }
  };

  const onScrollBeginDrag = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    motion.current = holdAfterUserScroll(event.nativeEvent.contentOffset.y);
  };

  return (
    <ScrollView
      ref={scrollRef}
      style={style}
      contentContainerStyle={contentContainerStyle}
      onLayout={(event: LayoutChangeEvent) => setViewHeight(event.nativeEvent.layout.height)}
      onContentSizeChange={(_width: number, height: number) => setContentHeight(height)}
      onScroll={enabled ? onScroll : undefined}
      onScrollBeginDrag={enabled ? onScrollBeginDrag : undefined}
      scrollEventThrottle={50}
      testID={testID}
    >
      {children}
    </ScrollView>
  );
};
