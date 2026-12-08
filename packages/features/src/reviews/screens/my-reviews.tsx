import { useActiveVariant } from '@resgrid/config';
import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { useReviewsStore } from '@resgrid/data';
import { useIsOnline } from '@resgrid/features/calls/hooks/use-connectivity';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { type ReviewInboxItem, ReviewInboxLane, type ReviewInboxLaneView } from '@resgrid/models';
import {
  Badge,
  BadgeText,
  Button,
  ButtonSpinner,
  ButtonText,
  HStack,
  Loading,
  Pressable,
  RefreshControl,
  RefreshFailedNotice,
  ScrollView,
  showToast,
  Text,
  usePullToRefresh,
  useThemeColors,
  View,
  VStack,
  ZeroState,
} from '@resgrid/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { BadgeCheck, CheckCheck, ChevronRight, Globe } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { ReviewsGate, ReviewsReadOnlyBanner } from '../components/reviews-gate';
import { batchableReviewIds, reviewErrorCode, reviewErrorKey, reviewItemRoute, reviewLaneKey, type ReviewTargets } from '../lib/review-format';

const ReviewItemRow: React.FC<{ item: ReviewInboxItem; route: string | null; timeZone: string | null; onOpen: (route: string) => void }> = ({ item, route, timeZone, onOpen }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const time = (value: string | null | undefined) => (value ? formatUtcInDepartmentTime(value, timeZone, { dateStyle: 'medium', timeStyle: 'short' }, i18n.language) : '');
  const submitted = [item.SubmittedByName, time(item.SubmittedOn)].filter(Boolean).join(' · ');
  const due = time(item.DueOn);

  const body = (
    <HStack space="sm" className="items-center">
      <VStack className="flex-1" space="xs">
        <Text className="font-semibold text-typography-900" numberOfLines={2}>
          {item.Label || t('reviews.item_untitled')}
        </Text>
        {submitted ? (
          <Text size="sm" className="text-typography-600">
            {t('reviews.submitted', { detail: submitted })}
          </Text>
        ) : null}
        {due || item.FailedItemCount > 0 || !route ? (
          <HStack space="xs" className="flex-wrap">
            {item.Overdue ? (
              <Badge action="error" size="sm" testID={`review-overdue-${item.Id}`}>
                <BadgeText>{t('reviews.overdue')}</BadgeText>
              </Badge>
            ) : null}
            {due && !item.Overdue ? (
              <Text size="sm" className="text-typography-600">
                {t('reviews.due', { date: due })}
              </Text>
            ) : null}
            {item.FailedItemCount > 0 ? (
              <Badge action="warning" size="sm">
                <BadgeText>{t('reviews.failed_items', { count: item.FailedItemCount })}</BadgeText>
              </Badge>
            ) : null}
            {route ? null : (
              <Text size="sm" className="text-typography-500" testID={`review-web-${item.Id}`}>
                {t('reviews.open_on_web')}
              </Text>
            )}
          </HStack>
        ) : null}
      </VStack>
      <View>{route ? <ChevronRight size={18} color={colors.icon} /> : <Globe size={18} color={colors.textMuted} />}</View>
    </HStack>
  );

  if (!route) {
    return (
      <View
        className="mb-2 min-h-[44px] rounded-xl border border-outline-200 bg-background-0 p-3"
        accessible
        accessibilityLabel={[item.Label, t('reviews.open_on_web')].filter(Boolean).join(', ')}
        testID={`review-item-${item.Id}`}
      >
        {body}
      </View>
    );
  }

  return (
    <Pressable
      onPress={() => onOpen(route)}
      accessibilityRole="button"
      accessibilityLabel={[item.Label, submitted, item.Overdue ? t('reviews.overdue') : ''].filter(Boolean).join(', ')}
      className="mb-2 min-h-[44px] rounded-xl border border-outline-200 bg-background-0 p-3"
      testID={`review-item-${item.Id}`}
    >
      {body}
    </Pressable>
  );
};

