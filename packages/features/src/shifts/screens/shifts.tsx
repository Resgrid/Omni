import { useTerm } from '@resgrid/auth';
import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useShiftsStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { RosterStaleBanner, useShiftsWorkspaceEnabled } from '@resgrid/features/shift-roster';
import { useTranslation } from '@resgrid/i18n';
import type { PendingShiftSignupResultData, ShiftDayResultData, ShiftResultData, ShiftTradeResultData } from '@resgrid/models';
import { useRealtimeRefetch } from '@resgrid/realtime';
import {
  CHIP_HIT_SLOP,
  FlatList,
  HStack,
  Input,
  InputField,
  InputIcon,
  InputSlot,
  Loading,
  Pressable,
  RefreshControl,
  ScrollRow,
  TabBar,
  type TabBarItem,
  Text,
  useFormFactor,
  useThemeColors,
  View,
  VStack,
  ZeroState,
} from '@resgrid/ui';
import { useFocusEffect, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarDays, Info, Search, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View as RNView } from 'react-native';

import { ShiftActionSheet } from '../components/shift-action-sheet';
import { ShiftCalendarView } from '../components/shift-calendar-view';
import { ShiftCard } from '../components/shift-card';
import { ShiftDayCard } from '../components/shift-day-card';
import { ShiftApprovalsList, ShiftOnDutyList, type ShiftTradesFilter, ShiftTradesList } from '../components/shift-lists';
import { ShiftDetailsSheet, ShiftTradeDetailsSheet } from '../components/shift-sheets';
import { ShiftWeekAgenda } from '../components/shift-week-agenda';
import { useShiftDayLists } from '../hooks/use-shift-day-lists';
import { firstDayOfWeek } from '../lib/calendar-week';
import type { ShiftSheetAction, ShiftTradeAction } from '../lib/shift-action-types';
import { loadShiftView, resolveShiftCalendarStart, SHIFT_VIEWS, type ShiftCalendarSelection, type ShiftView, toMonthParam } from '../lib/shift-loaders';
import { canApplyToTrade, matchesShiftQuery, sectionMyShiftDays } from '../lib/shift-rules';
import { departmentToday, departmentTodayDate, formatShiftLongDate, getDateKey, getMonthRange, isWorkshiftDay, parseWallClock } from '../lib/shift-time';
import { shiftRoutes } from '../routes';

type DayRow = { type: 'header'; key: string; title: string } | { type: 'day'; key: string; day: ShiftDayResultData };

const NO_SIGNUPS: PendingShiftSignupResultData[] = [];
const NO_TRADES: ShiftTradeResultData[] = [];

/** A roster change (Core's `shiftRosterUpdated`: a sign-up, a trade, a board assignment) and a hub rejoin read the view again (SM1). */
const SHIFT_REFRESH_EVENTS = ['shiftRosterUpdated', 'eventingHubJoined'] as const;

/** The store slice behind each view (its read time and last error drive the offline / stale banner, SF-34). */
type ViewSlice = 'today' | 'mine' | 'signup' | 'calendar' | 'trades' | 'approvals' | 'onDuty';

const VIEW_SLICES: Record<ShiftView, ViewSlice> = { today: 'today', mine: 'mine', signup: 'signup', calendar: 'calendar', trades: 'trades', approvals: 'approvals', onduty: 'onDuty' };

type CalendarMode = 'month' | 'week';

export interface ShiftsScreenProps {
  /** The view shown first; defaults to the `view` route param (`/shifts?view=trades`), else Today. */
  initialView?: ShiftView;
}

type ShiftsRouteParams = { view?: string | string[]; month?: string | string[]; date?: string | string[] };

/** What the screen writes back into its route params (`date` undefined clears the picked day). */
type RememberedParams = { view?: ShiftView; month?: string; date?: string | undefined };

const isShiftView = (value: string | undefined): value is ShiftView => value !== undefined && (SHIFT_VIEWS as readonly string[]).includes(value);

const firstParam = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

const paramsKey = (view: string | undefined, month: string | undefined, date: string | undefined): string => JSON.stringify([view ?? null, month ?? null, date ?? null]);

