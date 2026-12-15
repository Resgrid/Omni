import { RefreshControl, ScrollView, usePullToRefresh } from '@resgrid/ui';
import React from 'react';
import { StyleSheet } from 'react-native';

export interface TimecardScrollProps {
  onRefresh: () => Promise<void>;
  children: React.ReactNode;
  testID: string;
}

/** A time and pay tab's scrolling body with pull to refresh. */
export const TimecardScroll: React.FC<TimecardScrollProps> = ({ onRefresh, children, testID }) => {
  const pull = usePullToRefresh(onRefresh);

  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />} testID={testID}>
      {children}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1 },
});
