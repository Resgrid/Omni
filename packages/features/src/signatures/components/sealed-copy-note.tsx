import { useTranslation } from '@resgrid/i18n';
import { HStack, Text, useThemeColors, View, VStack } from '@resgrid/ui';
import { FileCheck } from 'lucide-react-native';
import React from 'react';

export interface SealedCopyNoteProps {
  testID?: string;
}

/**
 * Where the sealed PDF copy is and how to check its seal: the copy opens on the Resgrid website (no v4 download), some PDF readers show
 * the seal's signer as not verified, and the check is the Resgrid trust page (`/verify/seal` on the department's Resgrid website).
 */
export const SealedCopyNote: React.FC<SealedCopyNoteProps> = ({ testID = 'signatures-sealed-note' }) => {
  const { t } = useTranslation();
  const colors = useThemeColors();

  return (
    <HStack space="sm" className="mb-3 rounded-xl border border-outline-200 bg-background-0 p-3" testID={testID}>
      <View>
        <FileCheck size={18} color={colors.icon} />
      </View>
      <VStack className="flex-1" space="xs">
        <Text size="sm" className="font-semibold text-typography-900">
          {t('signatures.sealed.title')}
        </Text>
        <Text size="sm" className="text-typography-700">
          {t('signatures.sealed.where')}
        </Text>
        <Text size="sm" className="text-typography-600">
          {t('signatures.sealed.verify', { path: '/verify/seal' })}
        </Text>
      </VStack>
    </HStack>
  );
};
