import { addLocalDays } from '@resgrid/core/utils/dates';
import { type DeskActionOutcome, deskRosterKey, rangeKey, shiftRosterKey, type ShiftRosterRangeRequest, useDispatcherDeskStore, useShiftRosterStore } from '@resgrid/data';
import { CallConfirmDialog } from '@resgrid/features/calls';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { formatRosterDay, formatRosterWindow, RosterStaleBanner, ShiftsWorkspaceGate, useDepartmentToday } from '@resgrid/features/shift-roster';
import { useTranslation } from '@resgrid/i18n';
import type { DispatcherDeskMemberData, DispatcherDutyData, ShiftDispatchersResultData } from '@resgrid/models';
import { useRealtimeRefetch } from '@resgrid/realtime';
import { Button, ButtonText, HStack, Loading, Pressable, RefreshControl, Spinner, Text, useFormFactor, useThemeColors, VStack, ZeroState } from '@resgrid/ui';
import { CalendarX, ChevronLeft, ChevronRight, Headset, RefreshCw } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { DeskPill } from '../components/desk-pill';
import { useDeskActions } from '../hooks/use-desk-actions';
import { useDispatcherDeskView, useIsDispatcherDeskEnabled, useNow } from '../hooks/use-dispatcher-desk';
import { assignableDispatchers, countedDispatchers, type DeskRosterDay, deskRosterDays, deskRosterName, deskRosterSourceKey, isShiftDayOver, sortRosterDispatchers } from '../lib/desk-rosters';

/** A roster change, a desk change and a hub rejoin (catch-up) read the day again. */
const REFRESH_EVENTS = ['shiftRosterUpdated', 'dispatcherDeskUpdated', 'eventingHubJoined'] as const;

const DAY_LABEL: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric' };

/** How a shift day's dispatcher roster read went: shown, failed (with or without a kept copy), or not a dispatch shift (hidden). */
type RosterOutcome = 'ok' | 'failed' | 'none';

interface RemoveTarget {
  shiftDayId: number;
  shiftId: number;
  userId: string;
  name: string;
}

interface RosterCardProps {
  day: DeskRosterDay;
  roster: ShiftDispatchersResultData | null;
  failed: boolean;
  me: DispatcherDeskMemberData | null;
  members: readonly DispatcherDeskMemberData[];
  zoneId: string | null;
  now: number;
  busy: boolean;
  wide: boolean;
  onSignup: (day: DeskRosterDay) => void;
  onWithdraw: (day: DeskRosterDay) => void;
  onAssign: (day: DeskRosterDay, userId: string) => void;
  onRemove: (target: RemoveTarget) => void;
  onRetry: (day: DeskRosterDay) => void;
}

