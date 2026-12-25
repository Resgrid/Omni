import { useAuthStore } from '@resgrid/auth';
import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { MEMBER_ACCESS_KEY, useInventoryStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useTranslation } from '@resgrid/i18n';
import { InventoryAssetStatus } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonText, Loading, RefreshControl, ScreenHeader, ScrollView, Text, View, VStack, ZeroState } from '@resgrid/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Box } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

import { type InventoryAction, InventoryActionSheet } from '../components/inventory-action-sheet';
import { contentOf } from '../lib/count';
import { isIssuable, isOutstanding, itemName, locationName } from '../lib/member';
import { inventoryRoutes, readInventoryParam } from '../routes';

function AssetContent({ assetId }: { assetId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const userId = useAuthStore((state) => state.userId);
  const asset = useInventoryStore((state) => state.assets.find((row) => row.Id === assetId));
  const item = useInventoryStore((state) => (asset ? state.items.find((row) => row.Id === asset.ItemId) : undefined));
  const location = useInventoryStore((state) => (asset?.CurrentLocationId ? state.locations.find((row) => row.Id === asset.CurrentLocationId) : undefined));
  const locations = useInventoryStore((state) => state.locations);
  const myIssuance = useInventoryStore((state) => state.myIssuances.find((row) => row.AssetId === assetId && isOutstanding(row)));
  const access = useInventoryStore((state) => state.accessByUnit[MEMBER_ACCESS_KEY] ?? null);
  const loadingCatalog = useInventoryStore((state) => state.loading.assets === true);
  const [action, setAction] = useState<InventoryAction | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const store = useInventoryStore.getState();

    const [loaded] = await Promise.all([store.fetchAsset(assetId), store.fetchMemberAccess(), userId ? store.fetchMyIssuances(userId) : Promise.resolve(), store.fetchMissingCatalog(['items', 'locations'])]);

    const state = useInventoryStore.getState();

    // Its item and place by id when the pages read so far do not have them (a label can name any asset).
    await Promise.allSettled([
      loaded && !state.items.some((row) => row.Id === loaded.ItemId) ? state.fetchItem(loaded.ItemId) : undefined,
      loaded?.CurrentLocationId && !state.locations.some((row) => row.Id === loaded.CurrentLocationId) ? state.fetchLocation(loaded.CurrentLocationId) : undefined,
    ]);
  }, [assetId, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!asset) {
    if (loadingCatalog) return <Loading />;

    return <ZeroState isError icon={Box} heading={t('inventory.member.asset_missing')} onRetry={load} testID="inventory-asset-missing" />;
  }

  const details = contentOf(asset.Content);
  const name = itemName(item, t('inventory.unnamedItem'));
  const writable = access === null || (access.Enabled && access.Migrated);
  const where = asset.CurrentLocationId ? locationName(location, t('inventory.unnamedLocation')) : null;

  const refresh = async () => {
    setRefreshing(true);

    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.screen} className="bg-background-0" testID="inventory-asset-screen">
      <ScreenHeader title={name} onBack={() => goBackOr(inventoryRoutes.list())} testID="inventory-asset-header" />
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <VStack space="md" className="w-full max-w-3xl self-center">
          <VStack space="xs">
            <Text className="text-xl font-bold text-typography-900" accessibilityRole="header">
              {name}
            </Text>
            <Badge action={asset.Status === InventoryAssetStatus.InService ? 'success' : asset.Status === InventoryAssetStatus.Issued ? 'info' : 'warning'} className="self-start" testID="inventory-asset-status">
              <BadgeText>{t(`inventory.assetStatus.${asset.Status}`)}</BadgeText>
            </Badge>
          </VStack>
          <VStack space="xs">
            {details.SerialNumber ? <Text className="text-typography-700">{t('inventory.serial', { serial: details.SerialNumber })}</Text> : null}
            {details.AssetTag ? <Text className="text-typography-700">{t('inventory.member.asset_tag', { tag: details.AssetTag })}</Text> : null}
            {where ? <Text className="text-typography-700">{t('inventory.member.at_location', { name: where })}</Text> : null}
            {asset.ExpiresOn ? (
              // A calendar day kept as midnight UTC: in the department's zone it would read a day early west of Greenwich.
              <Text className="text-typography-700">{t('inventory.member.expires', { date: formatUtcInDepartmentTime(asset.ExpiresOn, 'UTC', { year: 'numeric', month: 'short', day: 'numeric' }) })}</Text>
            ) : null}
          </VStack>
          {access && !writable ? <Text className="text-typography-500">{access.Enabled ? t('inventory.notMigrated') : t('inventory.disabled')}</Text> : null}
          {item ? (
            <Button variant="outline" onPress={() => pushRoutePath(router, inventoryRoutes.item(item.Id))} testID="inventory-asset-item">
              <ButtonText>{t('inventory.member.open_item')}</ButtonText>
            </Button>
          ) : null}
          {myIssuance && writable ? (
            <Button onPress={() => setAction({ kind: 'return', issuance: myIssuance, itemName: name })} testID="inventory-asset-return">
              <ButtonText>{t('inventory.member.return_submit')}</ButtonText>
            </Button>
          ) : null}
          {!myIssuance && writable && access?.CanIssue && isIssuable(asset) && asset.CurrentLocationId ? (
            <Button
              onPress={() =>
                setAction({
                  kind: 'issue',
                  itemId: asset.ItemId,
                  itemName: name,
                  locationId: asset.CurrentLocationId ?? '',
                  locationName: where ?? '',
                  available: 1,
                  assetId: asset.Id,
                  controlled: item?.IsControlledSubstance,
                })
              }
              testID="inventory-asset-take"
            >
              <ButtonText>{t('inventory.member.take')}</ButtonText>
            </Button>
          ) : null}
        </VStack>
      </ScrollView>
      <InventoryActionSheet action={action} locations={locations} onClose={() => setAction(null)} onDone={() => void load()} />
    </View>
  );
}

/** One serialized asset (`/inventory/asset/[id]`, also from a scanned label): status and place, Take when the member may issue, Return when it is theirs. */
export default function InventoryAssetScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const assetId = readInventoryParam(params.id);

  if (!assetId) {
    return (
      <View style={styles.screen} className="bg-background-0">
        <ScreenHeader title={t('inventory.title')} onBack={() => goBackOr(inventoryRoutes.list())} />
        <ZeroState isError icon={Box} heading={t('inventory.member.asset_missing')} testID="inventory-asset-invalid" />
      </View>
    );
  }

  return <AssetContent assetId={assetId} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
});
