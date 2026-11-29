import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { scannerRoutes } from '@resgrid/features/scanner/routes';
import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonText, HStack, useThemeColors } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import { ScanLine, Search } from 'lucide-react-native';
import React from 'react';
import { View } from 'react-native';

import { inventoryRoutes } from '../routes';

/** "Look up" and "Scan a label": the way into member inventory from either home (every app with inventory links the camera). */
export const InventoryMemberActions: React.FC = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const colors = useThemeColors();

  return (
    <HStack space="sm" className="flex-wrap" testID="inventory-member-actions">
      <Button onPress={() => pushRoutePath(router, inventoryRoutes.lookup())} className="mb-2" testID="inventory-open-lookup">
        <View>
          <Search size={18} color={colors.textInverse} />
        </View>
        <ButtonText>{t('inventory.member.lookup_title')}</ButtonText>
      </Button>
      <Button variant="outline" onPress={() => pushRoutePath(router, scannerRoutes.scan())} className="mb-2" testID="inventory-open-scan">
        <View>
          <ScanLine size={18} color={colors.primary} />
        </View>
        <ButtonText>{t('inventory.member.scan')}</ButtonText>
      </Button>
    </HStack>
  );
};