function MyReviewsContent() {
  const { t } = useTranslation();
  const router = useRouter();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const isOnline = useIsOnline();
  const variant = useActiveVariant();
  const lanes = useReviewsStore((state) => state.lanes);
  const readOnly = useReviewsStore((state) => state.readOnly);
  const isLoading = useReviewsStore((state) => state.loading.inbox === true);
  const inboxFailed = useReviewsStore((state) => (state.errors.inbox ?? null) !== null);
  const [batching, setBatching] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    await useReviewsStore.getState().fetchInbox({ bypassCache: true });
  }, []);

  const pull = usePullToRefresh(load);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  // Where each lane's items open here: the module's own screen when this app routes it, else on the web.
  const targets: ReviewTargets = useMemo(
    () => ({
      checklists: variant.capabilities.checkIn.self,
      tasks: variant.modules.includes('tasks'),
      workOrders: variant.modules.includes('work-orders'),
      shifts: variant.modules.includes('shifts'),
      fireWatch: variant.modules.includes('fire-watch'),
    }),
    [variant]
  );

  const shown = useMemo(() => lanes.filter((lane) => lane.Count > 0 || lane.Items.length > 0), [lanes]);
  const total = shown.reduce((sum, lane) => sum + lane.Count, 0);

  const acknowledgeClean = async (lane: ReviewInboxLaneView) => {
    const ids = batchableReviewIds(lane.Items);

    if (ids.length === 0) return;
    setBatching(true);
    setErrorCode(null);

    try {
      const acknowledged = await useReviewsStore.getState().batchAcknowledge(ids);

      if (acknowledged === null) setErrorCode(reviewErrorCode(useReviewsStore.getState().actionError));
      else showToast('success', t('reviews.batch_done', { count: acknowledged }));
    } finally {
      setBatching(false);
    }
  };

  const open = (route: string) => pushRoutePath(router, route);

  return (
    <View style={styles.fill} className="bg-background-50" testID="reviews-screen">
      <ReviewsReadOnlyBanner />
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
        {/* A refresh that failed over the lanes kept from before: they show, and so does why they may be out of date. */}
        {inboxFailed && shown.length > 0 && !isLoading ? <RefreshFailedNotice message={t('reviews.load_failed')} onRetry={load} testID="reviews-refresh-failed" /> : null}
        {errorCode ? (
          <Text accessibilityRole="alert" className="mb-2 text-error-600" testID="reviews-error">
            {t(reviewErrorKey(errorCode))}
          </Text>
        ) : null}
        {/* A read of an empty inbox (on focus, a retry) shows progress; the pull's own indicator covers a pull. */}
        {shown.length === 0 && isLoading && !pull.refreshing ? <Loading testID="reviews-loading" /> : null}
        {shown.length === 0 && !isLoading ? (
          // "Nothing to review" only from an answer that had nothing: a read that failed offers another try.
          inboxFailed ? (
            <ZeroState isError icon={BadgeCheck} heading={t('reviews.load_failed')} onRetry={load} testID="reviews-load-failed" />
          ) : (
            <ZeroState icon={BadgeCheck} heading={t('reviews.none')} description={t('reviews.none_help')} onRetry={load} testID="reviews-empty" />
          )
        ) : null}
        {total > 0 ? (
          <Text size="sm" className="mb-3 text-typography-600" testID="reviews-total">
            {t('reviews.total', { count: total })}
          </Text>
        ) : null}
        {shown.map((lane) => {
          const clean = lane.Lane === ReviewInboxLane.ChecklistRuns && !readOnly ? batchableReviewIds(lane.Items) : [];

          return (
            <VStack key={lane.Lane} className="mb-4" testID={`review-lane-${lane.Lane}`}>
              <HStack space="sm" className="mb-2 items-center">
                <Text className="flex-1 text-sm font-semibold uppercase text-typography-600" accessibilityRole="header">
                  {t(reviewLaneKey(lane.Lane))}
                </Text>
                <Badge action="muted" size="sm" testID={`review-lane-count-${lane.Lane}`}>
                  <BadgeText>{String(lane.Count)}</BadgeText>
                </Badge>
              </HStack>
              {clean.length > 0 ? (
                <Button
                  variant="outline"
                  className="mb-2 min-h-[44px] self-start"
                  onPress={() => void acknowledgeClean(lane)}
                  isDisabled={batching || !isOnline}
                  accessibilityLabel={t('reviews.batch_acknowledge', { count: clean.length })}
                  testID="reviews-batch-acknowledge"
                >
                  {batching ? (
                    <ButtonSpinner />
                  ) : (
                    <View>
                      <CheckCheck size={18} color={colors.icon} />
                    </View>
                  )}
                  <ButtonText>{t('reviews.batch_acknowledge', { count: clean.length })}</ButtonText>
                </Button>
              ) : null}
              {clean.length > 0 && !isOnline ? (
                <Text size="sm" className="mb-2 text-typography-500" testID="reviews-offline">
                  {t('reviews.online_only')}
                </Text>
              ) : null}
              {lane.Items.map((item) => (
                <ReviewItemRow key={`${lane.Lane}:${item.Id}`} item={item} route={reviewItemRoute(item, targets)} timeZone={timeZone} onOpen={open} />
              ))}
              {lane.MorePath ? (
                <Text size="sm" className="text-typography-500" testID={`review-lane-more-${lane.Lane}`}>
                  {t('reviews.more_on_web', { count: Math.max(0, lane.Count - lane.Items.length) })}
                </Text>
              ) : null}
            </VStack>
          );
        })}
      </ScrollView>
    </View>
  );
}

/**
 * My reviews (Workforce Pro supervisor review, Responder): every queue waiting on the member as reviewer — checklist runs, task
 * verification, records, work orders to close, training, trade approvals, approval requests — as sections with counts. An item
 * opens its module's own screen when this app has one (a run opens on the checklists screen with its review panel), else it
 * says to open it on the web. Clean checklist runs can be acknowledged in one go (online only). Read offline from the last copy.
 */
export default function MyReviewsScreen() {
  return (
    <ReviewsGate>
      <MyReviewsContent />
    </ReviewsGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1 },
});
