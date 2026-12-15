import { useAuthStore, useSecurity } from '@resgrid/auth';
import { pushRoutePath, replaceRoutePath } from '@resgrid/core/navigation/route-paths';
import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { isSafeRouteId } from '@resgrid/core/utils/route-ids';
import { useDispatcherDeskStore } from '@resgrid/data';
import { callRoutes } from '@resgrid/features/calls';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { DispatcherIntakeReview } from '@resgrid/models';
import { Button, ButtonText, ScreenHeader, Spinner, Text, VStack, ZeroState } from '@resgrid/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { AppState, ScrollView, View } from 'react-native';

import { useIsDispatcherDeskEnabled } from '../hooks/use-dispatcher-desk';
import { dispatcherDeskRoutes } from '../routes';

function IntakeReview({ id }: { id: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const timeZone = useDepartmentTimeZone();
  const [review, setReview] = useState<DispatcherIntakeReview | null>(null);
  const [busy, setBusy] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const generation = useRef(0);

  const refresh = useCallback(
    async (complete = false) => {
      const request = ++generation.current;

      setBusy(true);
      setConfirm(false);

      try {
        const current = await useDispatcherDeskStore.getState().intakeReview(id, complete);

        if (request === generation.current) setReview(current);
      } catch {
        if (request === generation.current) setReview(null);
      } finally {
        if (request === generation.current) setBusy(false);
      }
    },
    [id]
  );

  useFocusEffect(
    useCallback(() => {
      void refresh();

      const listener = AppState.addEventListener('change', (state) => {
        if (state === 'active') {
          void refresh();
        } else {
          generation.current++;
          setReview(null);
          setConfirm(false);
          setBusy(true);
        }
      });

      return () => {
        listener.remove();
        generation.current++;
        setReview(null);
        setConfirm(false);
      };
    }, [refresh])
  );

  const openLinkedReport = () => {
    if (review?.DeskItemId) pushRoutePath(router, dispatcherDeskRoutes.item(review.DeskItemId));
    else if (review?.CallId) pushRoutePath(router, callRoutes.callDetail(String(review.CallId)));
  };

  if (busy) return <Spinner />;

  if (!review) return <ZeroState heading={t('dispatcher_desk.item.not_found')} onRetry={refresh} />;

  return (
    <ScrollView className="flex-1">
      <VStack className="gap-4 p-4">
        <Text>{t('dispatcher_desk.intake_review.reference', { reference: review.ReviewId })}</Text>
        <Text>{t('dispatcher_desk.intake_review.received', { time: formatUtcInDepartmentTime(review.ReceivedOnUtc, timeZone) })}</Text>
        {!review.IsOpen ? <Text>{t('dispatcher_desk.intake_review.closed')}</Text> : null}
        {review.CallId || review.DeskItemId ? (
          <Button onPress={openLinkedReport}>
            <ButtonText>{t(review.DeskItemId ? 'push_notifications.view_desk_item' : 'dispatcher_desk.item.open_call')}</ButtonText>
          </Button>
        ) : review.IsOpen ? (
          <Text>{t('dispatcher_desk.intake_review.missing')}</Text>
        ) : null}
        {review.CanClose ? (
          <VStack className="gap-3">
            {confirm ? <Text>{t('dispatcher_desk.intake_review.confirm')}</Text> : null}
            <Button onPress={() => (confirm ? void refresh(true) : setConfirm(true))}>
              <ButtonText>{t('dispatcher_desk.intake_review.complete')}</ButtonText>
            </Button>
            {confirm ? (
              <Button variant="outline" onPress={() => setConfirm(false)}>
                <ButtonText>{t('common.cancel')}</ButtonText>
              </Button>
            ) : null}
          </VStack>
        ) : null}
        <Button variant="outline" onPress={() => void refresh()}>
          <ButtonText>{t('common.refresh')}</ButtonText>
        </Button>
      </VStack>
    </ScrollView>
  );
}

export default function DeskIntakeReviewScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const enabled = useIsDispatcherDeskEnabled();
  const { rights, getRights } = useSecurity();
  const userId = useAuthStore((state) => state.userId);
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;

  const refreshRights = async () => {
    await getRights();
  };

  const back = () => {
    if (router.canGoBack()) router.back();
    else replaceRoutePath(router, dispatcherDeskRoutes.desk());
  };

  return (
    <View className="flex-1 bg-background-50" testID="desk-intake-review">
      <ScreenHeader title={t('dispatcher_desk.intake_review.title')} onBack={back} />
      {enabled && id && isSafeRouteId(id) && userId && rights?.DepartmentId ? (
        <IntakeReview key={`${rights.DepartmentId}/${userId}/${id}`} id={id} />
      ) : (
        <ZeroState heading={t('dispatcher_desk.item.not_found')} onRetry={refreshRights} />
      )}
    </View>
  );
}
