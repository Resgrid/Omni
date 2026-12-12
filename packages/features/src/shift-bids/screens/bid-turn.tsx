import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { type ShiftBidActionOutcome, useShiftBidsStore } from '@resgrid/data';
import { ConfirmDialog } from '@resgrid/features/auth-ui/components/confirm-dialog';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { type BidOptionView, type BidPickResult, type BidTurnView, ShiftBidderState, ShiftBidRoundStatus } from '@resgrid/models';
import {
  Badge,
  BadgeText,
  Button,
  ButtonSpinner,
  ButtonText,
  HStack,
  Loading,
  RefreshControl,
  RefreshFailedNotice,
  ScreenHeader,
  ScrollView,
  showToast,
  Text,
  usePullToRefresh,
  useThemeColors,
  View,
  VStack,
  ZeroState,
} from '@resgrid/ui';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { AlertCircle, Gavel, Hourglass } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { BidDayPicker } from '../components/bid-day-picker';
import { BidOptionRow } from '../components/bid-option-row';
import { BidPicksList } from '../components/bid-picks-list';
import { ShiftBidsAccessBanner, ShiftBidsGate } from '../components/shift-bids-gate';
import {
  type BidDaySelection,
  bidderStateKey,
  bidErrorKey,
  bidPeriod,
  bidReasonKey,
  bidRoundKindKey,
  bidRoundStatusAction,
  bidRoundStatusKey,
  checkVacationPick,
  daysPerPick,
  EMPTY_DAY_SELECTION,
  formatBidDay,
  formatBidDayRange,
  fullDaySet,
  isStaleTurnError,
  isVacationRound,
  nextDaySelection,
  placesByDay,
  selectionDays,
} from '../lib/shift-bid-format';
import { readBidRoundParam, shiftBidRoutes } from '../routes';

export interface BidTurnScreenProps {
  /** Defaults to the `id` route param (`/shift-bids/[id]`, which the `BT:{roundId}` push opens). */
  roundId?: string;
}

/** When a turn ends or a round closes, in department time. */
const WHEN_FORMAT: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };

const InfoRow: React.FC<{ label: string; value: string; testID?: string }> = ({ label, value, testID }) => (
  <HStack space="sm" className="items-start" testID={testID}>
    <Text size="sm" className="w-36 text-typography-600">
      {label}
    </Text>
    <Text size="sm" className="flex-1 text-typography-900">
      {value}
    </Text>
  </HStack>
);

/** The round's rules and the member's standing, as rows. */
const useTurnFacts = (turn: BidTurnView, timeZone: string | null): { key: string; label: string; value: string }[] => {
  const { t, i18n } = useTranslation();
  const round = turn.Round;
  const facts: { key: string; label: string; value: string }[] = [];
  const lane = turn.Me.LaneLabel?.trim();

  facts.push({ key: 'place', label: t('shift_bids.place'), value: lane ? `${turn.Me.Position} · ${lane}` : String(turn.Me.Position) });

  if (!turn.MyTurn && turn.Me.State === ShiftBidderState.Waiting) facts.push({ key: 'ahead', label: t('shift_bids.ahead_of_you'), value: String(turn.AheadOfMe) });

  if (turn.NowBidding?.trim()) facts.push({ key: 'now', label: t('shift_bids.now_bidding'), value: turn.NowBidding.trim() });
  facts.push({ key: 'picks', label: t('shift_bids.picks_made'), value: t('shift_bids.count_of', { count: turn.Me.PicksMade, total: round.PicksPerMember }) });
  const closes = formatUtcInDepartmentTime(round.ClosesOn, timeZone, WHEN_FORMAT, i18n.language);

  if (closes) facts.push({ key: 'deadline', label: t('shift_bids.deadline'), value: closes });

  if (isVacationRound(round)) {
    const period = bidPeriod(round);
    const limits = daysPerPick(round);

    if (period) facts.push({ key: 'period', label: t('shift_bids.period'), value: formatBidDayRange(period.start, period.end, i18n.language) });

    if (turn.TimeOffTypeName?.trim()) facts.push({ key: 'type', label: t('shift_bids.time_off_type'), value: turn.TimeOffTypeName.trim() });
    facts.push({ key: 'per-pick', label: t('shift_bids.days_per_pick'), value: limits.min === limits.max ? String(limits.min) : t('shift_bids.days_range', { min: limits.min, max: limits.max }) });
    const memberLimit = round.MaxDaysPerMember;
    const picked = memberLimit !== null && memberLimit !== undefined ? t('shift_bids.count_of', { count: turn.DaysPicked, total: memberLimit }) : String(turn.DaysPicked);

    facts.push({ key: 'days-picked', label: t('shift_bids.days_picked'), value: picked });
  } else if (round.ApplyFrom) {
    facts.push({ key: 'apply-from', label: t('shift_bids.applies_from'), value: formatBidDay(round.ApplyFrom, i18n.language) });
  }

  return facts;
};

