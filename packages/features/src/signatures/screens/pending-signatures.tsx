import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { useSignaturesStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { PendingSignatureData } from '@resgrid/models';
import { Badge, BadgeText, HStack, Loading, Pressable, RefreshControl, RefreshFailedNotice, ScrollView, Text, usePullToRefresh, useThemeColors, View, VStack, ZeroState } from '@resgrid/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronRight, PenLine, ShieldCheck } from 'lucide-react-native';
import React, { useCallback } from 'react';
import { StyleSheet } from 'react-native';

import { needsStepUp } from '../lib/signature-format';
import { signatureRoutes } from '../routes';

const PendingRow: React.FC<{ item: PendingSignatureData; timeZone: string | null; onOpen: (item: PendingSignatureData) => void }> = ({ item, timeZone, onOpen }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const expires = item.ExpiresOn ? formatUtcInDepartmentTime(item.ExpiresOn, timeZone, { dateStyle: 'medium', timeStyle: 'short' }, i18n.language) : '';
  const title = item.Title || t('signatures.untitled');

  return (
    <Pressable
      onPress={() => onOpen(item)}
      accessibilityRole="button"
      accessibilityLabel={[title, item.StepLabel, needsStepUp(item.RequiredLevel) ? t('signatures.verify_badge') : ''].filter(Boolean).join(', ')}
      accessibilityHint={t('signatures.open_hint')}
      className="mb-2 min-h-[44px] rounded-xl border border-outline-200 bg-background-0 p-3"
      testID={`signature-pending-${item.SignatureRequestId}`}
    >
      <HStack space="sm" className="items-center">
        <VStack className="flex-1" space="xs">
          <Text className="font-semibold text-typography-900" numberOfLines={2}>
            {title}
          </Text>
          {item.StepLabel ? (
            <Text size="sm" className="text-typography-700">
              {item.StepLabel}
            </Text>
          ) : null}
          <HStack space="xs" className="flex-wrap items-center">
            {needsStepUp(item.RequiredLevel) ? (
              <Badge action="info" size="sm" testID={`signature-pending-verify-${item.SignatureRequestId}`}>
                <BadgeText>{t('signatures.verify_badge')}</BadgeText>
              </Badge>
            ) : null}
            {item.ContentCode ? (
              <Text size="sm" className="text-typography-600">
                {t('signatures.content_code', { code: item.ContentCode })}
              </Text>
            ) : null}
            {expires ? (
              <Text size="sm" className="text-typography-600">
                {t('signatures.expires', { date: expires })}
              </Text>
            ) : null}
          </HStack>
        </VStack>
        <View>
          <ChevronRight size={18} color={colors.icon} />
        </View>
      </HStack>
    </Pressable>
  );
};

/**
 * Signatures to sign (Responder, e-Sign in the apps): the member's steps of signature requests whose turn it is (approvals,
 * countersignatures), each opening its request. Online: the list is read on focus and kept in memory only. A server without the
 * Signatures API (404) shows that signing in the app is not available there.
 */
export default function PendingSignaturesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const timeZone = useDepartmentTimeZone();
  const pending = useSignaturesStore((state) => state.pending);
  const availability = useSignaturesStore((state) => state.availability);
  const isLoading = useSignaturesStore((state) => state.loading.pending === true);
  const failed = useSignaturesStore((state) => (state.errors.pending ?? null) !== null);

  const load = useCallback(async () => {
    await useSignaturesStore.getState().fetchPending({ bypassCache: true });
  }, []);

  const pull = usePullToRefresh(load);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const open = (item: PendingSignatureData) => pushRoutePath(router, signatureRoutes.detail(item.SignatureRequestId));

  if (availability === 'unavailable') {
    return (
      <View style={styles.fill} className="bg-background-50" testID="signatures-screen">
        <ZeroState icon={PenLine} heading={t('signatures.unavailable')} description={t('signatures.unavailable_help')} onRetry={load} testID="signatures-unavailable" />
      </View>
    );
  }

  return (
    <View style={styles.fill} className="bg-background-50" testID="signatures-screen">
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
        {failed && pending.length > 0 && !isLoading ? <RefreshFailedNotice message={t('signatures.load_failed')} onRetry={load} testID="signatures-refresh-failed" /> : null}
        {pending.length === 0 && (isLoading || availability === 'unknown') && !failed && !pull.refreshing ? <Loading testID="signatures-loading" /> : null}
        {pending.length === 0 && !isLoading && failed ? <ZeroState isError icon={PenLine} heading={t('signatures.load_failed')} onRetry={load} testID="signatures-load-failed" /> : null}
        {pending.length === 0 && !isLoading && !failed && availability === 'available' ? (
          <ZeroState icon={ShieldCheck} heading={t('signatures.none')} description={t('signatures.none_help')} onRetry={load} testID="signatures-empty" />
        ) : null}
        {pending.length > 0 ? (
          <Text size="sm" className="mb-3 text-typography-600" testID="signatures-total">
            {t('signatures.total', { count: pending.length })}
          </Text>
        ) : null}
        {pending.map((item) => (
          <PendingRow key={`${item.SignatureRequestId}:${item.SignatureRequestSignerId}`} item={item} timeZone={timeZone} onOpen={open} />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1 },
});
