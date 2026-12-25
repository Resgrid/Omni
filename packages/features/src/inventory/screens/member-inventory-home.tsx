import { TermKeys, useAuthStore, useTerm } from '@resgrid/auth';
import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { MEMBER_ACCESS_KEY, useInventoryStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { InventoryIssuance } from '@resgrid/models';
import { Button, ButtonText, HStack, Pressable, RefreshControl, ScrollView, Spinner, Text, View, VStack } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { type InventoryAction, InventoryActionSheet } from '../components/inventory-action-sheet';
import { InventoryMemberActions } from '../components/inventory-member-actions';
import { inventoryErrorKey } from '../lib/count';
import { isOutstanding, itemName, remainingQuantity } from '../lib/member';
import { inventoryRoutes } from '../routes';

/**
 * The member's inventory (Responder `/inventory`, Industrial ERT G5 M4; permission-gated by the server, not by the app):
 * look up or scan equipment, then record usage of a consumable at a location or take gear where the member may issue it,
 * and the gear issued to them with Return. The catalog and the member's gear are kept on the device; every write needs
 * the server (it decides Record inventory usage, Adjust, Issue, controlled substances and witnesses).
 */
export default function MemberInventoryHome() {
  const { t } = useTranslation();
  const router = useRouter();
  const timeZone = useDepartmentTimeZone();
  const userId = useAuthStore((state) => state.userId);
  const renamed = useTerm(TermKeys.Inventory, '');
  const access = useInventoryStore((state) => state.accessByUnit[MEMBER_ACCESS_KEY] ?? null);
  const issuances = useInventoryStore((state) => state.myIssuances);
  const items = useInventoryStore((state) => state.items);
  const locations = useInventoryStore((state) => state.locations);
  const loadError = useInventoryStore((state) => state.errors.memberAccess ?? null);
  const gearError = useInventoryStore((state) => state.errors.issuances ?? null);
  const gearLoading = useInventoryStore((state) => state.loading.issuances === true);
  const gearRead = useInventoryStore((state) => state.fetchedAt.issuances !== undefined);
  const [action, setAction] = useState<InventoryAction | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const store = useInventoryStore.getState();

    // Each catalog list on its own: one that failed (or is still empty) is read again even when the others are kept.
    await Promise.allSettled([store.fetchMemberAccess(), userId ? store.fetchMyIssuances(userId) : undefined, store.fetchMissingCatalog(['items', 'assets', 'locations'])]);
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const itemsById = useMemo(() => new Map(items.map((item) => [item.Id, item])), [items]);
  const outstanding = useMemo(() => issuances.filter(isOutstanding), [issuances]);
  const writable = access === null || (access.Enabled && access.Migrated);

  const refresh = async () => {
    setRefreshing(true);

    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  const nameOf = (issuance: InventoryIssuance) => itemName(issuance.ItemId ? itemsById.get(issuance.ItemId) : undefined, t('inventory.unnamedItem'));

  return (
    <View style={styles.screen} className="bg-background-50" testID="inventory-home-screen">
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <VStack space="md" className="w-full max-w-3xl self-center">
          <Text className="text-xl font-bold text-typography-900" accessibilityRole="header" testID="inventory-heading">
            {renamed || t('inventory.title')}
          </Text>
          {loadError && !access ? (
            <Text accessibilityRole="alert" className="text-error-600" testID="inventory-error">
              {t(inventoryErrorKey(loadError), { defaultValue: t('inventory.errors.retry') })}
            </Text>
          ) : null}
          {access && !writable ? <Text className="text-typography-500">{access.Enabled ? t('inventory.notMigrated') : t('inventory.disabled')}</Text> : null}
          <Text className="text-typography-600">{t('inventory.member.home_help')}</Text>
          <InventoryMemberActions />

          <VStack space="xs" testID="inventory-my-gear">
            <Text className="font-semibold text-typography-900">{t('inventory.member.my_gear')}</Text>
            {outstanding.length > 0 ? null : gearError ? (
              <Text accessibilityRole="alert" className="text-error-600" testID="inventory-gear-error">
                {t(inventoryErrorKey(gearError), { defaultValue: t('inventory.errors.retry') })}
              </Text>
            ) : !gearRead && (gearLoading || !!userId) ? (
              <Spinner testID="inventory-gear-loading" />
            ) : (
              <Text className="text-typography-500" testID="inventory-no-gear">
                {t('inventory.member.no_gear')}
              </Text>
            )}
            {outstanding.map((issuance) => {
              const name = nameOf(issuance);
              const since = formatUtcInDepartmentTime(issuance.IssuedOn, timeZone, { month: 'short', day: 'numeric' });

              return (
                <HStack key={issuance.Id} space="sm" className="items-center border-b border-outline-100 py-2" testID={`inventory-gear-${issuance.Id}`}>
                  <Pressable
                    onPress={() => pushRoutePath(router, issuance.AssetId ? inventoryRoutes.asset(issuance.AssetId) : issuance.ItemId ? inventoryRoutes.item(issuance.ItemId) : null)}
                    accessibilityRole="link"
                    className="flex-1"
                  >
                    <Text className="text-typography-900">{name}</Text>
                    <Text className="text-sm text-typography-500">
                      {[t('inventory.quantity', { quantity: remainingQuantity(issuance) }), since ? t('inventory.member.since', { date: since }) : null].filter(Boolean).join(' · ')}
                    </Text>
                  </Pressable>
                  {writable ? (
                    <Button size="sm" variant="outline" onPress={() => setAction({ kind: 'return', issuance, itemName: name })} testID={`inventory-gear-return-${issuance.Id}`}>
                      <ButtonText>{t('inventory.member.return_submit')}</ButtonText>
                    </Button>
                  ) : null}
                </HStack>
              );
            })}
          </VStack>
        </VStack>
      </ScrollView>
      <InventoryActionSheet action={action} locations={locations} onClose={() => setAction(null)} onDone={() => void load()} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
});
