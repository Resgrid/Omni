import { useCallbackListsStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useTranslation } from '@resgrid/i18n';
import type { MyCallbackPositionData } from '@resgrid/models';
import { Loading, ScreenHeader, ScrollView, Text, View, VStack, ZeroState } from '@resgrid/ui';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ListOrdered } from 'lucide-react-native';
import React, { useCallback } from 'react';
import { StyleSheet } from 'react-native';

import { CallbackListsGate } from '../components/callback-lists-gate';
import { callbackListName, CallbackPositionSummary } from '../components/callback-position-card';
import { ChargeRow } from '../components/charge-row';
import { callbackLabelOr, callbackListStyleKey, fillKindsLabel } from '../lib/callback-format';
import { callbackListRoutes, readCallbackListParam } from '../routes';

export interface CallbackListDetailScreenProps {
  /** Tests and embedding pass the id; the route reads `[id]`. */
  callbackListId?: number;
}

const DetailBody: React.FC<{ position: MyCallbackPositionData }> = ({ position }) => {
  const { t } = useTranslation();
  const testID = `callback-list-detail-${position.CallbackListId}`;
  const kind = [callbackLabelOr(t, callbackListStyleKey(position.Style), position.StyleName), fillKindsLabel(t, position.FillKinds)].filter(Boolean).join(' · ');

  return (
    <VStack testID={testID}>
      <Text className="text-xl font-semibold text-typography-900" accessibilityRole="header">
        {callbackListName(t, position)}
      </Text>
      {kind ? (
        <Text size="sm" className="mb-3 text-typography-700">
          {kind}
        </Text>
      ) : null}
      <CallbackPositionSummary position={position} testID={testID} />
      <Text className="mb-2 mt-6 text-lg font-semibold text-typography-900" accessibilityRole="header">
        {t('callback_lists.charges_title')}
      </Text>
      {position.Charges.length === 0 ? (
        <Text size="sm" className="text-typography-500" testID="callback-list-detail-no-charges">
          {t('callback_lists.no_charges')}
        </Text>
      ) : (
        position.Charges.map((charge) => <ChargeRow key={charge.CallbackListChargeId} charge={charge} />)
      )}
    </VStack>
  );
};

function CallbackListDetailContent({ id }: { id: number }) {
  const { t } = useTranslation();
  const myLists = useCallbackListsStore((state) => state.myLists);
  const loading = useCallbackListsStore((state) => state.loading.lists === true);
  const failed = useCallbackListsStore((state) => (state.errors.lists ?? null) !== null);
  const position = myLists?.find((list) => list.CallbackListId === id) ?? null;

  const load = useCallback(async () => {
    await useCallbackListsStore.getState().fetchMyLists({ bypassCache: true });
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return (
    <View style={styles.fill} className="bg-background-0" testID="callback-list-detail-screen">
      <ScreenHeader title={t('callback_lists.details_title')} onBack={() => goBackOr(callbackListRoutes.list())} testID="callback-list-detail-header" />
      <ScrollView style={styles.fill} contentContainerStyle={styles.content}>
        {position ? (
          <DetailBody position={position} />
        ) : failed && !loading ? (
          <ZeroState isError icon={ListOrdered} heading={t('callback_lists.load_failed')} onRetry={load} testID="callback-list-detail-failed" />
        ) : myLists !== null && !loading ? (
          <ZeroState icon={ListOrdered} heading={t('callback_lists.not_on_list')} onRetry={load} testID="callback-list-detail-missing" />
        ) : (
          <Loading testID="callback-list-detail-loading" />
        )}
      </ScrollView>
    </View>
  );
}

/**
 * One ranking list, the member's own side (`/shifts/callback-lists/[id]`): their place, tier, hours and period start, and their own
 * ledger rows on it, newest first (what each recorded, the hours charged, whether it moved them down, voided or corrected, and when).
 * Never another member's rows. Online only.
 */
export default function CallbackListDetailScreen({ callbackListId }: CallbackListDetailScreenProps) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = callbackListId ?? readCallbackListParam(params.id);

  return (
    <CallbackListsGate>
      {id ? (
        <CallbackListDetailContent id={id} />
      ) : (
        <View style={styles.fill} className="bg-background-0">
          <ScreenHeader title={t('callback_lists.details_title')} onBack={() => goBackOr(callbackListRoutes.list())} />
          <ZeroState isError icon={ListOrdered} heading={t('callback_lists.not_on_list')} testID="callback-list-detail-invalid" />
        </View>
      )}
    </CallbackListsGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
});
