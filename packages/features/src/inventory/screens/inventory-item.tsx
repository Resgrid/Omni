import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { MEMBER_ACCESS_KEY, useInventoryStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useTranslation } from '@resgrid/i18n';
import type { InventoryStock } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonText, HStack, Loading, Pressable, RefreshControl, ScreenHeader, ScrollView, Text, View, VStack, ZeroState } from '@resgrid/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Package } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { type InventoryAction, InventoryActionSheet } from '../components/inventory-action-sheet';
import { contentOf } from '../lib/count';
import { assetIdentifier, isSerialized, itemName, locationName } from '../lib/member';
import { inventoryRoutes, readInventoryParam } from '../routes';

const NO_STOCKS: InventoryStock[] = [];

function ItemContent({ itemId }: { itemId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const item = useInventoryStore((state) => state.items.find((row) => row.Id === itemId));
  const stocks = useInventoryStore((state) => state.stocksByItem[itemId]) ?? NO_STOCKS;
  const locations = useInventoryStore((state) => state.locations);
  const allAssets = useInventoryStore((state) => state.assets);
  const access = useInventoryStore((state) => state.accessByUnit[MEMBER_ACCESS_KEY] ?? null);
  const loadingCatalog = useInventoryStore((state) => state.loading.items === true);
  const [action, setAction] = useState<InventoryAction | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const store = useInventoryStore.getState();

    await Promise.allSettled([store.fetchItem(itemId), store.fetchStocks({ itemId }), store.fetchMemberAccess(), store.fetchMissingCatalog(['assets', 'locations'])]);
  }, [itemId]);

  useEffect(() => {
    void load();
  }, [load]);

  const locationsById = useMemo(() => new Map(locations.map((location) => [location.Id, location])), [locations]);
  const assets = useMemo(() => allAssets.filter((asset) => asset.ItemId === itemId), [allAssets, itemId]);

  if (!item) {
    if (loadingCatalog) return <Loading />;

    return <ZeroState isError icon={Package} heading={t('inventory.member.item_missing')} onRetry={load} testID="inventory-item-missing" />;
  }

  const details = contentOf(item.Content);
  const name = itemName(item, t('inventory.unnamedItem'));
  const serialized = isSerialized(item);
  const writable = access === null || (access.Enabled && access.Migrated);
  const placeName = (locationId: string) => locationName(locationsById.get(locationId), t('inventory.unnamedLocation'));

  const refresh = async () => {
    setRefreshing(true);

    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.screen} className="bg-background-0" testID="inventory-item-screen">
      <ScreenHeader title={name} onBack={() => goBackOr(inventoryRoutes.list())} testID="inventory-item-header" />
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <VStack space="md" className="w-full max-w-3xl self-center">
          <VStack space="xs">
            <Text className="text-xl font-bold text-typography-900" accessibilityRole="header">
              {name}
            </Text>
            <Text className="text-typography-600">{[details.Code, details.UnitOfMeasure].filter(Boolean).join(' · ')}</Text>
            {item.IsControlledSubstance ? (
              <Badge action="warning" className="self-start">
                <BadgeText>{t('inventory.member.controlled_badge')}</BadgeText>
              </Badge>
            ) : null}
          </VStack>
          {access && !writable ? <Text className="text-typography-500">{access.Enabled ? t('inventory.notMigrated') : t('inventory.disabled')}</Text> : null}

          {serialized ? null : (
            <VStack space="xs" testID="inventory-item-stocks">
              <Text className="font-semibold text-typography-900">{t('inventory.member.stock_title')}</Text>
              {stocks.length === 0 ? <Text className="text-typography-500">{t('inventory.member.no_stock')}</Text> : null}
              {stocks.map((stock) => (
                <HStack key={stock.Id} space="sm" className="items-center border-b border-outline-100 py-2" testID={`inventory-item-stock-${stock.Id}`}>
                  <Pressable onPress={() => pushRoutePath(router, inventoryRoutes.location(stock.LocationId))} accessibilityRole="link" className="flex-1">
                    <Text className="text-typography-900">{placeName(stock.LocationId)}</Text>
                    <Text className="text-sm text-typography-500">{t('inventory.quantity', { quantity: stock.Quantity })}</Text>
                  </Pressable>
                  {writable && access?.CanRecordUsage !== false ? (
                    <Button
                      size="sm"
                      onPress={() =>
                        setAction({
                          kind: 'usage',
                          itemId,
                          itemName: name,
                          locationId: stock.LocationId,
                          locationName: placeName(stock.LocationId),
                          available: stock.Quantity,
                          controlled: item.IsControlledSubstance,
                          lotId: stock.LotId ?? null,
                        })
                      }
                      testID={`inventory-item-use-${stock.Id}`}
                    >
                      <ButtonText>{t('inventory.member.use')}</ButtonText>
                    </Button>
                  ) : null}
                  {writable && access?.CanIssue ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() =>
                        setAction({ kind: 'issue', itemId, itemName: name, locationId: stock.LocationId, locationName: placeName(stock.LocationId), available: stock.Quantity, controlled: item.IsControlledSubstance })
                      }
                      testID={`inventory-item-take-${stock.Id}`}
                    >
                      <ButtonText>{t('inventory.member.take')}</ButtonText>
                    </Button>
                  ) : null}
                </HStack>
              ))}
            </VStack>
          )}

          {assets.length > 0 ? (
            <VStack space="xs" testID="inventory-item-assets">
              <Text className="font-semibold text-typography-900">{t('inventory.member.assets_title')}</Text>
              {assets.map((asset) => (
                <Pressable
                  key={asset.Id}
                  onPress={() => pushRoutePath(router, inventoryRoutes.asset(asset.Id))}
                  accessibilityRole="button"
                  className="border-b border-outline-100 py-2"
                  testID={`inventory-item-asset-${asset.Id}`}
                >
                  <Text className="text-typography-900">{assetIdentifier(asset) ?? name}</Text>
                  <Text className="text-sm text-typography-500">{[t(`inventory.assetStatus.${asset.Status}`), asset.CurrentLocationId ? placeName(asset.CurrentLocationId) : null].filter(Boolean).join(' · ')}</Text>
                </Pressable>
              ))}
            </VStack>
          ) : null}
        </VStack>
      </ScrollView>
      <InventoryActionSheet action={action} onClose={() => setAction(null)} onDone={() => void useInventoryStore.getState().fetchStocks({ itemId })} />
    </View>
  );
}

/** One catalog item (`/inventory/item/[id]`): where it is stocked, Use (record usage) per location, Take where the member may issue, its assets. */
export default function InventoryItemScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const itemId = readInventoryParam(params.id);

  if (!itemId) {
    return (
      <View style={styles.screen} className="bg-background-0">
        <ScreenHeader title={t('inventory.title')} onBack={() => goBackOr(inventoryRoutes.list())} />
        <ZeroState isError icon={Package} heading={t('inventory.member.item_missing')} testID="inventory-item-invalid" />
      </View>
    );
  }

  return <ItemContent itemId={itemId} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
});
