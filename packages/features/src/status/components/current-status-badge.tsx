import { useTranslation } from '@resgrid/i18n';
import { builtInName } from '@resgrid/i18n/built-in-names';
import { HStack, Text, View } from '@resgrid/ui';
import { CloudOff } from 'lucide-react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { readableColors } from '../lib/readable-colors';

export interface CurrentStatusBadgeProps {
  /** The status (or staffing) name as the API sent it; a built-in one shows in the app's language. */
  text: string | null | undefined;
  /** The department's colour for it. */
  color?: string | null;
  /** The name of a newer status queued on the device; shown instead of `text` until it syncs. */
  pendingText?: string | null;
  /** A newer write is queued on the device (marker only, when its name is not at hand). */
  isPending?: boolean;
  size?: 'sm' | 'md';
  testID?: string;
}

/**
 * The current status (or staffing) of a unit or person: the department's colour and name, and a "pending sync"
 * marker while a newer status waits in the outbox. Only the department's own wording shows: an availability word read from
 * the BaseType beside it ("Standing By" + "Available") looked like a second, conflicting status.
 */
export const CurrentStatusBadge: React.FC<CurrentStatusBadgeProps> = ({ text, color, pendingText, isPending = false, size = 'md', testID = 'current-status-badge' }) => {
  const { t } = useTranslation();
  const display = builtInName(pendingText || text) || t('common.unknown');
  const { backgroundColor, textColor } = readableColors(color, '#9ca3af');
  const showPending = isPending || !!pendingText;

  return (
    <HStack space="xs" className="flex-wrap items-center" testID={testID} accessibilityLabel={showPending ? `${display}, ${t('status.pending_sync')}` : display}>
      <View style={StyleSheet.flatten([styles.chip, size === 'sm' ? styles.chipSm : null, { backgroundColor }])}>
        <Text style={{ color: textColor }} className={size === 'sm' ? 'text-xs font-semibold' : 'text-sm font-semibold'} numberOfLines={1}>
          {display}
        </Text>
      </View>
      {showPending ? (
        <HStack space="xs" className="items-center" testID={`${testID}-pending`}>
          <CloudOff size={12} color="#d97706" />
          <Text className="text-xs text-warning-700">{t('status.pending_sync')}</Text>
        </HStack>
      ) : null}
    </HStack>
  );
};

const styles = StyleSheet.create({
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  chipSm: { paddingHorizontal: 8, paddingVertical: 2 },
});
