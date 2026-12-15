import { addLocalDays } from '@resgrid/core/utils/dates';
import { rangeKey, type ShiftRosterRangeRequest, useShiftRosterStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { formatRosterDay, formatRosterWindow, formatShiftDayNeeds, rosterMemberName, RosterStaleBanner, shownRosterSegments, sortSegmentsByName } from '@resgrid/features/shift-roster';
import { useTranslation } from '@resgrid/i18n';
import type { RosterRangeShiftDayData } from '@resgrid/models';
import { useRealtimeRefetch } from '@resgrid/realtime';
import { FlatList, HStack, Loading, Pressable, RefreshControl, Text, useThemeColors, VStack, ZeroState } from '@resgrid/ui';
import { CalendarX, ChevronLeft, ChevronRight } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AGENDA_LOOKBACK_DAYS, agendaByDate, type AgendaEntry, weekDates, weekStartOf } from '../lib/calendar-week';

// The Shifts calendar's week agenda (shifts plan §5.4 "multi-day calendar (week/agenda spanning overnight shifts correctly)", SF-20):
// `Shifts/GetRosterRange` for the week, each department-local date with the shift days on it, their times in the department's zone,
// staffing, open role needs and the roster. A night shift or a 48 h tour shows on every date it covers. A failed read is an error, never
// an empty week (SF-13); a copy read earlier shows offline with the time it was read.

/** A roster change (a shift day or shift-wide) and a hub rejoin (catch-up) read the week again. */
const REFRESH_EVENTS = ['shiftRosterUpdated', 'eventingHubJoined'] as const;

/** Names shown on a card before "+N more". */
const NAMES_SHOWN = 6;

export interface ShiftWeekAgendaProps {
  /** A department-local date inside the week on show. */
  anchorDate: string;
  /** First day of the week (0 = Sunday). */
  weekStart: number;
  /** One shift only, or all. */
  shiftId: string | null;
  /** The department's today (highlighted). */
  today: string;
  /** Above the week: the shift filters and the month / week switch. */
  header?: React.ReactElement | null;
  onWeekChange: (anchorDate: string) => void;
  onOpenShiftDay: (shiftDayId: string) => void;
}

/** The members on a shift day's roster (not on leave, not hidden), each once, in name order. */
const rosterNames = (shiftDay: RosterRangeShiftDayData, t: (key: string) => string): string[] => {
  const seen = new Set<string>();

  return sortSegmentsByName(shownRosterSegments(shiftDay.Segments)).flatMap((segment) => {
    if (segment.OnLeave || seen.has(segment.UserId)) return [];
    seen.add(segment.UserId);

    return [rosterMemberName(segment, t)];
  });
};

const AgendaCard: React.FC<{ entry: AgendaEntry; zoneId: string | null; onOpen: (shiftDayId: string) => void }> = ({ entry, zoneId, onOpen }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const { shiftDay, continued } = entry;
  const names = rosterNames(shiftDay, t);
  const needs = formatShiftDayNeeds(shiftDay);
  const window = formatRosterWindow(shiftDay.StartsOnUtc, shiftDay.EndsOnUtc, zoneId, t, i18n.language);
  const name = shiftDay.ShiftName?.trim() || t('shift_roster.unnamed_shift');
  const staffing = shiftDay.Filled ? t('shifts.week.staffed') : t('shifts.week.open_slots', { count: Math.max(0, shiftDay.OpenSlots) });

  return (
    <Pressable
      onPress={() => onOpen(String(shiftDay.ShiftDayId))}
      accessibilityRole="button"
      accessibilityLabel={[name, continued ? t('shifts.week.continued') : null, window, staffing].filter((part): part is string => !!part).join(', ')}
      className="mb-2 min-h-[44px] flex-row overflow-hidden rounded-lg border border-outline-200 bg-background-0"
      testID={`shift-week-entry-${shiftDay.ShiftDayId}${continued ? '-continued' : ''}`}
    >
      <View style={StyleSheet.flatten([styles.colorBar, { backgroundColor: shiftDay.Color || colors.primary }])} />
      <VStack space="xs" className="flex-1 p-3">
        <HStack className="items-center justify-between">
          <Text className="mr-2 flex-1 font-semibold text-typography-900" numberOfLines={1}>
            {name}
          </Text>
          <Text size="xs" className={shiftDay.Filled ? 'text-typography-500' : 'font-semibold text-warning-700'}>
            {staffing}
          </Text>
        </HStack>
        <Text size="sm" className="text-typography-700">
          {window}
        </Text>
        {continued ? (
          <Text size="xs" className="italic text-typography-500" testID={`shift-week-continued-${shiftDay.ShiftDayId}`}>
            {t('shifts.week.continued')}
          </Text>
        ) : null}
        {needs.length > 0 ? (
          <Text size="xs" className="text-warning-700">
            {t('shifts.week.needs', { needs: needs.map((need) => `${need.label} ${need.needed}`).join(', ') })}
          </Text>
        ) : null}
        <Text size="xs" className="text-typography-600" numberOfLines={2}>
          {names.length === 0
            ? t('shifts.week.no_members')
            : names.length > NAMES_SHOWN
              ? `${names.slice(0, NAMES_SHOWN).join(', ')} ${t('shifts.week.more_members', { count: names.length - NAMES_SHOWN })}`
              : names.join(', ')}
        </Text>
      </VStack>
    </Pressable>
  );
};

