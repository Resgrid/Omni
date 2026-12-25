import type { DispatchedEventResultData } from '@resgrid/models';
import { Text, TypeIcon, useReduceMotion } from '@resgrid/ui';
import React, { useMemo, useState } from 'react';
import { StyleSheet, type TextStyle, View, type ViewStyle } from 'react-native';

import { dispatchKey, getDispatchTypeStyle, getUniqueDispatches, isUnitDispatchType } from '../lib/call-dispatch';
import { DispatchMarquee } from './dispatch-marquee';

export interface DispatchTickerProps {
  dispatches: readonly DispatchedEventResultData[];
  /** Scroll badges that do not fit (Responder ticker). Off: they wrap/clip in place (compact rows, reduced motion). */
  animate?: boolean;
  /** Larger badges for wall boards. */
  large?: boolean;
  /**
   * Sizes the badges to a table row's text (BigBoard's call lists): tight padding so the row stays one line tall.
   * Overrides `large`.
   */
  fontSize?: number;
  testID?: string;
}

interface RowSizedBadge {
  badge: ViewStyle;
  type: TextStyle;
  name: TextStyle;
  icon: number;
}

/** Badge sizes that follow a row's font size (name a point under the row text, type letter smaller still). */
const rowSizedBadge = (fontSize: number): RowSizedBadge => ({
  badge: { borderRadius: Math.round(fontSize * 0.7), maxWidth: fontSize * 14, minHeight: 0, paddingHorizontal: 4, paddingVertical: 1, marginRight: 4 },
  type: { fontSize: Math.max(7, fontSize - 3) },
  name: { fontSize: Math.max(8, fontSize - 1) },
  icon: Math.max(10, fontSize),
});

/**
 * Who the call went to, as P/U/G/R badges (Responder dispatch ticker). Scrolls like a marquee only when the badges
 * overflow (`DispatchMarquee`).
 */
export const DispatchTicker: React.FC<DispatchTickerProps> = ({ dispatches, animate = true, large = false, fontSize, testID = 'dispatch-ticker' }) => {
  const unique = useMemo(() => getUniqueDispatches(dispatches), [dispatches]);
  const sized = useMemo(() => (fontSize === undefined ? null : rowSizedBadge(fontSize)), [fontSize]);
  const [containerWidth, setContainerWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  // Reduced motion: badges that do not fit wrap onto more lines instead of scrolling; a table row's stay on its one line.
  const isStill = useReduceMotion();
  const wraps = animate && isStill && sized === null;
  const overflowing = animate && !isStill && containerWidth > 0 && contentWidth > containerWidth;

  if (unique.length === 0) return null;

  const renderBadges = (suffix: string) =>
    unique.map((dispatch) => {
      const style = getDispatchTypeStyle(dispatch.Type);

      return (
        <View
          key={`${dispatchKey(dispatch)}-${suffix}`}
          style={StyleSheet.flatten([styles.badge, large ? styles.badgeLarge : null, sized ? sized.badge : null, { backgroundColor: style.backgroundColor }])}
          accessible
          accessibilityLabel={`${style.label} ${dispatch.Name}`}
        >
          <Text style={StyleSheet.flatten([styles.badgeType, large ? styles.badgeTypeLarge : null, sized ? sized.type : null, { color: style.textColor }])}>{style.label}</Text>
          {isUnitDispatchType(dispatch.Type) ? (
            <View style={styles.icon}>
              <TypeIcon iconUrl={dispatch.TypeIconUrl} mapIcon={dispatch.TypeMapIcon} size={sized ? sized.icon : large ? 18 : 14} />
            </View>
          ) : null}
          <Text style={StyleSheet.flatten([styles.badgeName, large ? styles.badgeNameLarge : null, sized ? sized.name : null, { color: style.textColor }])} numberOfLines={1}>
            {dispatch.Name}
          </Text>
        </View>
      );
    });

  return (
    <View style={styles.viewport} onLayout={(event) => setContainerWidth(event.nativeEvent.layout.width)} testID={testID}>
      <DispatchMarquee
        isRunning={overflowing}
        contentWidth={contentWidth}
        repeat={<View style={StyleSheet.flatten([styles.content, sized ? styles.contentTight : null])}>{renderBadges('b')}</View>}
        testID={`${testID}-track`}
      >
        <View
          style={StyleSheet.flatten([styles.content, sized ? styles.contentTight : null, wraps ? styles.contentWrapped : null])}
          onLayout={(event) => setContentWidth(event.nativeEvent.layout.width)}
          testID={`${testID}-primary`}
        >
          {renderBadges('a')}
        </View>
      </DispatchMarquee>
    </View>
  );
};

const styles = StyleSheet.create({
  viewport: { overflow: 'hidden', width: '100%' },
  content: { flexDirection: 'row', alignItems: 'center', flexShrink: 0, paddingVertical: 2 },
  contentTight: { paddingVertical: 0 },
  contentWrapped: { flexShrink: 1, flexWrap: 'wrap', rowGap: 4 },
  badge: { flexDirection: 'row', alignItems: 'center', borderRadius: 10, maxWidth: 160, minHeight: 20, paddingHorizontal: 6, paddingVertical: 2, marginRight: 6 },
  badgeLarge: { borderRadius: 14, maxWidth: 260, minHeight: 30, paddingHorizontal: 10, marginRight: 10 },
  badgeType: { fontSize: 9, fontWeight: '700', marginRight: 3 },
  badgeTypeLarge: { fontSize: 14 },
  badgeName: { flexShrink: 1, fontSize: 10, fontWeight: '600' },
  badgeNameLarge: { fontSize: 16 },
  icon: { marginRight: 3 },
});