/** One shift day's dispatch roster: the shift and its window, who is on it (supervisors first), and what the caller can do with it. */
const RosterCard: React.FC<RosterCardProps> = ({ day, roster, failed, me, members, zoneId, now, busy, wide, onSignup, onWithdraw, onAssign, onRemove, onRetry }) => {
  const { t, i18n } = useTranslation();
  const [picking, setPicking] = useState(false);
  const { shiftDay, shiftDayId } = day;
  const canSupervise = me?.CanSupervise === true;
  const over = isShiftDayOver(shiftDay, now);
  const nameOf = (userId: string): string => deskRosterName(userId, roster, members) || t('shift_roster.unnamed_member');
  const dispatchers = roster ? sortRosterDispatchers(roster.Dispatchers, nameOf) : [];
  const counted = countedDispatchers(dispatchers);
  const required = roster?.RequiredDispatchers ?? 0;
  const short = required > counted;
  const assignable = picking && roster ? assignableDispatchers(members, me, roster) : [];
  const title = shiftDay.ShiftName?.trim() || t('shift_roster.unnamed_shift');
  const window = formatRosterWindow(shiftDay.StartsOnUtc, shiftDay.EndsOnUtc, zoneId, t, i18n.language);

  return (
    <View style={wide ? styles.wideCard : undefined} testID={`desk-roster-${shiftDayId}`}>
      <View className="mb-3 rounded-xl border border-outline-200 bg-background-0 p-3">
        <HStack className="items-center">
          {shiftDay.Color ? <View className="mr-2 h-3 w-3 rounded-full" style={{ backgroundColor: shiftDay.Color }} /> : null}
          <Text className="mr-2 flex-1 font-semibold text-typography-900" numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
          {busy ? <Spinner size="small" /> : null}
        </HStack>
        <Text size="sm" className="mt-0.5 text-typography-700">
          {window}
        </Text>
        {roster ? (
          <Text size="sm" className={`mt-1 ${short ? 'font-semibold text-error-700' : 'text-typography-500'}`} testID={`desk-roster-${shiftDayId}-count`}>
            {required > 0 ? t('dispatcher_desk.rosters.count', { count: counted, required }) : t('dispatcher_desk.rosters.count_open', { count: counted })}
            {short ? ` · ${t('dispatcher_desk.rosters.below_required', { count: required - counted })}` : ''}
          </Text>
        ) : null}

        {failed ? (
          <HStack className="mt-2 items-center justify-between rounded-lg border border-error-300 bg-error-50 px-3 py-2" testID={`desk-roster-${shiftDayId}-failed`}>
            <Text size="sm" className="mr-2 flex-1 text-error-800">
              {t('dispatcher_desk.rosters.roster_failed')}
            </Text>
            <Button size="sm" variant="outline" action="secondary" className="min-h-[44px]" onPress={() => onRetry(day)} testID={`desk-roster-${shiftDayId}-retry`}>
              <ButtonText>{t('common.retry')}</ButtonText>
            </Button>
          </HStack>
        ) : null}

        {roster ? (
          <VStack className="mt-2">
            {dispatchers.length === 0 ? (
              <Text size="sm" className="text-typography-500" testID={`desk-roster-${shiftDayId}-none`}>
                {t('dispatcher_desk.rosters.none')}
              </Text>
            ) : null}
            {dispatchers.map((entry: DispatcherDutyData) => {
              const name = nameOf(entry.UserId);
              const mine = me?.UserId === entry.UserId;

              return (
                <HStack key={entry.ShiftDispatcherId ?? entry.UserId} className="min-h-[44px] items-center border-t border-outline-100 py-1" testID={`desk-roster-${shiftDayId}-dispatcher-${entry.UserId}`}>
                  <VStack className="mr-2 flex-1">
                    <Text className="text-typography-900" numberOfLines={1}>
                      {mine ? `${name} (${t('dispatcher_desk.rosters.you')})` : name}
                    </Text>
                    <HStack className="mt-0.5 flex-wrap" space="xs">
                      {entry.IsSupervisor ? <DeskPill label={t('dispatcher_desk.rosters.supervisor')} tone="info" /> : null}
                      {entry.OnLeave === true ? <DeskPill label={t('shift_roster.state.off')} tone="muted" testID={`desk-roster-${shiftDayId}-off-${entry.UserId}`} /> : null}
                      {entry.IsPending ? <DeskPill label={t('shift_roster.state.pending')} tone="warning" /> : null}
                      <DeskPill label={t(deskRosterSourceKey(entry.Source))} tone="muted" />
                    </HStack>
                  </VStack>
                  {canSupervise && !over ? (
                    <Button
                      size="sm"
                      variant="outline"
                      action="negative"
                      className="min-h-[44px]"
                      isDisabled={busy}
                      onPress={() => onRemove({ shiftDayId, shiftId: day.shiftId, userId: entry.UserId, name })}
                      accessibilityLabel={`${t('dispatcher_desk.rosters.remove')} ${name}`}
                      testID={`desk-roster-${shiftDayId}-remove-${entry.UserId}`}
                    >
                      <ButtonText>{t('dispatcher_desk.rosters.remove')}</ButtonText>
                    </Button>
                  ) : null}
                </HStack>
              );
            })}

            {over ? (
              <Text size="xs" className="mt-2 text-typography-500" testID={`desk-roster-${shiftDayId}-over`}>
                {t('dispatcher_desk.rosters.past_day')}
              </Text>
            ) : (
              <HStack className="mt-2 flex-wrap">
                {roster.CanSignup ? (
                  <Button size="md" className="mb-2 mr-2 min-h-[44px]" isDisabled={busy} onPress={() => onSignup(day)} testID={`desk-roster-${shiftDayId}-signup`}>
                    <ButtonText>{t('dispatcher_desk.rosters.sign_up')}</ButtonText>
                  </Button>
                ) : null}
                {roster.IsSignedUp ? (
                  <Button size="md" variant="outline" action="secondary" className="mb-2 mr-2 min-h-[44px]" isDisabled={busy} onPress={() => onWithdraw(day)} testID={`desk-roster-${shiftDayId}-withdraw`}>
                    <ButtonText>{t('dispatcher_desk.rosters.withdraw')}</ButtonText>
                  </Button>
                ) : null}
                {canSupervise ? (
                  <Button
                    size="md"
                    variant="outline"
                    action="secondary"
                    className="mb-2 mr-2 min-h-[44px]"
                    isDisabled={busy}
                    onPress={() => setPicking((value) => !value)}
                    accessibilityState={{ expanded: picking }}
                    testID={`desk-roster-${shiftDayId}-assign`}
                  >
                    <ButtonText>{picking ? t('common.cancel') : t('dispatcher_desk.rosters.assign')}</ButtonText>
                  </Button>
                ) : null}
              </HStack>
            )}

            {picking && !over ? (
              <VStack className="mt-1 rounded-lg border border-outline-200 bg-background-50 p-2" testID={`desk-roster-${shiftDayId}-picker`}>
                <Text size="sm" className="mb-1 font-semibold text-typography-700">
                  {t('dispatcher_desk.rosters.assign_title')}
                </Text>
                {assignable.length === 0 ? (
                  <Text size="sm" className="text-typography-500">
                    {t('dispatcher_desk.rosters.assign_none')}
                  </Text>
                ) : null}
                {assignable.map((member) => (
                  <Pressable
                    key={member.UserId}
                    onPress={() => {
                      setPicking(false);
                      onAssign(day, member.UserId);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('dispatcher_desk.rosters.assign')}: ${member.Name?.trim() || t('shift_roster.unnamed_member')}`}
                    className="min-h-[44px] justify-center border-t border-outline-100 px-1"
                    testID={`desk-roster-${shiftDayId}-pick-${member.UserId}`}
                  >
                    <Text className="text-typography-900">{member.Name?.trim() || t('shift_roster.unnamed_member')}</Text>
                  </Pressable>
                ))}
              </VStack>
            ) : null}
          </VStack>
        ) : null}
      </View>
    </View>
  );
};

function DeskRostersContent() {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const enabled = useIsDispatcherDeskEnabled();
  const zoneId = useDepartmentTimeZone();
  const today = useDepartmentToday();
  const { desk, me, isAvailable, isLoading } = useDispatcherDeskView();
  const { isPhone } = useFormFactor();
  const actions = useDeskActions();
  const now = useNow(60_000, isAvailable);
  const [picked, setPicked] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, RosterOutcome>>({});
  const [rostersLoading, setRostersLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<RemoveTarget | null>(null);
  // The newest load wins: stepping days or a realtime ping starts another, and an older one stops at its next await (the desk's roster
  // reads share one error slot, so two loads reading at once would credit outcomes to the wrong shift day).
  const loads = useRef(0);
  const day = picked ?? today;
  const request = useMemo<ShiftRosterRangeRequest>(() => ({ start: day, end: day }), [day]);
  const key = rangeKey(request);
  const range = useShiftRosterStore((state) => state.ranges[key] ?? null);
  const readAt = useShiftRosterStore((state) => state.readAt[key] ?? null);
  const failure = useShiftRosterStore((state) => state.failed[key] ?? null);
  const unavailable = useShiftRosterStore((state) => state.availability === 'unavailable');
  const rosters = useDispatcherDeskStore((state) => state.rosters);
  const busyKeys = actions.busyKeys;
  const days = useMemo(() => deskRosterDays(range), [range]);
  const members = desk?.Members ?? [];

  /** One shift day's dispatcher roster, read on its own so a failure is told apart from a shift without dispatchers. */
  const readRoster = useCallback(async (entry: DeskRosterDay, bypassCache: boolean): Promise<RosterOutcome> => {
    await useDispatcherDeskStore.getState().fetchShiftDispatchers(entry.shiftId, entry.shiftDayId, { bypassCache });
    const state = useDispatcherDeskStore.getState();
    const roster = state.rosters[shiftRosterKey(entry.shiftId, entry.shiftDayId)];

    if (state.errors.roster) return 'failed';

    return roster && roster.IsEnabled ? 'ok' : 'none';
  }, []);

  const load = useCallback(
    async (bypassCache: boolean) => {
      const sequence = ++loads.current;
      const read = await useShiftRosterStore.getState().fetchRange(request, { bypassCache });

      if (sequence !== loads.current) return;
      // A failed range read keeps the copy it had (offline): its shift days are still asked for.
      const entries = deskRosterDays(read ?? useShiftRosterStore.getState().ranges[key]);

      // No shift day to read: an older load this one replaced may have left the spinner on.
      if (entries.length === 0) {
        setRostersLoading(false);

        return;
      }

      setRostersLoading(true);

      try {
        const next: Record<string, RosterOutcome> = {};

        // One at a time: the desk's roster reads share one error slot, so each outcome is read right after its own request.
        for (const entry of entries) {
          const outcome = await readRoster(entry, bypassCache);

          if (sequence !== loads.current) return;
          next[entry.shiftDay.ShiftDayId] = outcome;
        }

        setOutcomes((current) => ({ ...current, ...next }));
      } finally {
        if (sequence === loads.current) setRostersLoading(false);
      }
    },
    [key, readRoster, request]
  );

  useEffect(() => {
    if (isAvailable) void load(false);
  }, [isAvailable, load]);

  useRealtimeRefetch(REFRESH_EVENTS, () => load(true), isAvailable);

  const refresh = useCallback(async () => {
    setRefreshing(true);

    try {
      await Promise.all([useDispatcherDeskStore.getState().fetchDesk({ bypassCache: true }), load(true)]);
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const rereadRoster = useCallback(
    async (entry: DeskRosterDay) => {
      const outcome = await readRoster(entry, true);

      setOutcomes((current) => ({ ...current, [entry.shiftDay.ShiftDayId]: outcome }));
    },
    [readRoster]
  );

  const runRosterAction = useCallback(
    (entry: DeskRosterDay, send: () => Promise<DeskActionOutcome>) => {
      void send().then((outcome) => {
        if (outcome.ok) void rereadRoster(entry);
      });
    },
    [rereadRoster]
  );

  if (!enabled) return <ZeroState heading={t('dispatcher_desk.not_available')} icon={Headset} testID="desk-rosters-disabled" />;

  if (isLoading) return <Loading text={t('dispatcher_desk.loading')} testID="desk-rosters-desk-loading" />;

  if (!isAvailable || !desk) {
    return (
      <ZeroState
        heading={t('dispatcher_desk.not_dispatcher')}
        description={t('dispatcher_desk.not_dispatcher_description')}
        onRetry={() => useDispatcherDeskStore.getState().fetchDesk({ bypassCache: true })}
        testID="desk-rosters-unavailable"
      />
    );
  }

  const dayLabel = formatRosterDay(day, i18n.language, DAY_LABEL);

  const shown = days.filter((entry) => {
    const outcome = outcomes[entry.shiftDay.ShiftDayId];
    const roster = rosters[shiftRosterKey(entry.shiftId, entry.shiftDayId)];

    // A failed read always shows (with the copy it kept, if any); a shift without dispatchers never does.
    return outcome === 'failed' || (roster?.IsEnabled === true && outcome !== 'none');
  });

  const stepper = (
    <HStack className="mb-3 items-center" testID="desk-rosters-stepper">
      <Pressable
        onPress={() => setPicked(addLocalDays(day, -1))}
        accessibilityRole="button"
        accessibilityLabel={t('dispatcher_desk.rosters.previous_day')}
        className="min-h-[44px] min-w-[44px] items-center justify-center"
        testID="desk-rosters-previous"
      >
        <View>
          <ChevronLeft size={20} color={colors.icon} />
        </View>
      </Pressable>
      <VStack className="mx-1 flex-1 items-center">
        <Text className="font-semibold text-typography-900" accessibilityRole="header" testID="desk-rosters-day">
          {day === today ? t('dispatcher_desk.rosters.day_today', { day: dayLabel }) : dayLabel}
        </Text>
      </VStack>
      <Pressable
        onPress={() => setPicked(addLocalDays(day, 1))}
        accessibilityRole="button"
        accessibilityLabel={t('dispatcher_desk.rosters.next_day')}
        className="min-h-[44px] min-w-[44px] items-center justify-center"
        testID="desk-rosters-next"
      >
        <View>
          <ChevronRight size={20} color={colors.icon} />
        </View>
      </Pressable>
      {day !== today ? (
        <Button size="sm" variant="outline" action="secondary" className="ml-1 min-h-[44px]" onPress={() => setPicked(null)} testID="desk-rosters-today">
          <ButtonText>{t('dispatcher_desk.rosters.today')}</ButtonText>
        </Button>
      ) : null}
      <Pressable onPress={() => void refresh()} accessibilityRole="button" accessibilityLabel={t('common.refresh')} className="min-h-[44px] min-w-[44px] items-center justify-center" testID="desk-rosters-refresh">
        {refreshing ? (
          <Spinner size="small" />
        ) : (
          <View>
            <RefreshCw size={18} color={colors.icon} />
          </View>
        )}
      </Pressable>
    </HStack>
  );

  const content = (): React.ReactNode => {
    if (!range) {
      if (unavailable) {
        return <ZeroState heading={t('shift_roster.unavailable')} description={t('shift_roster.unavailable_description')} icon={CalendarX} onRetry={refresh} testID="desk-rosters-server-unavailable" />;
      }

      // A failed read with nothing kept is an error, never an empty day (SF-13).
      if (failure) {
        return <ZeroState heading={t('shift_roster.load_failed')} description={t('shift_roster.load_failed_description')} isError onRetry={refresh} testID="desk-rosters-error" />;
      }

      return <Loading text={t('dispatcher_desk.rosters.loading')} testID="desk-rosters-loading" />;
    }

    if (shown.length === 0) {
      if (rostersLoading || days.some((entry) => outcomes[entry.shiftDay.ShiftDayId] === undefined && !rosters[shiftRosterKey(entry.shiftId, entry.shiftDayId)])) {
        return <Loading text={t('dispatcher_desk.rosters.loading')} testID="desk-rosters-loading" />;
      }

      return <ZeroState heading={t('dispatcher_desk.rosters.empty')} description={t('dispatcher_desk.rosters.empty_description')} icon={CalendarX} onRetry={refresh} testID="desk-rosters-empty" />;
    }

    return (
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />} testID="desk-rosters-list">
        <RosterStaleBanner readAt={readAt} failed={!!failure} zoneId={zoneId} testID="desk-rosters-stale" />
        {/* A tablet or desk screen lays the day's rosters out two to a row; a phone lists them. */}
        <View style={isPhone ? undefined : styles.grid} testID={isPhone ? 'desk-rosters-column' : 'desk-rosters-grid'}>
          {shown.map((entry) => (
            <RosterCard
              key={entry.shiftDay.ShiftDayId}
              day={entry}
              roster={rosters[shiftRosterKey(entry.shiftId, entry.shiftDayId)] ?? null}
              failed={outcomes[entry.shiftDay.ShiftDayId] === 'failed'}
              me={me}
              members={members}
              zoneId={zoneId}
              now={now}
              busy={busyKeys.includes(deskRosterKey(entry.shiftDayId))}
              wide={!isPhone}
              onSignup={(target) =>
                runRosterAction(target, () => actions.run(() => useDispatcherDeskStore.getState().signupForDay({ ShiftDayId: target.shiftDayId }), { success: t('dispatcher_desk.rosters.sign_up_done') }))
              }
              onWithdraw={(target) =>
                runRosterAction(target, () => actions.run(() => useDispatcherDeskStore.getState().withdrawFromDay({ ShiftDayId: target.shiftDayId }), { success: t('dispatcher_desk.rosters.withdraw_done') }))
              }
              onAssign={(target, userId) =>
                runRosterAction(target, () => actions.run(() => useDispatcherDeskStore.getState().assignToDay({ ShiftDayId: target.shiftDayId, UserId: userId }), { success: t('dispatcher_desk.rosters.assign_done') }))
              }
              onRemove={setRemoveTarget}
              onRetry={(target) => void rereadRoster(target)}
            />
          ))}
        </View>
      </ScrollView>
    );
  };

  return (
    <View className="flex-1 bg-background-50 px-4 pt-4" testID="desk-rosters-screen">
      <Text className="mb-1 text-xs text-typography-500">{t('dispatcher_desk.rosters.subtitle')}</Text>
      {stepper}
      <View className="flex-1">{content()}</View>
      <CallConfirmDialog
        isOpen={removeTarget !== null}
        title={t('dispatcher_desk.rosters.remove_title')}
        message={t('dispatcher_desk.rosters.remove_message', { name: removeTarget?.name ?? '' })}
        confirmLabel={t('dispatcher_desk.rosters.remove')}
        cancelLabel={t('common.cancel')}
        isBusy={removeTarget ? busyKeys.includes(deskRosterKey(removeTarget.shiftDayId)) : false}
        onConfirm={() => {
          if (!removeTarget) return;
          const target = removeTarget;
          const entry = days.find((candidate) => candidate.shiftDayId === target.shiftDayId);

          void actions
            .run(() => useDispatcherDeskStore.getState().removeFromDay({ ShiftDayId: target.shiftDayId, UserId: target.userId }), { success: t('dispatcher_desk.rosters.remove_done') })
            .then((outcome) => {
              if (!outcome.ok) return;
              setRemoveTarget(null);

              if (entry) void rereadRoster(entry);
            });
        }}
        onCancel={() => setRemoveTarget(null)}
        destructive
        testID="desk-roster-remove-dialog"
      />
    </View>
  );
}

/**
 * Desk day rosters (`/desk/rosters`, Dispatch, Shifts SM2 §5.4): each shift of a department-local day that carries a dispatcher roster, who
 * dispatches on it (supervisors first, Off and waiting marked) against the dispatchers it needs; sign up or withdraw for a day, and, as a
 * supervisor, assign or remove dispatchers. Days step in the department's zone (SF-17); read again on every roster or desk change and after
 * a hub rejoin. Every change is an online write, never queued. Behind `Shifts.Workspace`.
 */
export default function DeskRostersScreen() {
  return (
    <ShiftsWorkspaceGate>
      <DeskRostersContent />
    </ShiftsWorkspaceGate>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 32 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginRight: -12 },
  wideCard: { width: '50%', paddingRight: 12 },
});
