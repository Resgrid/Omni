import { useNetInfo } from '@react-native-community/netinfo';
import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { useTranslation } from '@resgrid/i18n';
import { isNetInfoOnline } from '@resgrid/offline';
import { HStack, Text, useThemeColors } from '@resgrid/ui';
import { WifiOff } from 'lucide-react-native';
import React from 'react';
import { View } from 'react-native';

export interface RosterStaleBannerProps {
  /** When the roster on screen was read (epoch ms); nothing shows without one. */
  readAt: number | null | undefined;
  /** The last read of this roster failed (the screen shows the copy it kept). */
  failed: boolean;
  zoneId: string | null | undefined;
  testID?: string;
}

const READ_TIME: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };

/**
 * "Offline — showing the roster read 07:42" above a roster kept from an earlier read (SF-34): shown while the device is offline or the
 * last read failed, so a stale roster never passes for a current one. Nothing while online and current.
 */
export const RosterStaleBanner: React.FC<RosterStaleBannerProps> = ({ readAt, failed, zoneId, testID = 'roster-stale-banner' }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const online = isNetInfoOnline(useNetInfo());

  if (!readAt || (online && !failed)) return null;

  const time = formatUtcInDepartmentTime(new Date(readAt).toISOString(), zoneId, READ_TIME, i18n.language);

  return (
    <View className="mb-3 rounded-lg border border-warning-300 bg-warning-50 px-3 py-2" accessibilityRole="alert" testID={testID}>
      <HStack className="items-center">
        <View className="mr-2">
          <WifiOff size={16} color={colors.warning} />
        </View>
        <Text size="sm" className="flex-1 text-warning-800">
          {t('shift_roster.stale', { time })}
        </Text>
      </HStack>
    </View>
  );
};
