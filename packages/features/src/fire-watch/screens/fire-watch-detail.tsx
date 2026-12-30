import { useAuthStore } from '@resgrid/auth';
import { useAppLifecycle } from '@resgrid/core/lifecycle/app-lifecycle';
import { useNow } from '@resgrid/core/lifecycle/use-now';
import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { spanPastOneDay } from '@resgrid/core/utils/duration';
import { useKeepScreenAwake } from '@resgrid/core/utils/keep-alive';
import {
  buildRoundInput,
  coveredCheckpointIds,
  emptyRoundDraft,
  type FireWatchRoundDraft,
  generateDataId,
  getDataLocationFix,
  isFireProtectionUnavailable,
  unscannedLabelledCheckpoints,
  useFireProtectionStore,
} from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useIsOnline } from '@resgrid/features/calls/hooks/use-connectivity';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { ConfirmDialog } from '@resgrid/features/inventory/components/confirm-dialog';
import { scannerRoutes } from '@resgrid/features/scanner/routes';
import { useTranslation } from '@resgrid/i18n';
import { type FireWatchCheckpoint, FireWatchObservation, type FireWatchRound, FireWatchState } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonSpinner, ButtonText, HStack, Loading, Pressable, RefreshControl, ScreenHeader, ScrollView, showToast, Text, useThemeColors, View, VStack, ZeroState } from '@resgrid/ui';
import { useFocusEffect, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { CheckCircle2, Circle, Flame, ScanLine } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { HandoverSheet } from '../components/handover-sheet';
import { useFireWatchVisibility } from '../hooks/use-fire-watch-visibility';
import { formatCountdown, myWatcherRow, observationKey, roundClock, roundMethodKey, watchKindKey, watchStateKey } from '../lib/watch-format';
import { fireWatchRoutes, readFireWatchParam } from '../routes';

/** Keep-awake tag of a watch screen (its own, so Settings → Keep alive is never turned off by it). */
const KEEP_AWAKE_TAG = 'fire-watch';

/** Rounds listed on the screen (newest first). */
const ROUNDS_SHOWN = 15;

const Section: React.FC<{ title: string; children: React.ReactNode; testID?: string }> = ({ title, children, testID }) => (
  <VStack space="xs" className="rounded-xl border border-outline-200 bg-background-0 p-3" testID={testID}>
    <Text className="text-sm font-semibold uppercase text-typography-600" accessibilityRole="header">
      {title}
    </Text>
    {children}
  </VStack>
);

const CheckpointRow: React.FC<{ checkpoint: FireWatchCheckpoint; covered: boolean; scanned: boolean; requireScan: boolean; disabled: boolean; onToggle: (id: string) => void }> = ({
  checkpoint,
  covered,
  scanned,
  requireScan,
  disabled,
  onToggle,
}) => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  // A labelled checkpoint of a scan-only watch counts only when scanned; a scanned one stays covered.
  const canConfirm = !scanned && !(requireScan && !!checkpoint.LabelId);
  const label = checkpoint.Name || t('fire_watch.checkpoint');

  return (
    <Pressable
      onPress={() => onToggle(checkpoint.Id)}
      disabled={disabled || !canConfirm}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: covered, disabled: disabled || !canConfirm }}
      accessibilityLabel={label}
      className="flex-row items-center border-b border-outline-100 py-3"
      testID={`fire-watch-checkpoint-${checkpoint.Id}`}
    >
      <View>{covered ? <CheckCircle2 size={22} color={colors.success} /> : <Circle size={22} color={colors.textMuted} />}</View>
      <VStack className="ml-3 flex-1">
        <Text className="text-typography-900">{label}</Text>
        <Text className="text-xs text-typography-500">
          {scanned
            ? t('fire_watch.checkpoint_scanned')
            : covered
              ? t('fire_watch.checkpoint_confirmed')
              : checkpoint.LabelId
                ? requireScan
                  ? t('fire_watch.checkpoint_scan_required')
                  : t('fire_watch.checkpoint_scan_or_tap')
                : t('fire_watch.checkpoint_tap')}
        </Text>
      </VStack>
    </Pressable>
  );
};

