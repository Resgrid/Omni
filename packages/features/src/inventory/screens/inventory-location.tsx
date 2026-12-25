import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { MEMBER_ACCESS_KEY, useInventoryStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useTranslation } from '@resgrid/i18n';
import type { InventoryStock } from '@resgrid/models';
import { Button, ButtonText, HStack, Loading, Pressable, RefreshControl, ScreenHeader, ScrollView, Text, View, VStack, ZeroState } from '@resgrid/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MapPin } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { type InventoryAction, InventoryActionSheet } from '../components/inventory-action-sheet';
import { assetIdentifier, itemName, locationName } from '../lib/member';
import { inventoryRoutes, readInventoryParam } from '../routes';

const NO_STOCKS: InventoryStock[] = [];

function LocationContent({ locationId }: { locationId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const location = useInventoryStore((state) => state.locations.find((row) => row.Id === locationId));
  const stocks = useInventoryStore((state) => state.stocksByLocation[locationId]) ?? NO_STOCKS;
  const items = useInventoryStore((state) => state.items);
  const allAssets = useInventoryStore((state) => state.assets);
  const access = useInventoryStore((state) => state.accessByUnit[MEMBER_ACCESS_KEY] ?? null);
  const loadingLocation = useInventoryStore((state) => state.loading.locations === true);
  const [action, setAction] = useState<InventoryAction | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const store = useInventoryStore.getState();

    await Promise.allSettled([store.fetchLocation(locationId), store.fetchStocks({ locationId }), store.fetchMemberAccess(), store.fetchMissingCatalog(['items', 'assets'])]);
  }, [locationId]);

  useEffect(() => {
    void load();
  }, [load]);

  const itemsById = useMemo(() => new Map(items.map((item) => [item.Id, item])), [items]);
  const assets = useMemo(() => allAssets.filter((asset) => asset.CurrentLocationId === locationId), [allAssets, locationId]);

  if (!location) {
    if (loadingLocation) return <Loading />;

    return <ZeroState isError icon={MapPin} heading={t('inventory.member.location_missing')} onRetry={load} testID="inventory-location-missing" />;
  }

  const name = locationName(location, t('inventory.unnamedLocation'));
  const writable = access === null || (access.Enabled && access.Migrated);

  const refresh = async () => {
    setRefreshing(true);

    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.screen} className="bg-background-0" testID="inventory-location-screen">
      <ScreenHeader title={name} onBack={() => goBackOr(inventoryRoutes.list())} testID="inventory-location-header" />
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <VStack space="md" className="w-full max-w-3xl self-center">
          <VStack space="xs">
            <Text className="text-xl font-bold text-typography-900" accessibilityRole="header">
              {name}
            </Text>
            <Text className="text-typography-600">{t(`inventory.member.location_type_${[0, 1, 2, 3, 4, 5].includes(location.LocationType) ? location.LocationType : 0}`)}</Text>
          </VStack>
          {access && !writable ? <Text className="text-typography-500">{access.Enabled ? t('inventory.notMigrated') : t('inventory.disabled')}</Text> : null}

          <VStack space="xs" testID="inventory-location-stocks">
            <Text className="font-semibold text-typography-900">{t('inventory.member.stock_here')}</Text>
            {stocks.length === 0 ? <Text className="text-typography-500">{t('inventory.empty')}</Text> : null}
            {stocks.map((stock) => {
              const item = itemsById.get(stock.ItemId);
              const label = itemName(item, t('inventory.unnamedItem'));

              return (
                <HStack key={stock.Id} space="sm" className="items-center border-b border-outline-100 py-2" testID={`inventory-location-stock-${stock.Id}`}>
                  <Pressable onPress={() => pushRoutePath(router, inventoryRoutes.item(stock.ItemId))} accessibilityRole="link" className="flex-1">
                    <Text className="text-typography-900">{label}</Text>
                    <Text className="text-sm text-typography-500">{t('inventory.quantity', { quantity: stock.Quantity })}</Text>
                  </Pressable>
                  {writable && access?.CanRecordUsage !== false ? (
                    <Button
                      size="sm"
                      onPress={() =>
                        setAction({ kind: 'usage', itemId: stock.ItemId, itemName: label, locationId, locationName: name, available: stock.Quantity, controlled: item?.IsControlledSubstance, lotId: stock.LotId ?? null })
                      }
                      testID={`inventory-location-use-${stock.Id}`}
                    >
                      <ButtonText>{t('inventory.member.use')}</ButtonText>
                    </Button>
                  ) : null}
                </HStack>
              );
            })}
          </VStack>

          {assets.length > 0 ? (
            <VStack space="xs" testID="inventory-location-assets">
              <Text className="font-semibold text-typography-900">{t('inventory.member.assets_title')}</Text>
              {assets.map((asset) => (
                <Pressable
                  key={asset.Id}
                  onPress={() => pushRoutePath(router, inventoryRoutes.asset(asset.Id))}
                  accessibilityRole="button"
                  className="border-b border-outline-100 py-2"
                  testID={`inventory-location-asset-${asset.Id}`}
                >
                  <Text className="text-typography-900">{itemName(itemsById.get(asset.ItemId), t('inventory.unnamedItem'))}</Text>
                  <Text className="text-sm text-typography-500">{[assetIdentifier(asset), t(`inventory.assetStatus.${asset.Status}`)].filter(Boolean).join(' · ')}</Text>
                </Pressable>
              ))}
            </VStack>
          ) : null}
        </VStack>
      </ScrollView>
      <InventoryActionSheet action={action} onClose={() => setAction(null)} onDone={() => void useInventoryStore.getState().fetchStocks({ locationId })} />
    </View>
  );
}

/** One inventory location (`/inventory/location/[id]`, also from a scanned label): what is stocked there, with Use (record usage), and its assets. */
export default function InventoryLocationScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const locationId = readInventoryParam(params.id);

  if (!locationId) {
    return (
      <View style={styles.screen} className="bg-background-0">
        <ScreenHeader title={t('inventory.title')} onBack={() => goBackOr(inventoryRoutes.list())} />
        <ZeroState isError icon={MapPin} heading={t('inventory.member.location_missing')} testID="inventory-location-invalid" />
      </View>
    );
  }

  return <LocationContent locationId={locationId} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
});
