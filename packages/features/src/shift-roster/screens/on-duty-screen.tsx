import { rosterKey, useShiftRosterStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { RosterSegmentResultData } from '@resgrid/models';
import { useRealtimeRefetch } from '@resgrid/realtime';
import { HStack, Loading, Pressable, RefreshControl, Spinner, Text, useFormFactor, useThemeColors, VStack, ZeroState } from '@resgrid/ui';
import { CalendarCheck, CalendarX, RefreshCw } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { RosterStaleBanner } from '../components/roster-stale-banner';
import { ShiftsWorkspaceGate } from '../components/shifts-workspace-gate';
import { useDepartmentToday } from '../hooks/use-department-today';
import { useRosterClock } from '../hooks/use-roster-clock';
import { groupOnDutyNow, type OnDutyGroup, onDutyWindow, startingLaterToday } from '../lib/on-duty';
import { formatRosterWindow, onDutyMemberCount, rosterMemberName, type RosterMemberState, rosterMemberState, rosterSourceKey } from '../lib/roster-format';

/** A roster change (any shift day, or shift-wide) and a hub rejoin (catch-up) read the roster again. */
const REFRESH_EVENTS = ['shiftRosterUpdated', 'eventingHubJoined'] as const;

const STATE_KEYS: Record<RosterMemberState, string> = { on: 'shift_roster.state.on', off: 'shift_roster.state.off', pending: 'shift_roster.state.pending' };

const STATE_CLASSES: Record<RosterMemberState, { box: string; text: string }> = {
  on: { box: 'border-success-300 bg-success-50', text: 'text-success-800' },
  off: { box: 'border-outline-200 bg-background-100', text: 'text-typography-700' },
  pending: { box: 'border-warning-300 bg-warning-50', text: 'text-warning-800' },
};

/** One member on a roster: name, the window in the department's zone (with a next-day mark), where it came from and on / Off / waiting. */
const SegmentRow: React.FC<{ segment: RosterSegmentResultData; zoneId: string | null; showShift?: boolean }> = ({ segment, zoneId, showShift = false }) => {
  const { t, i18n } = useTranslation();
  const state = rosterMemberState(segment);
  const name = rosterMemberName(segment, t);
  const window = formatRosterWindow(segment.StartsOnUtc, segment.EndsOnUtc, zoneId, t, i18n.language);
  const source = t(rosterSourceKey(segment.Source));
  const shift = showShift ? segment.ShiftName?.trim() || null : null;

  return (
    <View
      className="mb-2 rounded-xl border border-outline-200 bg-background-0 p-3"
      accessible
      accessibilityLabel={[name, shift, window, source, t(STATE_KEYS[state])].filter((part) => !!part).join(', ')}
      testID={`on-duty-segment-${segment.UserId}-${segment.StartsOnUtc}`}
    >
      <HStack className="items-center justify-between">
        <Text className="mr-2 flex-1 font-semibold text-typography-900" numberOfLines={1}>
          {name}
        </Text>
        <View className={`rounded-full border px-2 py-0.5 ${STATE_CLASSES[state].box}`} testID={`on-duty-state-${state}`}>
          <Text size="xs" className={`font-semibold ${STATE_CLASSES[state].text}`} numberOfLines={1}>
            {t(STATE_KEYS[state])}
          </Text>
        </View>
      </HStack>
      <Text size="sm" className="mt-1 text-typography-700">
        {shift ? `${shift} · ${window}` : window}
      </Text>
      <Text size="xs" className="mt-0.5 text-typography-500">
        {source}
      </Text>
    </View>
  );
};

const groupLabel = (group: OnDutyGroup, t: (key: string) => string): string =>
  group.label ?? (group.kind === 'crew' ? t('shift_roster.source.static_crew') : group.kind === 'shift' ? t('shift_roster.unnamed_shift') : t('shift_roster.source.other'));

function OnDutyContent() {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const zoneId = useDepartmentTimeZone();
  const today = useDepartmentToday();
  const now = useRosterClock();
  const { isPhone } = useFormFactor();
  const window = useMemo(() => onDutyWindow(today), [today]);
  const key = rosterKey(window);
  const roster = useShiftRosterStore((state) => state.rosters[key] ?? null);
  const readAt = useShiftRosterStore((state) => state.readAt[key] ?? null);
  const failure = useShiftRosterStore((state) => state.failed[key] ?? null);
  const unavailable = useShiftRosterStore((state) => state.availability === 'unavailable');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback((bypassCache: boolean) => useShiftRosterStore.getState().fetchRoster(window, { bypassCache }), [window]);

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

  const groups = useMemo(() => (roster ? groupOnDutyNow(roster.Segments, now) : []), [roster, now]);
  const later = useMemo(() => (roster ? startingLaterToday(roster.Segments, now, today, zoneId) : []), [roster, now, today, zoneId]);
  const onNowCount = useMemo(() => onDutyMemberCount(groups.flatMap((group) => group.segments)), [groups]);

  const toolbar = (
    <HStack className="mb-3 items-center justify-between">
      <Text className="mr-2 flex-1 text-xs text-typography-500" testID="on-duty-summary">
        {roster ? t('shift_roster.on_duty.summary', { count: onNowCount }) : t('shift_roster.on_duty.subtitle')}
      </Text>
      <Pressable onPress={() => void refresh()} accessibilityRole="button" accessibilityLabel={t('common.refresh')} className="min-h-[44px] min-w-[44px] items-center justify-center" testID="on-duty-refresh">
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
    if (!roster) {
      if (unavailable) {
        return <ZeroState heading={t('shift_roster.unavailable')} description={t('shift_roster.unavailable_description')} icon={CalendarX} onRetry={refresh} testID="on-duty-unavailable" />;
      }

      // A failed read with nothing kept is an error, never an empty roster (SF-13).
      if (failure) {
        return <ZeroState heading={t('shift_roster.load_failed')} description={t('shift_roster.load_failed_description')} isError onRetry={refresh} testID="on-duty-error" />;
      }

      return <Loading text={t('shift_roster.on_duty.loading')} testID="on-duty-loading" />;
    }

    if (groups.length === 0 && later.length === 0) {
      return <ZeroState heading={t('shift_roster.on_duty.empty')} description={t('shift_roster.on_duty.empty_description')} icon={CalendarCheck} onRetry={refresh} testID="on-duty-empty" />;
    }

    const onNow = (
      <VStack className={isPhone ? 'mb-4' : 'mr-4 flex-1'} testID="on-duty-now">
        <Text className="mb-2 font-semibold text-typography-900" accessibilityRole="header">
          {t('shift_roster.on_duty.on_now')}
        </Text>
        {groups.length === 0 ? (
          <Text size="sm" className="mb-2 text-typography-500" testID="on-duty-now-none">
            {t('shift_roster.on_duty.on_now_none')}
          </Text>
        ) : null}
        {groups.map((group) => (
          <View key={group.key} className="mb-3" testID={`on-duty-group-${group.key}`}>
            <Text size="sm" className="mb-1 font-semibold text-typography-700">
              {t('shift_roster.on_duty.group', { name: groupLabel(group, t), count: onDutyMemberCount(group.segments) })}
            </Text>
            {group.segments.map((segment) => (
              <SegmentRow key={`${segment.UserId}-${segment.StartsOnUtc}-${segment.Source}`} segment={segment} zoneId={zoneId} />
            ))}
          </View>
        ))}
      </VStack>
    );

    const laterToday = (
      <VStack className={isPhone ? '' : 'flex-1'} testID="on-duty-later">
        <Text className="mb-2 font-semibold text-typography-900" accessibilityRole="header">
          {t('shift_roster.on_duty.later_today')}
        </Text>
        {later.length === 0 ? (
          <Text size="sm" className="text-typography-500" testID="on-duty-later-none">
            {t('shift_roster.on_duty.later_none')}
          </Text>
        ) : null}
        {later.map((segment) => (
          <SegmentRow key={`${segment.UserId}-${segment.StartsOnUtc}-${segment.Source}`} segment={segment} zoneId={zoneId} showShift />
        ))}
      </VStack>
    );

    // A tablet or a desk screen shows both lists side by side; a phone stacks them.
    return (
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />} testID="on-duty-list">
        <RosterStaleBanner readAt={readAt} failed={!!failure} zoneId={zoneId} testID="on-duty-stale" />
        {isPhone ? (
          <>
            {onNow}
            {laterToday}
          </>
        ) : (
          <HStack className="items-start" testID="on-duty-columns">
            {onNow}
            {laterToday}
          </HStack>
        )}
      </ScrollView>
    );
  };

  return (
    <View className="flex-1 bg-background-50 px-4 pt-4" testID="on-duty-screen">
      {toolbar}
      <View className="flex-1">{content()}</View>
    </View>
  );
}

/**
 * On duty (`/on-duty`, Dispatch, Shifts SM2 §5.4): who is on now from the resolved roster (every source: standing roster, sign-ups,
 * trades, static crews, holdovers), each shift or crew together, with Off and waiting-for-approval marked, and who still starts later
 * today, all in the department's zone. Read again on every roster change and after a hub rejoin; kept for offline reads (shown stale).
 * Behind `Shifts.Workspace`.
 */
export default function OnDutyScreen() {
  return (
    <ShiftsWorkspaceGate>
      <OnDutyContent />
    </ShiftsWorkspaceGate>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 32 },
});
