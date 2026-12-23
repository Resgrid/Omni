import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useInventoryStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { scannerRoutes } from '@resgrid/features/scanner/routes';
import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonText, HStack, Input, InputField, KeyboardAwareScrollView, Loading, Pressable, RefreshControl, ScreenHeader, Text, useThemeColors, View, VStack } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import { Box, MapPin, Package, ScanLine } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { inventoryErrorKey } from '../lib/count';
import { type InventoryLookupResult, searchInventory } from '../lib/member';
import { inventoryRoutes } from '../routes';

const ICONS = { item: Package, asset: Box, location: MapPin } as const;

/**
 * Look up equipment (Industrial ERT G5 M4): search what the member may see — catalog items by name, code or barcode, assets by
 * serial, tag or barcode, locations by name — or scan a label. The catalog is kept on the device, so look-up works offline;
 * recording usage, taking and returning need the server.
 */
export default function InventoryLookupScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const colors = useThemeColors();
  const items = useInventoryStore((state) => state.items);
  const assets = useInventoryStore((state) => state.assets);
  const locations = useInventoryStore((state) => state.locations);
  const loading = useInventoryStore((state) => state.loading.items === true && state.items.length === 0);
  const error = useInventoryStore((state) => state.errors.items ?? state.errors.locations ?? null);
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    await useInventoryStore.getState().fetchCatalog({ bypassCache: true });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const results = useMemo(
    () => searchInventory(query, { items, assets, locations }, { item: t('inventory.unnamedItem'), asset: t('inventory.unnamedItem'), location: t('inventory.unnamedLocation') }),
    [assets, items, locations, query, t]
  );

  const open = (result: InventoryLookupResult) =>
    pushRoutePath(router, result.kind === 'item' ? inventoryRoutes.item(result.id) : result.kind === 'asset' ? inventoryRoutes.asset(result.id) : inventoryRoutes.location(result.id));

  const refresh = async () => {
    setRefreshing(true);

    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.screen} className="bg-background-0" testID="inventory-lookup-screen">
      <ScreenHeader title={t('inventory.member.lookup_title')} onBack={() => goBackOr(inventoryRoutes.list())} testID="inventory-lookup-header" />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <VStack space="md" className="w-full max-w-3xl self-center">
          <HStack space="sm" className="items-center">
            <Input className="flex-1">
              <InputField
                value={query}
                onChangeText={setQuery}
                placeholder={t('inventory.member.search_placeholder')}
                accessibilityLabel={t('inventory.member.search_placeholder')}
                autoCorrect={false}
                testID="inventory-lookup-search"
              />
            </Input>
            <Button variant="outline" onPress={() => pushRoutePath(router, scannerRoutes.scan())} accessibilityLabel={t('scanner.title')} testID="inventory-lookup-scan">
              <View>
                <ScanLine size={18} color={colors.primary} />
              </View>
              <ButtonText>{t('inventory.member.scan')}</ButtonText>
            </Button>
          </HStack>
          {error && items.length === 0 ? (
            <Text accessibilityRole="alert" className="text-error-600" testID="inventory-lookup-error">
              {t(inventoryErrorKey(error), { defaultValue: t('inventory.errors.retry') })}
            </Text>
          ) : null}
          {loading ? <Loading /> : null}
          {query.trim() === '' ? <Text className="text-typography-500">{t('inventory.member.search_hint')}</Text> : null}
          {query.trim() !== '' && results.length === 0 && !loading ? (
            <Text className="text-typography-500" testID="inventory-lookup-none">
              {t('inventory.member.no_results')}
            </Text>
          ) : null}
          {results.map((result) => {
            const Icon = ICONS[result.kind];

            return (
              <Pressable
                key={`${result.kind}:${result.id}`}
                onPress={() => open(result)}
                accessibilityRole="button"
                className="flex-row items-center rounded-lg border border-outline-200 p-3"
                testID={`inventory-lookup-${result.kind}-${result.id}`}
              >
                <View>
                  <Icon size={20} color={colors.textMuted} />
                </View>
                <VStack className="ml-3 flex-1">
                  <Text className="text-typography-900">{result.title}</Text>
                  <Text className="text-sm text-typography-500">{[t(`inventory.member.kind_${result.kind}`), result.subtitle].filter(Boolean).join(' · ')}</Text>
                </VStack>
              </Pressable>
            );
          })}
        </VStack>
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
});