/** What the member is told about their turn: on it (and when it ends), waiting, or finished or skipped (and why). */
const TurnStatus: React.FC<{ turn: BidTurnView; timeZone: string | null }> = ({ turn, timeZone }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();

  if (turn.MyTurn) {
    const due = formatUtcInDepartmentTime(turn.Me.TurnDueOn, timeZone, WHEN_FORMAT, i18n.language);

    return (
      <HStack space="sm" className="items-center rounded-xl bg-primary-50 p-3" accessibilityRole="alert" testID="shift-bid-turn-now">
        <View>
          <Hourglass size={18} color={colors.primary} />
        </View>
        <Text className="flex-1 font-semibold text-primary-700">{due ? t('shift_bids.your_turn_ends', { time: due }) : t('shift_bids.your_turn_now')}</Text>
      </HStack>
    );
  }

  const reason = bidReasonKey(turn.Me.LastReason);
  let message = t('shift_bids.wait_for_turn');

  if (turn.Round.Status === ShiftBidRoundStatus.Paused) message = t('shift_bids.round_paused');
  else if (turn.Round.Status === ShiftBidRoundStatus.Scheduled) message = t('shift_bids.round_scheduled');
  else if (turn.Round.Status === ShiftBidRoundStatus.Closed || turn.Round.Status === ShiftBidRoundStatus.Cancelled) message = t('shift_bids.round_over');

  if (turn.Me.State === ShiftBidderState.Done || turn.Me.State === ShiftBidderState.Skipped) message = reason ? `${t(bidderStateKey(turn.Me.State))} (${t(reason)})` : t(bidderStateKey(turn.Me.State));

  return (
    <Text className="rounded-xl bg-background-100 p-3 text-typography-700" testID="shift-bid-turn-waiting">
      {message}
    </Text>
  );
};