function RoundRow({ round, names, timeZone }: { round: FireWatchRound; names: Record<string, string>; timeZone: string | null }) {
  const { t } = useTranslation();
  const when = formatUtcInDepartmentTime(round.DeviceRecordedOn ?? round.PerformedOn, timeZone, { hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric' });

  return (
    <VStack className="border-b border-outline-100 py-2" testID={`fire-watch-round-${round.Id}`}>
      <HStack space="sm" className="flex-wrap items-center">
        <Text className="font-semibold text-typography-900">{t('fire_watch.round_number', { number: round.Sequence })}</Text>
        <Text className="text-sm text-typography-600">{when}</Text>
        {round.Observation === FireWatchObservation.IssueFound ? (
          <Badge action="error">
            <BadgeText>{t('fire_watch.observation.issue')}</BadgeText>
          </Badge>
        ) : null}
        {round.Late ? (
          <Badge action="warning">
            <BadgeText>{t('fire_watch.round_late')}</BadgeText>
          </Badge>
        ) : null}
        {round.RecordedOffline ? (
          <Badge action="info">
            <BadgeText>{t('fire_watch.recorded_offline')}</BadgeText>
          </Badge>
        ) : null}
      </HStack>
      <Text className="text-sm text-typography-600">
        {[t(roundMethodKey(round.Method)), t('fire_watch.checkpoints_count', { scanned: round.CheckpointsScanned, total: round.CheckpointsTotal }), round.PerformedBy ? names[round.PerformedBy] : null]
          .filter(Boolean)
          .join(' · ')}
      </Text>
    </VStack>
  );
}

function WatchContent({ id }: { id: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const online = useIsOnline();
  const { isActive } = useAppLifecycle();
  const now = useNow(1000, isActive);
  const userId = useAuthStore((state) => state.userId);
  const view = useFireProtectionStore((state) => state.watchesById[id]);
  const isLoading = useFireProtectionStore((state) => state.loading.watch === true);
  const loadError = useFireProtectionStore((state) => state.errors.watch ?? null);
  // The stored draft (stable between renders), or a fresh one: a selector building a new object would never settle.
  const storedDraft = useFireProtectionStore((state) => state.roundDrafts[id]);
  const draft = useMemo(() => storedDraft ?? emptyRoundDraft(FireWatchObservation.AllClear), [storedDraft]);
  const queuedAll = useFireProtectionStore((state) => state.queuedRounds);
  const failure = useFireProtectionStore((state) => state.actionFailure);
  const [busy, setBusy] = useState<'accept' | 'record' | 'handover' | 'close' | null>(null);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    await useFireProtectionStore.getState().fetchWatch(id, { bypassCache: true });
  }, [id]);

  useEffect(() => {
    useFireProtectionStore.getState().clearActionFailure();
    void load();
  }, [load]);

  // The scanner adds checkpoint codes to this watch's round while its screen is the one open.
  useFocusEffect(
    useCallback(() => {
      useFireProtectionStore.getState().setActiveRoundWatch(id);

      return () => {
        if (useFireProtectionStore.getState().activeRoundWatchId === id) useFireProtectionStore.getState().setActiveRoundWatch(null);
      };
    }, [id])
  );

  const watch = view?.Watch;
  const working = !!watch && watch.State === FireWatchState.Active && !!view && (view.IsWatcher || view.CanRecord);
  const focused = useIsFocused();

  // The phone stays awake while a watch the member works is on screen (countdown and Record round in sight), not while
  // another screen (the scanner, another watch) covers it.
  useKeepScreenAwake(KEEP_AWAKE_TAG, working && focused);

  const queued = useMemo(() => Object.values(queuedAll).filter((round) => round.watchId === id), [queuedAll, id]);
  const covered = useMemo(() => (view ? coveredCheckpointIds(draft, view) : new Set<string>()), [draft, view]);

  const scannedIds = useMemo(() => {
    if (!view) return new Set<string>();
    const unscanned = new Set(unscannedLabelledCheckpoints(draft, view));

    return new Set(view.Checkpoints.filter((checkpoint) => !!checkpoint.LabelId && !unscanned.has(checkpoint.Id)).map((checkpoint) => checkpoint.Id));
  }, [draft, view]);

  if (!view || !watch) {
    if (isLoading) return <Loading />;

    return <ZeroState isError icon={Flame} heading={t(loadError?.code === 'not_found' ? 'fire_watch.not_found' : 'fire_watch.load_failed')} onRetry={load} testID="fire-watch-missing" />;
  }

  const setDraft = (next: FireWatchRoundDraft) => useFireProtectionStore.getState().setRoundDraft(id, next);

  const toggleCheckpoint = (checkpointId: string) => {
    const confirmed = draft.confirmedCheckpointIds.includes(checkpointId) ? draft.confirmedCheckpointIds.filter((value) => value !== checkpointId) : [...draft.confirmedCheckpointIds, checkpointId];

    setDraft({ ...draft, confirmedCheckpointIds: confirmed });
  };

  const missingScans = watch.RequireScan ? unscannedLabelledCheckpoints(draft, view) : [];
  const clock = roundClock(watch, now);
  const mine = myWatcherRow(view, userId);
  const errorText = failure ? (failure.message ?? t(failure.error.messageKey)) : null;

  const refresh = async () => {
    setRefreshing(true);

    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  const accept = async () => {
    setBusy('accept');
    const next = await useFireProtectionStore.getState().acceptWatch(id);

    setBusy(null);

    if (next) showToast('success', t('fire_watch.accepted'));
  };

  const record = async () => {
    if (busy || missingScans.length > 0) return;
    setBusy('record');

    try {
      const fix = getDataLocationFix();
      const input = buildRoundInput(id, draft, view, { requestId: generateDataId(), recordedOn: new Date().toISOString(), offline: !online, location: fix ? { latitude: fix.latitude, longitude: fix.longitude } : null });
      const outcome = await useFireProtectionStore.getState().recordRound(input);

      // A refused round keeps what the member entered, to correct (a missing scan) and record again.
      if (outcome.outcome !== 'rejected') useFireProtectionStore.getState().setRoundDraft(id, null);

      if (outcome.outcome === 'sent') showToast('success', t('fire_watch.round_recorded'));
      else if (outcome.outcome === 'queued') showToast('info', t('fire_watch.round_recorded_offline'));
      else showToast('error', t('fire_watch.round_rejected'));
    } finally {
      setBusy(null);
    }
  };

  const handOver = async (toUserId: string, name: string) => {
    setBusy('handover');
    const next = await useFireProtectionStore.getState().handOver(id, toUserId);

    setBusy(null);

    if (next) {
      setHandoverOpen(false);
      showToast('success', t('fire_watch.handover_offered', { name }));
    }
  };

  const close = async () => {
    setBusy('close');
    const next = await useFireProtectionStore.getState().closeWatch(id, watch.Revision);

    setBusy(null);
    setConfirmClose(false);

    if (next) showToast('success', t('fire_watch.closed'));
  };

  const watchers = view.Watchers.filter((watcher) => !watcher.EndedOn);
  const rounds = [...view.Rounds].sort((a, b) => b.Sequence - a.Sequence).slice(0, ROUNDS_SHOWN);

  return (
    <View style={styles.screen} className="bg-background-50" testID="fire-watch-detail-screen">
      <ScreenHeader title={watch.Title || t('fire_watch.untitled')} onBack={() => goBackOr(fireWatchRoutes.list())} testID="fire-watch-detail-header" />
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <VStack space="md" className="w-full max-w-3xl self-center">
          <VStack space="xs">
            <Text className="text-xl font-bold text-typography-900" accessibilityRole="header">
              {watch.Title || t('fire_watch.untitled')}
            </Text>
            <Text className="text-typography-600">{[watch.Area, t(watchKindKey(watch.Kind)), t(watchStateKey(watch.State))].filter(Boolean).join(' · ')}</Text>
          </VStack>

          {errorText ? (
            <Text accessibilityRole="alert" className="text-error-600" testID="fire-watch-error">
              {errorText}
            </Text>
          ) : null}

          {view.HasPendingAssignment ? (
            <VStack space="sm" className="rounded-xl border border-warning-300 bg-background-warning p-3" testID="fire-watch-pending">
              <Text className="font-semibold text-typography-900">
                {mine?.HandoverFromUserId ? t('fire_watch.handover_waiting', { name: view.Names[mine.HandoverFromUserId] ?? t('fire_watch.unknown_member') }) : t('fire_watch.assignment_waiting')}
              </Text>
              <Button size="lg" onPress={() => void accept()} isDisabled={busy !== null} testID="fire-watch-accept">
                {busy === 'accept' ? <ButtonSpinner /> : <ButtonText>{t('fire_watch.accept')}</ButtonText>}
              </Button>
            </VStack>
          ) : null}

          {watch.State === FireWatchState.Active ? (
            <VStack space="xs" className={`items-center rounded-xl p-4 ${clock.kind === 'overdue' ? 'bg-background-error' : 'bg-background-0'}`} testID="fire-watch-clock">
              <Text className="text-sm text-typography-600">{clock.kind === 'overdue' ? t('fire_watch.round_overdue') : clock.kind === 'due_in' ? t('fire_watch.next_round') : t('fire_watch.no_round_due')}</Text>
              {clock.kind === 'none' ? null : (
                <Text className={`text-4xl font-bold ${clock.kind === 'overdue' ? 'text-error-700' : 'text-typography-900'}`} accessibilityLiveRegion="polite" testID="fire-watch-countdown">
                  {spanPastOneDay(clock.ms, t) ?? formatCountdown(clock.ms)}
                </Text>
              )}
              <Text className="text-xs text-typography-500">{t('fire_watch.round_stats', { rounds: watch.Rounds, missed: watch.MissedRounds, interval: watch.RoundIntervalMinutes })}</Text>
            </VStack>
          ) : null}

          {view.CanRecord && watch.State === FireWatchState.Active ? (
            <Section title={t('fire_watch.record_section')} testID="fire-watch-record-section">
              {view.Checkpoints.length === 0 ? <Text className="text-typography-600">{t('fire_watch.no_checkpoints')}</Text> : null}
              {[...view.Checkpoints]
                .sort((a, b) => a.Sequence - b.Sequence)
                .map((checkpoint) => (
                  <CheckpointRow
                    key={checkpoint.Id}
                    checkpoint={checkpoint}
                    covered={covered.has(checkpoint.Id)}
                    scanned={scannedIds.has(checkpoint.Id)}
                    requireScan={watch.RequireScan}
                    disabled={busy !== null}
                    onToggle={toggleCheckpoint}
                  />
                ))}
              {view.Checkpoints.some((checkpoint) => !!checkpoint.LabelId) ? (
                <Button variant="outline" onPress={() => pushRoutePath(router, scannerRoutes.scan(id))} isDisabled={busy !== null} testID="fire-watch-scan">
                  <View>
                    <ScanLine size={18} color={colors.primary} />
                  </View>
                  <ButtonText>{t('fire_watch.scan_checkpoints')}</ButtonText>
                </Button>
              ) : null}
              <Text className="mt-2 text-sm font-semibold text-typography-700">{t('fire_watch.observation_title')}</Text>
              <HStack space="sm">
                {[FireWatchObservation.AllClear, FireWatchObservation.IssueFound].map((observation) => {
                  const selected = draft.observation === observation;

                  return (
                    <Pressable
                      key={observation}
                      onPress={() => setDraft({ ...draft, observation })}
                      disabled={busy !== null}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected, disabled: busy !== null }}
                      className={`flex-1 items-center justify-center rounded-lg border px-3 py-3 ${selected ? (observation === FireWatchObservation.IssueFound ? 'border-error-500 bg-background-error' : 'border-success-500 bg-background-success') : 'border-outline-200 bg-background-0'}`}
                      testID={`fire-watch-observation-${observation}`}
                    >
                      <Text className={selected ? 'font-semibold text-typography-900' : 'text-typography-700'}>{t(observationKey(observation))}</Text>
                    </Pressable>
                  );
                })}
              </HStack>
              {missingScans.length > 0 ? <Text className="text-sm text-warning-700">{t('fire_watch.scan_required', { count: missingScans.length })}</Text> : null}
              {!online ? <Text className="text-sm text-typography-600">{t('fire_watch.offline_hint')}</Text> : null}
              <Button
                size="xl"
                className="mt-2"
                style={styles.recordButton}
                onPress={() => void record()}
                isDisabled={busy !== null || missingScans.length > 0}
                accessibilityLabel={t('fire_watch.record_round')}
                testID="fire-watch-record"
              >
                {busy === 'record' ? <ButtonSpinner /> : <ButtonText>{t('fire_watch.record_round')}</ButtonText>}
              </Button>
            </Section>
          ) : null}

          {queued.length > 0 ? (
            <Section title={t('fire_watch.not_sent_title')} testID="fire-watch-queued">
              {queued.map((round) => (
                <HStack key={round.id} space="sm" className="items-center border-b border-outline-100 py-2" testID={`fire-watch-queued-${round.id}`}>
                  <Text className="flex-1 text-typography-900">{formatUtcInDepartmentTime(round.recordedOn, timeZone, { hour: 'numeric', minute: '2-digit' })}</Text>
                  <Badge action={round.state === 'rejected' ? 'error' : 'info'}>
                    <BadgeText>{round.state === 'rejected' ? t('fire_watch.round_not_sent') : t('fire_watch.recorded_offline')}</BadgeText>
                  </Badge>
                </HStack>
              ))}
              {queued.some((round) => round.state === 'rejected') ? <Text className="text-sm text-typography-600">{t('fire_watch.round_rejected_help')}</Text> : null}
            </Section>
          ) : null}

          <Section title={t('fire_watch.watchers_title')} testID="fire-watch-watchers">
            {watchers.length === 0 ? <Text className="text-typography-600">{t('fire_watch.no_watcher')}</Text> : null}
            {watchers.map((watcher) => (
              <HStack key={watcher.Id} className="items-center justify-between py-1">
                <Text className="text-typography-900">{view.Names[watcher.UserId] ?? t('fire_watch.unknown_member')}</Text>
                <Text className="text-sm text-typography-500">{watcher.AcceptedOn ? t('fire_watch.watcher_accepted') : t('fire_watch.watcher_waiting')}</Text>
              </HStack>
            ))}
            {view.IsWatcher && watch.State === FireWatchState.Active && !view.HasPendingAssignment ? (
              <Button variant="outline" onPress={() => setHandoverOpen(true)} isDisabled={busy !== null || !online} testID="fire-watch-handover">
                <ButtonText>{t('fire_watch.handover')}</ButtonText>
              </Button>
            ) : null}
          </Section>

          <Section title={t('fire_watch.rounds_title')} testID="fire-watch-rounds">
            {rounds.length === 0 ? <Text className="text-typography-600">{t('fire_watch.no_rounds')}</Text> : null}
            {rounds.map((round) => (
              <RoundRow key={round.Id} round={round} names={view.Names} timeZone={timeZone} />
            ))}
          </Section>

          {view.CanClose ? (
            <Button variant="outline" action="negative" onPress={() => setConfirmClose(true)} isDisabled={busy !== null || !online} testID="fire-watch-close">
              <ButtonText>{t('fire_watch.close')}</ButtonText>
            </Button>
          ) : null}
          {!online && (view.CanClose || view.IsWatcher) ? <Text className="text-sm text-typography-500">{t('fire_watch.online_only')}</Text> : null}
        </VStack>
      </ScrollView>
      <HandoverSheet isOpen={handoverOpen} view={view} busy={busy === 'handover'} onClose={() => setHandoverOpen(false)} onSelect={(toUserId, name) => void handOver(toUserId, name)} />
      <ConfirmDialog
        isOpen={confirmClose}
        title={t('fire_watch.close_title')}
        message={t('fire_watch.close_message')}
        confirmLabel={t('fire_watch.close')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => void close()}
        onCancel={() => setConfirmClose(false)}
        destructive
        isBusy={busy === 'close'}
        testID="fire-watch-close-confirm"
      />
    </View>
  );
}

