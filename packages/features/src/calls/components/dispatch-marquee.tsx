import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { MARQUEE_GAP, marqueeDurationMs } from '../lib/marquee';

export interface DispatchMarqueeProps {
  /** Scrolls while true; false shows `children` alone, still. */
  isRunning: boolean;
  /** Measured width of `children`. */
  contentWidth: number;
  children: React.ReactNode;
  /** The copy that follows the content round, so the loop has no gap. */
  repeat: React.ReactNode;
  testID?: string;
}

/** Endless scroll of a row too wide for its viewport, on the native animation thread (web: CSS, see the `.web` file). */
export const DispatchMarquee: React.FC<DispatchMarqueeProps> = ({ isRunning, contentWidth, children, repeat, testID }) => {
  const translateX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    translateX.setValue(0);

    if (!isRunning) return undefined;
    const loop = Animated.loop(Animated.timing(translateX, { toValue: -(contentWidth + MARQUEE_GAP), duration: marqueeDurationMs(contentWidth), easing: Easing.linear, useNativeDriver: true }));

    loop.start();

    return () => loop.stop();
  }, [contentWidth, isRunning, translateX]);

  return (
    <Animated.View style={StyleSheet.flatten([styles.track, { transform: [{ translateX }] }])} testID={testID}>
      {children}
      {isRunning ? (
        <View style={styles.repeat} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {repeat}
        </View>
      ) : null}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  track: { flexDirection: 'row', alignItems: 'center' },
  repeat: { flexShrink: 0, marginLeft: MARQUEE_GAP },
});