function BidTurnContent({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const turn = useShiftBidsStore((state) => state.turnsByRound[id] ?? null);
  const missing = useShiftBidsStore((state) => state.missingRoundIds[id] === true);
  const isLoading = useShiftBidsStore((state) => state.loading.turn === true);
  const loadError = useShiftBidsStore((state) => state.errors.turn ?? null);
  const storeAccess = useShiftBidsStore((state) => state.access);
  const [selection, setSelection] = useState<BidDaySelection>(EMPTY_DAY_SELECTION);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [refusedFullDays, setRefusedFullDays] = useState<string[]>([]);

  const load = useCallback(async () => {
    await useShiftBidsStore.getState().fetchTurn(id, { bypassCache: true });
  }, [id]);

  const pull = usePullToRefresh(load);

  // Every visit reads the turn again (it moves on by the minute); no polling while the screen is open.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const places = useMemo(() => (turn ? placesByDay(turn) : new Map<string, number>()), [turn]);
  const full = useMemo(() => (turn ? fullDaySet(turn) : new Set<string>()), [turn]);
  const check = useMemo(() => (turn ? checkVacationPick(selection, turn) : null), [selection, turn]);

  const access = turn?.Access ?? storeAccess;
  const writable = access ? access.Writable !== false && !access.ReadOnly : true;
  const header = turn?.Round.Name?.trim() || t('shift_bids.round');
  const back = () => goBackOr(shiftBidRoutes.list());
  const shortDays = (days: readonly string[]): string => days.map((day) => formatBidDay(day, i18n.language, { month: 'short', day: 'numeric' })).join(', ');

  /** Says how a pick or finish went; a refusal that means the turn moved on reads it again. */
  const report = <T,>(outcome: ShiftBidActionOutcome<T>, doneMessage: string): void => {
    if (outcome.ok) {
      setRefusedFullDays([]);
      showToast('success', doneMessage);

      return;
    }

    if (outcome.code === 'SlotsFull' && outcome.fullDays.length > 0) {
      setRefusedFullDays(outcome.fullDays);
      showToast('error', t('shift_bids.full_days', { days: shortDays(outcome.fullDays) }));
    } else {
      showToast('error', t(bidErrorKey(outcome.code)));
    }

    if (isStaleTurnError(outcome.code)) void load();
  };

  const pickedMessage = (result: BidPickResult | null): string => (result && result.LaborWarnings > 0 ? t('shift_bids.done.picked_with_warnings', { count: result.LaborWarnings }) : t('shift_bids.done.picked'));

  const pickDays = async (): Promise<void> => {
    const days = selectionDays(selection);
    const first = days[0];
    const last = days[days.length - 1];

    if (busy || !check?.ok || !first || !last) return;
    setBusy('days');

    try {
      const outcome = await useShiftBidsStore.getState().pick(id, { kind: 'days', startDate: first, endDate: last });

      if (outcome.ok) setSelection(EMPTY_DAY_SELECTION);
      report(outcome, pickedMessage(outcome.ok ? outcome.value : null));
    } finally {
      setBusy(null);
    }
  };

  const pickOption = async (option: BidOptionView): Promise<void> => {
    if (busy) return;
    setBusy(`option:${option.OptionId}`);

    try {
      const outcome = await useShiftBidsStore.getState().pick(id, { kind: 'option', optionId: option.OptionId });

      report(outcome, pickedMessage(outcome.ok ? outcome.value : null));
    } finally {
      setBusy(null);
    }
  };

  const finish = async (): Promise<void> => {
    if (busy) return;
    setBusy('finish');

    try {
      report(await useShiftBidsStore.getState().finishTurn(id), t('shift_bids.done.finished'));
    } finally {
      setBusy(null);
      setConfirmFinish(false);
    }
  };

  const facts = useTurnFacts(turn ?? EMPTY_TURN, timeZone);

  if (!turn) {
    // Only an answer says the member is not in the round (404 NotFound): a read that failed (offline, a server error) offers another try.
    const failed = !missing && loadError !== null && loadError.status !== 404;

    return (
      <View style={styles.fill} className="bg-background-0">
        <ScreenHeader title={header} onBack={back} />
        {isLoading || (!missing && loadError === null) ? (
          <Loading testID="shift-bid-turn-loading" />
        ) : failed ? (
          <ZeroState isError icon={Gavel} heading={t('shift_bids.load_failed')} onRetry={load} testID="shift-bid-turn-load-failed" />
        ) : (
          <ZeroState isError icon={Gavel} heading={t('shift_bids.errors.NotFound')} onRetry={load} testID="shift-bid-turn-missing" />
        )}
      </View>
    );
  }

  const round = turn.Round;
  const vacation = isVacationRound(round);
  const period = bidPeriod(round);
  const limited = round.SlotLimitPerDay !== null && round.SlotLimitPerDay !== undefined;
  const canFinish = turn.MyTurn && writable && turn.Me.PicksRemaining > 0;
  const chosenDays = selectionDays(selection);
  const shownFullDays = refusedFullDays.length > 0 ? refusedFullDays : check && !check.ok && check.code === 'SlotsFull' ? check.fullDays : [];
  const selectionProblem = check && !check.ok && check.code !== 'Empty' && check.code !== 'SlotsFull' ? t(bidErrorKey(check.code)) : null;

  return (
    <View style={styles.fill} className="bg-background-50" testID="shift-bid-turn-screen">
      <ScreenHeader title={header} onBack={back} testID="shift-bid-turn-header" />
      <ShiftBidsAccessBanner />
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />} keyboardShouldPersistTaps="handled">
        <VStack space="md">
          {loadError && !isLoading ? <RefreshFailedNotice message={t('shift_bids.load_failed')} onRetry={load} testID="shift-bid-turn-refresh-failed" /> : null}

          <VStack space="xs">
            <HStack space="xs" className="flex-wrap items-center">
              <Badge action="muted" size="sm">
                <BadgeText>{t(bidRoundKindKey(round.Kind))}</BadgeText>
              </Badge>
              <Badge action={bidRoundStatusAction(round.Status)} size="sm">
                <BadgeText>{t(bidRoundStatusKey(round.Status))}</BadgeText>
              </Badge>
            </HStack>
            <TurnStatus turn={turn} timeZone={timeZone} />
          </VStack>

          <VStack space="xs" className="rounded-xl border border-outline-200 bg-background-0 p-3" testID="shift-bid-turn-facts">
            {facts.map((fact) => (
              <InfoRow key={fact.key} label={fact.label} value={fact.value} testID={`shift-bid-fact-${fact.key}`} />
            ))}
          </VStack>

          {vacation && turn.MyTurn && period ? (
            <VStack space="sm" testID="shift-bid-days">
              <Text className="text-sm font-semibold uppercase text-typography-600" accessibilityRole="header">
                {t('shift_bids.pick_days')}
              </Text>
              <BidDayPicker
                period={period}
                places={places}
                full={full}
                limited={limited}
                selection={selection}
                onSelectDay={(day) => {
                  setRefusedFullDays([]);
                  setSelection((current) => nextDaySelection(current, day));
                }}
                disabled={!writable || busy !== null}
              />
              {chosenDays.length > 0 ? (
                <Text className="text-typography-900" testID="shift-bid-selection">
                  {t('shift_bids.selection', { range: formatBidDayRange(selection.start, selection.end, i18n.language), count: chosenDays.length })}
                </Text>
              ) : (
                <Text size="sm" className="text-typography-600" testID="shift-bid-selection-hint">
                  {t('shift_bids.selection_hint')}
                </Text>
              )}
              {shownFullDays.length > 0 ? (
                <HStack space="sm" className="items-start rounded-xl bg-error-50 p-3" accessibilityRole="alert" testID="shift-bid-full-days">
                  <View>
                    <AlertCircle size={16} color={colors.error} />
                  </View>
                  <Text size="sm" className="flex-1 text-error-700">
                    {t('shift_bids.full_days', { days: shortDays(shownFullDays) })}
                  </Text>
                </HStack>
              ) : null}
              {selectionProblem ? (
                <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="shift-bid-selection-problem">
                  {selectionProblem}
                </Text>
              ) : null}
              {writable ? (
                <HStack space="sm">
                  <Button className="min-h-[44px] flex-1" onPress={() => void pickDays()} isDisabled={busy !== null || !check?.ok} accessibilityLabel={t('shift_bids.pick_days_action')} testID="shift-bid-pick-days">
                    {busy === 'days' ? <ButtonSpinner /> : null}
                    <ButtonText>{t('shift_bids.pick_days_action')}</ButtonText>
                  </Button>
                  {chosenDays.length > 0 ? (
                    <Button
                      variant="outline"
                      action="secondary"
                      className="min-h-[44px]"
                      onPress={() => {
                        setRefusedFullDays([]);
                        setSelection(EMPTY_DAY_SELECTION);
                      }}
                      isDisabled={busy !== null}
                      accessibilityLabel={t('shift_bids.clear_selection')}
                      testID="shift-bid-clear-days"
                    >
                      <ButtonText>{t('shift_bids.clear_selection')}</ButtonText>
                    </Button>
                  ) : null}
                </HStack>
              ) : null}
            </VStack>
          ) : null}

          {!vacation && turn.Options.length > 0 ? (
            <VStack space="sm" testID="shift-bid-options">
              <Text className="text-sm font-semibold uppercase text-typography-600" accessibilityRole="header">
                {t('shift_bids.choices')}
              </Text>
              {turn.Options.map((option) => (
                <BidOptionRow
                  key={option.OptionId}
                  option={option}
                  canPick={turn.MyTurn && writable ? option.CanPick : false}
                  isPicking={busy === `option:${option.OptionId}`}
                  isBusy={busy !== null}
                  onPick={(picked) => void pickOption(picked)}
                />
              ))}
            </VStack>
          ) : null}

          <BidPicksList picks={turn.MyPicks} vacation={vacation} />

          {canFinish ? (
            <Button
              variant="outline"
              action="secondary"
              className="min-h-[44px]"
              onPress={() => setConfirmFinish(true)}
              isDisabled={busy !== null}
              accessibilityLabel={t('shift_bids.finish_turn')}
              testID="shift-bid-finish"
            >
              {busy === 'finish' ? <ButtonSpinner /> : null}
              <ButtonText>{t('shift_bids.finish_turn')}</ButtonText>
            </Button>
          ) : null}
        </VStack>
      </ScrollView>
      <ConfirmDialog
        isOpen={confirmFinish}
        title={t('shift_bids.finish_turn')}
        message={t('shift_bids.finish_confirm', { count: turn.Me.PicksRemaining })}
        confirmLabel={t('shift_bids.finish_turn')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => void finish()}
        onCancel={() => setConfirmFinish(false)}
        destructive
        isBusy={busy === 'finish'}
        testID="shift-bid-finish-confirm"
      />
    </View>
  );
}

