import { timePayErrorCode, useTimecardsStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { Loading, ScreenHeader, View, ZeroState } from '@resgrid/ui';
import { useLocalSearchParams } from 'expo-router';
import { Timer } from 'lucide-react-native';
import React, { useCallback, useEffect } from 'react';
import { StyleSheet } from 'react-native';

import { MemberPunches } from '../components/member-punches';
import { TimecardScroll } from '../components/timecard-scroll';
import { TimecardView } from '../components/timecard-view';
import { TimecardsAccessBanner, TimecardsGate } from '../components/timecards-gate';
import { timecardErrorKey } from '../lib/timecard-format';
import { readTimecardParam, timecardRoutes } from '../routes';

export interface TimecardDetailScreenProps {
  /** Defaults to the `id` route param (`/timecards/[id]`). */
  timecardId?: string;
}

function TimecardDetailContent({ id }: { id: string }) {
  const { t } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const detail = useTimecardsStore((state) => state.cardsById[id] ?? null);
  const missing = useTimecardsStore((state) => state.missingCardIds[id] === true);
  const isLoading = useTimecardsStore((state) => state.loading.card === true);
  const loadError = useTimecardsStore((state) => state.errors.card ?? null);
  const access = useTimecardsStore((state) => state.access);

  const load = useCallback(async () => {
    await useTimecardsStore.getState().fetchTimecard(id, { bypassCache: true });
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!detail) {
    // Only an answer says the card is not the caller's to see: a read that failed (offline, a server error) offers another try.
    const failed = !missing && loadError !== null;

    return (
      <View style={styles.fill} className="bg-background-0">
        <ScreenHeader title={t('timecards.timecard')} onBack={() => goBackOr(timecardRoutes.list())} />
        {isLoading && !missing ? (
          <Loading testID="timecard-detail-loading" />
        ) : failed ? (
          <ZeroState isError icon={Timer} heading={t(timecardErrorKey(timePayErrorCode(loadError)))} onRetry={load} testID="timecard-detail-failed" />
        ) : (
          <ZeroState isError icon={Timer} heading={t('timecards.errors.TimecardNotFound')} onRetry={load} testID="timecard-detail-missing" />
        )}
      </View>
    );
  }

  const card = detail.Timecard;
  // A supervisor sees another member's punches while the clock is in use, and corrects them when the server lets them act on the card
  // (its CanOverride flag: an approver of this member while the card is open or submitted); no right is worked out here.
  const showPunches = !detail.IsOwn && access?.CanApproveTimecards === true && access.TimeClockEnabled === true;
  const canCorrect = showPunches && access?.ReadOnly !== true && detail.CanOverride === true;

  return (
    <View style={styles.fill} className="bg-background-50" testID="timecard-detail-screen">
      <ScreenHeader title={detail.IsOwn ? t('timecards.my_timecard') : detail.MemberName || t('timecards.timecard')} onBack={() => goBackOr(timecardRoutes.list())} testID="timecard-detail-header" />
      <TimecardsAccessBanner />
      <TimecardScroll onRefresh={load} testID="timecard-detail-scroll">
        <TimecardView detail={detail} timeZone={timeZone} onReload={load}>
          {showPunches ? <MemberPunches card={card} timeZone={timeZone} canCorrect={canCorrect} /> : null}
        </TimecardView>
      </TimecardScroll>
    </View>
  );
}

/**
 * One timecard in the caller's scope (Workforce Pro SM7, Responder; `/timecards/[id]`), as a supervisor opens it from the board:
 * the card with Approve / Return and finding overrides, and the member's punches with corrections. Protected values unlock through the
 * ADP reveal.
 */
export default function TimecardDetailScreen({ timecardId }: TimecardDetailScreenProps) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = timecardId ?? readTimecardParam(params.id);

  return (
    <TimecardsGate>
      {id ? (
        <TimecardDetailContent id={id} />
      ) : (
        <View style={styles.fill} className="bg-background-0">
          <ScreenHeader title={t('timecards.timecard')} onBack={() => goBackOr(timecardRoutes.list())} />
          <ZeroState isError icon={Timer} heading={t('timecards.errors.TimecardNotFound')} testID="timecard-invalid" />
        </View>
      )}
    </TimecardsGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