/**
 * Shifts (Responder): Today, My Shifts, Sign up, Calendar, Trades, On duty and — for supervisors — Approvals. A shift day
 * opens as its own screen (`/shifts/day/[id]`) with sign-up, withdraw, trade and roster management; this one stays
 * mounted underneath, so Back returns to the same view, calendar month and picked day. Trade and approval actions
 * confirm in a sheet. Lists are persisted (own shifts and today's roster read offline); every action is online only.
 */
export default function ShiftsScreen({ initialView }: ShiftsScreenProps) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<ShiftsRouteParams>();
  const routeView = firstParam(params.view);
  const routeMonth = firstParam(params.month);
  const routeDate = firstParam(params.date);
  const colors = useThemeColors();
  const title = useTerm('module.shifts', t('shifts.title'));
  const lists = useShiftDayLists();
  const shifts = useShiftsStore((state) => state.shifts);
  const signupDays = useShiftsStore((state) => state.signupDays);
  const trades = useShiftsStore((state) => state.trades);
  const openTrades = useShiftsStore((state) => state.openTrades);
  const pendingApprovals = useShiftsStore((state) => state.pendingApprovals);
  const onDutyPersonnel = useShiftsStore((state) => state.onDutyPersonnel);
  const loading = useShiftsStore((state) => state.loading);
  const errors = useShiftsStore((state) => state.errors);
  const fetchedAt = useShiftsStore((state) => state.fetchedAt);
  const zoneId = useDepartmentTimeZone();
  const workspaceEnabled = useShiftsWorkspaceEnabled();
  const { isPhone } = useFormFactor();
  const focused = useIsFocused();

  const [view, setView] = useState<ShiftView>(() => initialView ?? (isShiftView(routeView) ? routeView : 'today'));
  const [query, setQuery] = useState('');
  const [signupFilter, setSignupFilter] = useState<'needed' | 'all'>('needed');
  const [tradesFilter, setTradesFilter] = useState<ShiftTradesFilter>('open');
  // The calendar month, picked day and shift filter are view state: the route's month and day, else the last loaded
  // month (persisted in the store), else this one.
  const [calendarStart] = useState(() => resolveShiftCalendarStart({ month: routeMonth, date: routeDate }, useShiftsStore.getState().calendarRange));
  const [selectedDate, setSelectedDate] = useState<string | null>(calendarStart.selectedDate);
  const [calendar, setCalendar] = useState<ShiftCalendarSelection>(calendarStart.calendar);
  const [openShift, setOpenShift] = useState<ShiftResultData | null>(null);
  const [openTrade, setOpenTrade] = useState<ShiftTradeResultData | null>(null);
  const [sheetAction, setSheetAction] = useState<ShiftSheetAction | null>(null);
  // Month grid or (Shifts.Workspace) the week agenda from the roster range; the week shown follows the picked day until paged.
  const [calendarMode, setCalendarMode] = useState<CalendarMode>('month');
  const [weekAnchor, setWeekAnchor] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Approvals exist only for supervisors (the server decides via IsSupervisor); On duty is for everyone.
  const isSupervisor = pendingApprovals?.IsSupervisor === true;
  const pendingSignups = pendingApprovals?.Signups ?? NO_SIGNUPS;
  const pendingTrades = pendingApprovals?.Trades ?? NO_TRADES;
  const activeView: ShiftView = view === 'approvals' && !isSupervisor ? 'today' : view;

  // Data loads on focus and whenever the view (or the calendar month/filter) changes while focused, plus approvals to
  // learn whether this person supervises anyone and how many requests wait.
  useFocusEffect(
    useCallback(() => {
      void loadShiftView(activeView, undefined, calendar);

      if (activeView !== 'approvals') void useShiftsStore.getState().fetchPendingApprovals();
    }, [activeView, calendar])
  );

  // The route params this screen shows: read at mount, written by `remember`, or followed from a change made elsewhere.
  const shownParams = useRef(paramsKey(routeView, routeMonth, routeDate));

  // The view, month and picked day ride in the route params as well, so a screen rebuilt after a web reload or a
  // browser history step opens where the member left it. Written only from this screen's own handlers: setParams
  // changes whichever route is focused.
  const remember = useCallback(
    (next: RememberedParams) => {
      shownParams.current = paramsKey('view' in next ? next.view : routeView, 'month' in next ? next.month : routeMonth, 'date' in next ? next.date : routeDate);
      router.setParams(next);
    },
    [router, routeView, routeMonth, routeDate]
  );

  // A link into Shifts while it is open (a deep link, a browser history step) can change the params without a remount:
  // show the view, month and day they name. The calendar's shift filter stays; a link without a month or day leaves
  // the calendar where it is.
  useEffect(() => {
    const key = paramsKey(routeView, routeMonth, routeDate);

    if (key === shownParams.current) return;
    shownParams.current = key;
    setView(isShiftView(routeView) ? routeView : (initialView ?? 'today'));

    if (routeMonth === undefined && routeDate === undefined) return;
    const start = resolveShiftCalendarStart({ month: routeMonth, date: routeDate }, useShiftsStore.getState().calendarRange);

    setCalendar((current) => (current.range.start === start.calendar.range.start && current.range.end === start.calendar.range.end ? current : { range: start.calendar.range, shiftId: current.shiftId }));
    setSelectedDate(start.selectedDate);
  }, [routeView, routeMonth, routeDate, initialView]);

  const changeView = useCallback(
    (next: ShiftView) => {
      setView(next);
      remember({ view: next });
    },
    [remember]
  );

  const refresh = useCallback(async () => {
    await Promise.all([loadShiftView(activeView, { bypassCache: true }, calendar), activeView === 'approvals' ? undefined : useShiftsStore.getState().fetchPendingApprovals()]);
  }, [activeView, calendar]);

  // Pull to refresh shows its spinner until the reads answer (SF-34).
  const pullToRefresh = useCallback(async () => {
    setRefreshing(true);

    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  useRealtimeRefetch(SHIFT_REFRESH_EVENTS, () => loadShiftView(activeView, { bypassCache: true }, calendar), focused);

  // The page tab strip: pills that scroll on a phone, with edge chevrons while views are off-screen.
  const segments = useMemo<TabBarItem<ShiftView>[]>(() => {
    const list: { key: ShiftView; label: string; badge?: number }[] = [
      { key: 'today', label: t('shifts.segments.today') },
      { key: 'mine', label: t('shifts.segments.mine') },
      { key: 'signup', label: t('shifts.segments.signup') },
      { key: 'calendar', label: t('shifts.segments.calendar') },
      { key: 'trades', label: t('shifts.segments.trades'), badge: openTrades.filter((trade) => canApplyToTrade(trade)).length },
      { key: 'onduty', label: t('shifts.segments.on_duty') },
    ];

    if (isSupervisor) list.push({ key: 'approvals', label: t('shifts.segments.approvals'), badge: pendingSignups.length + pendingTrades.length });

    return list.map(({ key, label, badge = 0 }) => ({
      key,
      label,
      badge,
      accessibilityLabel: badge > 0 ? t('shifts.segments.with_count', { label, count: badge }) : label,
      accessibilityHint: t('shifts.segments.a11y_hint'),
      testID: `shifts-segment-${key}`,
    }));
  }, [t, isSupervisor, openTrades, pendingSignups.length, pendingTrades.length]);

  // A shift day opens as its own screen over this one (the shift and trade sheets close first); the shift and trade
  // sheets never stack, and a trade action closes the trade sheet first.
  const openDayDetails = useCallback(
    (day: ShiftDayResultData) => {
      setOpenShift(null);
      setOpenTrade(null);
      pushRoutePath(router, shiftRoutes.day(day.ShiftDayId, { workshift: isWorkshiftDay(day) }));
    },
    [router]
  );

  const openTradeDetails = useCallback((trade: ShiftTradeResultData) => setOpenTrade(trade), []);

  const handleTradeAction = useCallback((action: ShiftTradeAction) => {
    setOpenTrade(null);
    setSheetAction(action);
  }, []);

  const calendarMonth = useMemo(() => parseWallClock(calendar.range.start) ?? departmentTodayDate(), [calendar.range.start]);
  const calendarShiftId = calendar.shiftId;

  const changeMonth = useCallback(
    (month: Date) => {
      setSelectedDate(null);
      setCalendar((current) => ({ range: getMonthRange(month), shiftId: current.shiftId }));
      remember({ month: toMonthParam(month), date: undefined });
    },
    [remember]
  );

  const selectDate = useCallback(
    (date: string) => {
      setSelectedDate(date);
      remember({ date });
    },
    [remember]
  );

  const openShiftDayById = useCallback((shiftDayId: string) => pushRoutePath(router, shiftRoutes.day(shiftDayId)), [router]);

  const changeCalendarMode = useCallback((mode: CalendarMode) => {
    setCalendarMode(mode);
    setWeekAnchor(null);
  }, []);

  const filterCalendar = useCallback((shiftId: string | null) => setCalendar((current) => ({ range: current.range, shiftId })), []);

  const viewShiftInCalendar = useCallback(
    (shiftId: string) => {
      // Keep the picked day; with none, pick today when the month on show holds it.
      const today = departmentToday();
      const date = selectedDate ?? (today >= calendar.range.start && today <= calendar.range.end ? today : null);

      setOpenShift(null);
      setView('calendar');
      setSelectedDate(date);
      setCalendar((current) => ({ range: current.range, shiftId }));
      remember({ view: 'calendar', month: calendar.range.start.slice(0, 7), date: date ?? undefined });
    },
    [remember, selectedDate, calendar.range.start, calendar.range.end]
  );

  const today = useMemo(() => lists.today.filter((day) => matchesShiftQuery(day, query)), [lists.today, query]);

  const mineRows = useMemo<DayRow[]>(
    () =>
      sectionMyShiftDays(lists.mine.filter((day) => matchesShiftQuery(day, query))).flatMap((section) => [
        { type: 'header' as const, key: `header-${section.key}`, title: t(section.titleKey) },
        ...section.items.map((day) => ({ type: 'day' as const, key: `${section.key}-${day.ShiftType}-${day.ShiftDayId}`, day })),
      ]),
    [lists.mine, query, t]
  );

  const standingShifts = useMemo(() => shifts.filter((shift) => shift.InShift), [shifts]);
  const visibleSignupDays = useMemo(() => (signupFilter === 'needed' ? signupDays.filter((day) => !day.Filled) : signupDays).filter((day) => matchesShiftQuery(day, query)), [signupDays, signupFilter, query]);
  const daysForSelectedDate = useMemo(() => (selectedDate ? lists.calendar.filter((day) => getDateKey(day.ShiftDay || day.Start) === selectedDate) : []), [lists.calendar, selectedDate]);

  const renderDay = ({ item }: { item: ShiftDayResultData }) => <ShiftDayCard shiftDay={item} onPress={openDayDetails} />;
  const dayKey = (item: ShiftDayResultData) => `${item.ShiftType}-${item.ShiftDayId}`;

  const chip = (id: string, label: string, isActive: boolean, onPress: () => void, testID: string) => (
    <Pressable
      key={id}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: isActive }}
      testID={testID}
      hitSlop={CHIP_HIT_SLOP}
      className={`mr-2 rounded-full border px-3 py-1.5 ${isActive ? 'border-primary-600 bg-primary-100' : 'border-outline-300 bg-background-0'}`}
    >
      <Text size="xs" className={`font-medium ${isActive ? 'text-primary-700' : 'text-typography-700'}`}>
        {label}
      </Text>
    </Pressable>
  );

  const stateFor = (slice: string, isEmpty: boolean): 'loading' | 'error' | null => {
    if (!isEmpty) return null;

    if ((loading as Record<string, boolean | undefined>)[slice] === true) return 'loading';

    return (errors as Record<string, unknown>)[slice] ? 'error' : null;
  };

  const errorState = <ZeroState isError heading={t('shifts.load_error')} description={t('errors.data.unknown')} onRetry={refresh} retryTestID="shifts-retry" testID="shifts-error" />;

  const content = () => {
    switch (activeView) {
      case 'mine': {
        const state = stateFor('mine', lists.mine.length === 0);

        if (state === 'loading') return <Loading text={t('shifts.loading')} />;

        if (state === 'error') return errorState;

        return (
          <FlatList
            data={mineRows}
            keyExtractor={(row: DayRow) => row.key}
            renderItem={({ item: row }: { item: DayRow }) =>
              row.type === 'header' ? (
                <Text size="sm" className="mb-2 mt-2 font-semibold uppercase text-typography-500" accessibilityRole="header">
                  {row.title}
                </Text>
              ) : (
                <ShiftDayCard shiftDay={row.day} onPress={openDayDetails} />
              )
            }
            contentContainerStyle={styles.list}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void pullToRefresh()} />}
            ListHeaderComponent={
              standingShifts.length > 0 ? (
                <VStack className="mb-2">
                  <Text size="sm" className="mb-2 font-semibold uppercase text-typography-500" accessibilityRole="header">
                    {t('shifts.my_standing_shifts')}
                  </Text>
                  {standingShifts.map((shift) => (
                    <ShiftCard key={shift.ShiftId} shift={shift} onPress={setOpenShift} />
                  ))}
                </VStack>
              ) : null
            }
            ListEmptyComponent={<ZeroState icon={CalendarDays} heading={t('shifts.empty.mine_title')} description={t('shifts.empty.mine_description')} onRetry={refresh} testID="shifts-mine-empty" />}
            testID="shifts-mine-list"
          />
        );
      }

      case 'signup': {
        const state = stateFor('signup', signupDays.length === 0);

        if (state === 'loading') return <Loading text={t('shifts.loading')} />;

        if (state === 'error') return errorState;

        return (
          <FlatList
            data={visibleSignupDays}
            keyExtractor={dayKey}
            renderItem={renderDay}
            contentContainerStyle={styles.list}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void pullToRefresh()} />}
            ListHeaderComponent={
              <VStack space="xs" className="mb-2">
                <Text size="sm" className="text-typography-600">
                  {t('shifts.signup_view.description')}
                </Text>
                <HStack className="pt-1" accessibilityRole="tablist">
                  {chip('needed', t('shifts.signup_view.filter_needed'), signupFilter === 'needed', () => setSignupFilter('needed'), 'shifts-signup-filter-needed')}
                  {chip('all', t('shifts.signup_view.filter_all'), signupFilter === 'all', () => setSignupFilter('all'), 'shifts-signup-filter-all')}
                </HStack>
              </VStack>
            }
            ListEmptyComponent={<ZeroState icon={CalendarDays} heading={t('shifts.empty.signup_title')} description={t('shifts.empty.signup_description')} onRetry={refresh} testID="shifts-signup-empty" />}
            testID="shifts-signup-list"
          />
        );
      }

      case 'calendar': {
        const todayKey = departmentToday(new Date(), zoneId);

        const calendarHeader = (
          <VStack space="sm">
            <HStack className="items-center pr-4">
              <ScrollRow style={styles.chipRow} contentContainerStyle={styles.chips} accessibilityLabel={t('shifts.calendar_view.filter_a11y')} testID="shifts-calendar-filters">
                {chip('all', t('shifts.all_shifts'), calendarShiftId === null, () => filterCalendar(null), 'shifts-calendar-filter-all')}
                {shifts.map((shift) => chip(shift.ShiftId, shift.Name, calendarShiftId === shift.ShiftId, () => filterCalendar(shift.ShiftId), `shifts-calendar-filter-${shift.ShiftId}`))}
              </ScrollRow>
              {calendarShiftId ? (
                <Pressable
                  onPress={() => setOpenShift(shifts.find((shift) => shift.ShiftId === calendarShiftId) ?? null)}
                  accessibilityRole="button"
                  accessibilityLabel={t('shifts.calendar_view.shift_info')}
                  testID="shifts-calendar-shift-info"
                  className="p-2"
                >
                  <RNView>
                    <Info size={20} color={colors.primary} />
                  </RNView>
                </Pressable>
              ) : null}
            </HStack>
            {workspaceEnabled ? (
              <HStack className="px-4" accessibilityRole="tablist" accessibilityLabel={t('shifts.calendar_view.mode_a11y')} testID="shifts-calendar-mode">
                {chip('month', t('shifts.calendar_view.mode_month'), calendarMode === 'month', () => changeCalendarMode('month'), 'shifts-calendar-mode-month')}
                {chip('week', t('shifts.calendar_view.mode_week'), calendarMode === 'week', () => changeCalendarMode('week'), 'shifts-calendar-mode-week')}
              </HStack>
            ) : null}
          </VStack>
        );

        if (workspaceEnabled && calendarMode === 'week') {
          return (
            <ShiftWeekAgenda
              anchorDate={weekAnchor ?? selectedDate ?? todayKey}
              weekStart={firstDayOfWeek(i18n.language)}
              shiftId={calendarShiftId}
              today={todayKey}
              header={calendarHeader}
              onWeekChange={setWeekAnchor}
              onOpenShiftDay={openShiftDayById}
            />
          );
        }

        const calendarState = stateFor('calendar', lists.calendar.length === 0);

        const monthGrid = (
          <VStack space="sm">
            {calendarHeader}
            <ShiftCalendarView month={calendarMonth} days={lists.calendar} selectedDate={selectedDate} isLoading={loading.calendar === true} onMonthChange={changeMonth} onSelectDate={selectDate} />
            {calendarState === 'error' ? <ZeroState isError heading={t('shifts.load_error')} description={t('errors.data.unknown')} onRetry={refresh} testID="shifts-calendar-error" /> : null}
          </VStack>
        );

        const dayTitle = selectedDate ? (
          <Text className="px-4 pb-2 font-semibold text-typography-900" accessibilityRole="header" testID="shifts-calendar-day-title">
            {formatShiftLongDate(selectedDate, i18n.language)}
          </Text>
        ) : null;

        const dayEmpty = (
          <Text className="px-4 py-6 text-center text-typography-500" testID="shifts-calendar-empty">
            {selectedDate ? t('shifts.empty.calendar_day') : t('shifts.calendar_view.select_day')}
          </Text>
        );

        const dayCard = ({ item }: { item: ShiftDayResultData }) => (
          <View className="px-4">
            <ShiftDayCard shiftDay={item} onPress={openDayDetails} />
          </View>
        );

        // Tablet and desktop: the month beside the picked day (split view); a phone stacks them in one list.
        if (!isPhone) {
          return (
            <RNView style={styles.split} testID="shifts-calendar-split">
              <ScrollView style={styles.splitMonth} contentContainerStyle={styles.calendar} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void pullToRefresh()} />}>
                {monthGrid}
              </ScrollView>
              <FlatList
                style={styles.splitDay}
                data={daysForSelectedDate}
                keyExtractor={dayKey}
                renderItem={dayCard}
                contentContainerStyle={styles.calendar}
                ListHeaderComponent={dayTitle}
                ListEmptyComponent={dayEmpty}
                testID="shifts-calendar-list"
              />
            </RNView>
          );
        }

        return (
          <FlatList
            data={daysForSelectedDate}
            keyExtractor={dayKey}
            renderItem={dayCard}
            contentContainerStyle={styles.calendar}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void pullToRefresh()} />}
            ListHeaderComponent={
              <VStack space="sm">
                {monthGrid}
                {dayTitle}
              </VStack>
            }
            ListEmptyComponent={dayEmpty}
            testID="shifts-calendar-list"
          />
        );
      }

      case 'trades': {
        const noTrades = trades.length === 0 && openTrades.length === 0;

        if (noTrades && (loading.trades === true || loading.openTrades === true)) return <Loading text={t('shifts.loading')} />;

        if (noTrades && (stateFor('trades', true) === 'error' || stateFor('openTrades', true) === 'error')) return errorState;

        return (
          <ShiftTradesList
            trades={trades}
            openTrades={openTrades}
            filter={tradesFilter}
            onFilterChange={setTradesFilter}
            isLoading={refreshing}
            onRefresh={pullToRefresh}
            onAction={handleTradeAction}
            onOpenDetails={openTradeDetails}
          />
        );
      }

      case 'approvals': {
        const state = stateFor('approvals', !pendingApprovals);

        if (state === 'loading') return <Loading text={t('shifts.loading')} />;

        if (state === 'error') return errorState;

        return <ShiftApprovalsList signups={pendingSignups} trades={pendingTrades} isLoading={refreshing} onRefresh={pullToRefresh} onAction={setSheetAction} onOpenTradeDetails={openTradeDetails} />;
      }

      case 'onduty': {
        const state = stateFor('onDuty', onDutyPersonnel.length === 0);

        if (state === 'loading') return <Loading text={t('shifts.loading')} />;

        if (state === 'error') return errorState;

        return <ShiftOnDutyList personnel={onDutyPersonnel} isLoading={refreshing} onRefresh={pullToRefresh} />;
      }

      case 'today':
      default: {
        const state = stateFor('today', lists.today.length === 0);

        if (state === 'loading') return <Loading text={t('shifts.loading')} />;

        if (state === 'error') return errorState;

        return (
          <FlatList
            data={today}
            keyExtractor={dayKey}
            renderItem={renderDay}
            contentContainerStyle={styles.list}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void pullToRefresh()} />}
            ListEmptyComponent={<ZeroState icon={CalendarDays} heading={t('shifts.no_shifts_today')} description={t('shifts.no_shifts_today_description')} onRetry={refresh} testID="shifts-today-empty" />}
            testID="shifts-today-list"
          />
        );
      }
    }
  };

  const showSearch = activeView === 'today' || activeView === 'mine' || activeView === 'signup';

  return (
    <View className="flex-1 bg-background-50" testID="shifts-screen" accessibilityLabel={title}>
      <TabBar tabs={segments} activeKey={activeView} onChange={changeView} variant="pills" accessibilityLabel={title} testID="shifts-segment-bar" />
      {showSearch ? (
        <View className="px-4 pb-1 pt-3">
          <Input variant="outline" size="md" className="bg-background-0">
            <InputSlot className="pl-3">
              <InputIcon as={Search} />
            </InputSlot>
            <InputField placeholder={t('shifts.search_placeholder')} value={query} onChangeText={setQuery} accessibilityLabel={t('shifts.search_placeholder')} testID="shifts-search-input" />
            {query ? (
              <InputSlot className="pr-3" onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel={t('common.clear_search')} testID="shifts-clear-search">
                <InputIcon as={X} />
              </InputSlot>
            ) : null}
          </Input>
        </View>
      ) : null}
      {activeView === 'calendar' && workspaceEnabled && calendarMode === 'week' ? null : (
        <RNView style={styles.banner}>
          <RosterStaleBanner readAt={fetchedAt[VIEW_SLICES[activeView]]} failed={!!errors[VIEW_SLICES[activeView]]} zoneId={zoneId} testID="shifts-stale" />
        </RNView>
      )}
      <View className="flex-1 pt-2">{content()}</View>

      <ShiftDetailsSheet shift={openShift} onClose={() => setOpenShift(null)} onViewCalendar={viewShiftInCalendar} onOpenDay={openDayDetails} />
      <ShiftTradeDetailsSheet trade={openTrade} onClose={() => setOpenTrade(null)} onAction={handleTradeAction} />
      <ShiftActionSheet action={sheetAction} onClose={() => setSheetAction(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: 16, paddingBottom: 24 },
  calendar: { paddingBottom: 24 },
  split: { flex: 1, flexDirection: 'row' },
  splitMonth: { flex: 1, maxWidth: 520 },
  splitDay: { flex: 1 },
  banner: { paddingHorizontal: 16 },
  // The filter row fills what the info button leaves.
  chipRow: { flexGrow: 1, flexShrink: 1 },
  chips: { paddingLeft: 16, paddingRight: 8, paddingVertical: 4 },
});