/** A placeholder turn so the facts hook runs before the first answer (rules of hooks); never shown. */
const EMPTY_TURN: BidTurnView = {
  Round: { Id: '', Name: '', Kind: -1, Status: -1, TurnMinutes: 0, PicksPerMember: 0, MinDaysPerPick: 1, MaxDaysPerPick: 1 },
  Me: { BidderId: '', UserId: '', Position: 0, State: -1, PicksMade: 0, PicksRemaining: 0, LastReason: 0 },
  AheadOfMe: 0,
  MyTurn: false,
  Options: [],
  PlacesLeft: {},
  FullDays: [],
  MyPicks: [],
  DaysPicked: 0,
};

/**
 * One bid round's turn (Workforce Pro SM8, Responder; `/shift-bids/[id]`, opened by a round or a `BT:{roundId}` push): my place, how many
 * are ahead, who is bidding now and my picks. On my turn: a vacation round's days (places left per day, full days closed, the round's day
 * limits checked before sending) or a shift, position or relief round's choices, and Finish my turn. Online only; refreshed on every visit,
 * after each pick and by pulling down.
 */
export default function BidTurnScreen({ roundId }: BidTurnScreenProps) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = roundId ?? readBidRoundParam(params.id);

  return (
    <ShiftBidsGate>
      {id ? (
        <BidTurnContent id={id} />
      ) : (
        <View style={styles.fill} className="bg-background-0">
          <ScreenHeader title={t('shift_bids.round')} onBack={() => goBackOr(shiftBidRoutes.list())} />
          <ZeroState isError icon={Gavel} heading={t('shift_bids.errors.NotFound')} testID="shift-bid-turn-invalid" />
        </View>
      )}
    </ShiftBidsGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, flexGrow: 1 },
});
