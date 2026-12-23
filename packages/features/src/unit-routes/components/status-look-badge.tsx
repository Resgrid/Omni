import { useTranslation } from '@resgrid/i18n';
import { contentOnFill, readableOnSurface, Text, tintOf, useResolvedColorScheme } from '@resgrid/ui';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import type { StatusLook } from '../lib/route-status';

/** Above the 4.5:1 of plain text, because the badge's own tint takes some of the contrast away. */
const ON_TINT_CONTRAST = 6;

/** A route, stop or plan status as a pill: a wash of its colour behind a version of it that reads in light and dark mode. */
export const StatusLookBadge: React.FC<{ look: StatusLook; testID?: string; textTestID?: string }> = ({ look, testID, textTestID }) => {
  const { t } = useTranslation();
  const scheme = useResolvedColorScheme();

  return (
    <View style={StyleSheet.flatten([styles.badge, { backgroundColor: tintOf(look.color, '26') }])} testID={testID}>
      <Text className="text-xs font-semibold" style={{ color: readableOnSurface(look.color, scheme, ON_TINT_CONTRAST) }} testID={textTestID}>
        {t(look.labelKey)}
      </Text>
    </View>
  );
};

/** A stop's number in its status colour, in black or white, whichever reads on it. */
export const StopOrderDot: React.FC<{ color: string; label: string }> = ({ color, label }) => (
  <View style={StyleSheet.flatten([styles.order, { backgroundColor: color }])}>
    <Text className="text-xs font-bold" style={{ color: contentOnFill(color) }}>
      {label}
    </Text>
  </View>
);

const styles = StyleSheet.create({
  badge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  order: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
