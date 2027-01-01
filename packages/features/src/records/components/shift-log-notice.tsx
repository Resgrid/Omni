import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useShiftLogsVisibility } from '@resgrid/features/shift-logs/hooks/use-shift-logs-visibility';
import { shiftLogRoutes } from '@resgrid/features/shift-logs/routes';
import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonText, Text, View } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import React from 'react';

/** Where an open shift log is filled in: My crew's log when this app offers it, else the web. Records only shows it. */
export const ShiftLogNotice: React.FC = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const hasCrewLog = useShiftLogsVisibility() === 'visible';

  return (
    <View className="mb-4 rounded-md border border-outline-200 bg-background-50 p-3" testID="record-shift-log-notice">
      <Text size="sm" className="text-typography-700">
        {t(hasCrewLog ? 'records.shift_log_use_crew_log' : 'records.shift_log_use_web')}
      </Text>
      {hasCrewLog ? (
        <Button variant="outline" size="sm" className="mt-3 self-start" onPress={() => pushRoutePath(router, shiftLogRoutes.list())} testID="record-open-crew-log">
          <ButtonText>{t('shift_logs.title')}</ButtonText>
        </Button>
      ) : null}
    </View>
  );
};
