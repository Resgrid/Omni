import React from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { MARQUEE_GAP, marqueeDurationMs } from '../lib/marquee';
import type { DispatchMarqueeProps } from './dispatch-marquee';

/** What CSS takes and React Native's `ViewStyle` does not list. */
interface MarqueeCss {
  width: string;
  animationName: string;
  animationDuration: string;
  animationTimingFunction: string;
  animationIterationCount: string;
}

/**
 * The web marquee. react-native-web has no native animated driver, so an `Animated` loop writes styles from JavaScript
 * 60 times a second for every row, all day on a wall board. The `dispatch-marquee` keyframes (theme-tokens.css) run on
 * the compositor instead: the track holds two equal halves and moves by half its own width.
 */
const runningTrack = (contentWidth: number): ViewStyle => {
  const css: MarqueeCss = {
    width: 'max-content',
    animationName: 'dispatch-marquee',
    animationDuration: `${marqueeDurationMs(contentWidth)}ms`,
    animationTimingFunction: 'linear',
    animationIterationCount: 'infinite',
  };

  // SAFETY: CSS-only properties that react-native-web passes to the element; React Native's ViewStyle does not list them and this file is web only.
  return css as ViewStyle;
};

export const DispatchMarquee: React.FC<DispatchMarqueeProps> = ({ isRunning, contentWidth, children, repeat, testID }) => (
  <View style={StyleSheet.flatten([styles.track, isRunning ? runningTrack(contentWidth) : null])} testID={testID}>
    <View style={isRunning ? styles.half : styles.still}>{children}</View>
    {isRunning ? (
      <View style={styles.half} aria-hidden>
        {repeat}
      </View>
    ) : null}
  </View>
);

const styles = StyleSheet.create({
  track: { flexDirection: 'row', alignItems: 'center' },
  still: { flexShrink: 1, flexDirection: 'row' },
  half: { flexShrink: 0, flexDirection: 'row', paddingRight: MARQUEE_GAP },
});