/**
 * One fire watch (Industrial ERT G3 FW3): the countdown to the next round, Accept for an assignment or handover offer, the
 * checkpoints (scan with the camera, or confirm by hand unless the watch requires scans), the observation (all clear or issue
 * found) and a large Record round. A round goes through the outbox with its own RequestId and device time, so one recorded
 * offline is kept and sent later, shown as "recorded offline". Hand over (to a member who must accept) and Close (once the
 * monitoring period is over) need a connection. The screen keeps the phone awake while the member works the watch.
 */
export default function FireWatchDetailScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = readFireWatchParam(params.id);
  const visibility = useFireWatchVisibility();
  const boardError = useFireProtectionStore((state) => state.errors.board ?? null);

  if (!id) {
    return (
      <View style={styles.screen} className="bg-background-50">
        <ScreenHeader title={t('fire_watch.title')} onBack={() => goBackOr(fireWatchRoutes.list())} />
        <ZeroState isError icon={Flame} heading={t('fire_watch.not_found')} testID="fire-watch-invalid" />
      </View>
    );
  }

  if (visibility === 'hidden' || isFireProtectionUnavailable(boardError)) {
    return (
      <View style={styles.screen} className="bg-background-50">
        <ScreenHeader title={t('fire_watch.title')} onBack={() => goBackOr(fireWatchRoutes.list())} />
        <ZeroState icon={Flame} heading={t('fire_watch.unavailable')} description={t('fire_watch.unavailable_help')} testID="fire-watch-unavailable" />
      </View>
    );
  }

  return <WatchContent id={id} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
  recordButton: { minHeight: 64 },
});
