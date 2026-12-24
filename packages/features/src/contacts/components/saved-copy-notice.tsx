import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonText, HStack, Text } from '@resgrid/ui';
import React from 'react';

/** Above details read from this device after the server could not be asked: they may be out of date. */
export const SavedCopyNotice: React.FC<{ onRetry: () => Promise<void>; testID: string }> = ({ onRetry, testID }) => {
  const { t } = useTranslation();

  return (
    <HStack space="sm" className="items-center rounded-lg bg-warning-50 p-2" testID={testID}>
      <Text className="flex-1 text-sm text-warning-700">{t('contacts.saved_copy')}</Text>
      <Button variant="outline" action="secondary" onPress={() => void onRetry()} testID={`${testID}-retry`}>
        <ButtonText>{t('common.retry')}</ButtonText>
      </Button>
    </HStack>
  );
};