/** The week agenda: one row per date with its shift days (including ones that started earlier and run into it). */
export const ShiftWeekAgenda: React.FC<ShiftWeekAgendaProps> = ({ anchorDate, weekStart, shiftId, today, header, onWeekChange, onOpenShiftDay }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const zoneId = useDepartmentTimeZone();
  const locale = i18n.language;
  const first = weekStartOf(anchorDate, weekStart);
  const dates = useMemo(() => weekDates(first), [first]);
  // A range lists a shift day only on its start date: start a little before the week so a tour that runs into it is there too.
  const request = useMemo<ShiftRosterRangeRequest>(() => ({ start: addLocalDays(first, -AGENDA_LOOKBACK_DAYS), end: dates[dates.length - 1], shiftId }), [first, dates, shiftId]);
  const key = rangeKey(request);
  const range = useShiftRosterStore((state) => state.ranges[key] ?? null);
  const readAt = useShiftRosterStore((state) => state.readAt[key] ?? null);
  const failure = useShiftRosterStore((state) => state.failed[key] ?? null);
  const unavailable = useShiftRosterStore((state) => state.availability === 'unavailable');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback((bypassCache: boolean) => useShiftRosterStore.getState().fetchRange(request, { bypassCache }), [request]);

  useEffect(() => {
    void load(false);
  }, [load]);

  useRealtimeRefetch(REFRESH_EVENTS, () => load(true));

  const refresh = useCallback(async () => {
    setRefreshing(true);

    try {
      await load(true);
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const agenda = useMemo(() => (range ? agendaByDate(range.Days, zoneId, dates) : null), [range, zoneId, dates]);
  const isEmpty = agenda !== null && dates.every((date) => (agenda.get(date)?.length ?? 0) === 0);
  const rangeLabel = `${formatRosterDay(dates[0], locale, { month: 'short', day: 'numeric' })} – ${formatRosterDay(dates[dates.length - 1], locale, { month: 'short', day: 'numeric' })}`;

  const weekBar = (
    <VStack space="xs" className="px-4">
      <HStack className="items-center justify-between">
        <Pressable
          onPress={() => onWeekChange(addLocalDays(first, -7))}
          accessibilityRole="button"
          accessibilityLabel={t('shifts.week.previous')}
          className="min-h-[44px] min-w-[44px] items-center justify-center rounded-md"
          testID="shift-week-previous"
        >
          <View>
            <ChevronLeft size={20} color={colors.icon} />
          </View>
        </Pressable>
        <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header" testID="shift-week-label">
          {rangeLabel}
        </Text>
        <Pressable
          onPress={() => onWeekChange(addLocalDays(first, 7))}
          accessibilityRole="button"
          accessibilityLabel={t('shifts.week.next')}
          className="min-h-[44px] min-w-[44px] items-center justify-center rounded-md"
          testID="shift-week-next"
        >
          <View>
            <ChevronRight size={20} color={colors.icon} />
          </View>
        </Pressable>
      </HStack>
      <RosterStaleBanner readAt={readAt} failed={!!failure} zoneId={zoneId} testID="shift-week-stale" />
    </VStack>
  );

  const listHeader = (
    <VStack space="sm">
      {header ?? null}
      {weekBar}
    </VStack>
  );

  const emptyState = (): React.ReactElement => {
    if (unavailable && !range) return <ZeroState icon={CalendarX} heading={t('shift_roster.unavailable')} description={t('shift_roster.unavailable_description')} onRetry={refresh} testID="shift-week-unavailable" />;

    if (failure && !range) return <ZeroState isError heading={t('shift_roster.load_failed')} description={t('shift_roster.load_failed_description')} onRetry={refresh} testID="shift-week-error" />;

    if (!range) return <Loading text={t('shifts.week.loading')} testID="shift-week-loading" />;

    return <ZeroState icon={CalendarX} heading={t('shifts.week.empty')} onRetry={refresh} testID="shift-week-empty" />;
  };

  return (
    <FlatList
      data={agenda && !isEmpty ? dates : []}
      keyExtractor={(date: string) => date}
      renderItem={({ item: date }: { item: string }) => {
        const entries = agenda?.get(date) ?? [];
        const isToday = date === today;

        return (
          <VStack className="px-4 pt-3" testID={`shift-week-day-${date}`}>
            <HStack space="sm" className="mb-2 items-center">
              <Text className={`font-semibold ${isToday ? 'text-primary-700' : 'text-typography-900'}`} accessibilityRole="header">
                {formatRosterDay(date, locale, { weekday: 'long', month: 'short', day: 'numeric' })}
              </Text>
              {isToday ? (
                <Text size="xs" className="rounded-full bg-primary-100 px-2 py-0.5 font-semibold text-primary-700" testID={`shift-week-today-${date}`}>
                  {t('shifts.week.today')}
                </Text>
              ) : null}
            </HStack>
            {entries.length === 0 ? (
              <Text size="sm" className="mb-2 text-typography-500">
                {t('shifts.week.empty_day')}
              </Text>
            ) : (
              entries.map((entry) => <AgendaCard key={`${entry.shiftDay.ShiftDayId}-${entry.continued ? 'c' : 's'}`} entry={entry} zoneId={zoneId} onOpen={onOpenShiftDay} />)
            )}
          </VStack>
        );
      }}
      contentContainerStyle={styles.list}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      ListHeaderComponent={listHeader}
      ListEmptyComponent={emptyState()}
      testID="shift-week-agenda"
    />
  );
};

const styles = StyleSheet.create({
  list: { paddingBottom: 24 },
  colorBar: { width: 6 },
});
