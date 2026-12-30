import { securityStore } from '@resgrid/auth';
import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { type TimeOffRange, useTimeOffStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { TIME_OFF_MAX_RANGE_DAYS, type TimeOffEmployeeOffResultData, type TimeOffRequestResultData, TimeOffRequestState } from '@resgrid/models';
import { Badge, BadgeText, DateTimeField, Fab, HStack, SharedTabs, type TabItem, Text, useFabListPadding, useRouteTab, useThemeColors, View, VStack } from '@resgrid/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { Plus } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { TimeOffConfirmSheet } from '../components/time-off-confirm-sheet';
import { TimeOffGate } from '../components/time-off-gate';
import { TimeOffList, TimeOffSectionHeader } from '../components/time-off-list';
import { TimeOffRow, TimeOffTypeDot } from '../components/time-off-row';
import { type TimeOffActionKind, useTimeOffAction } from '../hooks/use-time-off-action';
import { addLocalDays, departmentToday, formatLocalDate, formatTimeOffDates, groupEmployeesOffByDay, localDaySpan, sectionMyTimeOff, timeOffStateKey, timeOffTypeLabel } from '../lib/time-off-format';
import { timeOffRoutes, type TimeOffTab } from '../routes';

const ALL_TABS: readonly TimeOffTab[] = ['mine', 'off', 'approvals'];
const MEMBER_TABS: readonly TimeOffTab[] = ['mine', 'off'];

const TAB_TITLES: Record<TimeOffTab, string> = { mine: 'time_off.tab_mine', off: 'time_off.tab_off', approvals: 'time_off.tab_approvals' };

/** The default Who's off window: today and the 13 days after (Core's own default). */
const WHO_IS_OFF_DAYS = 14;

const TIME_OPTIONS: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };

const EmployeeOffRow: React.FC<{ entry: TimeOffEmployeeOffResultData; date: string; timeZone: string | null }> = ({ entry, date, timeZone }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const type = timeOffTypeLabel(t, entry.TypeName);
  // A partial day shows its hours on its own day; a multi-day request says which of its days this is not (the day header does).
  const hours = entry.IsPartial ? `${formatUtcInDepartmentTime(entry.StartsOnUtc, timeZone, TIME_OPTIONS, locale)} – ${formatUtcInDepartmentTime(entry.EndsOnUtc, timeZone, TIME_OPTIONS, locale)}` : '';
  const details = [entry.GroupName, type === entry.MemberName ? '' : type, hours].filter(Boolean).join(' · ');

  return (
    <HStack space="sm" className="mb-2 min-h-[44px] items-center rounded-lg border border-outline-100 bg-background-0 p-3" testID={`time-off-off-${date}-${entry.TimeOffRequestId}`}>
      <TimeOffTypeDot color={entry.TypeColor} />
      <VStack className="flex-1">
        <Text size="sm" className="font-semibold text-typography-900">
          {entry.MemberName || t('time_off.off')}
        </Text>
        {details ? (
          <Text size="xs" className="text-typography-600">
            {details}
          </Text>
        ) : null}
      </VStack>
      {entry.State === TimeOffRequestState.Pending ? (
        <Badge action="warning" size="sm" testID={`time-off-off-pending-${entry.TimeOffRequestId}`}>
          <BadgeText>{t(timeOffStateKey(entry.State))}</BadgeText>
        </Badge>
      ) : null}
    </HStack>
  );
};

function TimeOffContent() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const fabListPadding = useFabListPadding();
  const locale = i18n.language;
  const mine = useTimeOffStore((state) => state.mine);
  const queue = useTimeOffStore((state) => state.queue);
  const employeesOff = useTimeOffStore((state) => state.employeesOff);
  const offRange = useTimeOffStore((state) => state.offRange);
  const loading = useTimeOffStore((state) => state.loading);
  const errors = useTimeOffStore((state) => state.errors);
  const fetchedAt = useTimeOffStore((state) => state.fetchedAt);
  const canApproveRight = securityStore((state) => state.rights?.CanApproveTimeOff === true);
  // Approvers (the right) see the queue; so does anyone the queue has rows for (a policy or backup approver without the right).
  const showApprovals = canApproveRight || queue.length > 0;
  const tabs = showApprovals ? ALL_TABS : MEMBER_TABS;
  const tabKeys = useMemo(() => tabs.map((key) => ({ key })), [tabs]);
  const routeTab = useRouteTab(tabKeys);
  const tab = tabs[routeTab.activeIndex] ?? 'mine';
  const today = departmentToday(timeZone);
  const [from, setFrom] = useState(() => offRange?.from ?? today);
  const [to, setTo] = useState(() => offRange?.to ?? addLocalDays(today, WHO_IS_OFF_DAYS - 1));
  const [pending, setPending] = useState<{ kind: TimeOffActionKind; row: TimeOffRequestResultData } | null>(null);
  const action = useTimeOffAction();

  const span = localDaySpan(from, to);
  const rangeProblem = span === 0 ? 'time_off.form.end_before_start' : span > TIME_OFF_MAX_RANGE_DAYS ? 'time_off.range_too_long' : null;
  const range: TimeOffRange | null = useMemo(() => (rangeProblem ? null : { from, to }), [from, to, rangeProblem]);

  const loadMine = useCallback(async () => {
    await useTimeOffStore.getState().fetchMine();
  }, []);

  const loadQueue = useCallback(async () => {
    await useTimeOffStore.getState().fetchQueue();
  }, []);

  const loadOff = useCallback(async () => {
    if (range) await useTimeOffStore.getState().fetchEmployeesOff(range);
  }, [range]);

  // Every visit reads my requests and the queue again (the queue decides whether Approvals shows at all).
  useFocusEffect(
    useCallback(() => {
      void loadMine();
      void loadQueue();
    }, [loadMine, loadQueue])
  );

  useEffect(() => {
    if (tab === 'off') void loadOff();
  }, [tab, loadOff]);

  const open = useCallback((requestId: number) => pushRoutePath(router, timeOffRoutes.detail(requestId)), [router]);
  const sections = useMemo(() => sectionMyTimeOff(mine, today), [mine, today]);
  const days = useMemo(() => (offRange ? groupEmployeesOffByDay(employeesOff, offRange.from, offRange.to) : []), [employeesOff, offRange]);
  const subject = pending ? `${timeOffTypeLabel(t, pending.row.TypeName)} · ${formatTimeOffDates(pending.row, timeZone, locale)}` : '';

  const confirm = async (note: string) => {
    if (!pending) return;
    const outcome = await action.run(pending.kind, pending.row.TimeOffRequestId, note);

    if (outcome.success || outcome.refusal !== 'network') setPending(null);
  };

  const minePanel = (
    <TimeOffList
      isEmpty={mine.length === 0}
      isLoading={loading.mine === true || (fetchedAt.mine === undefined && (errors.mine ?? null) === null)}
      loadFailed={(errors.mine ?? null) !== null}
      emptyText={t('time_off.none_mine')}
      onRefresh={loadMine}
      bottomPadding={fabListPadding}
      testID="time-off-mine"
    >
      {sections.upcoming.length > 0 ? <TimeOffSectionHeader title={t('time_off.upcoming')} testID="time-off-upcoming" /> : null}
      {sections.upcoming.map((row) => (
        <TimeOffRow key={row.TimeOffRequestId} row={row} onOpen={open} onAction={(kind, target) => setPending({ kind, row: target })} busy={action.busy !== null} />
      ))}
      {sections.past.length > 0 ? <TimeOffSectionHeader title={t('time_off.past')} testID="time-off-past" /> : null}
      {sections.past.map((row) => (
        <TimeOffRow key={row.TimeOffRequestId} row={row} onOpen={open} onAction={(kind, target) => setPending({ kind, row: target })} busy={action.busy !== null} />
      ))}
    </TimeOffList>
  );

  const offPanel = (
    <TimeOffList
      isEmpty={days.length === 0}
      isLoading={loading.off === true}
      loadFailed={(errors.off ?? null) !== null}
      emptyText={t('time_off.none_off')}
      onRefresh={loadOff}
      header={
        <VStack space="xs" className="mb-2" testID="time-off-off-range">
          <HStack space="sm">
            <View style={styles.rangeField}>
              <DateTimeField mode="date" label={t('time_off.form.from')} value={from} onChange={setFrom} clearable={false} timeZone={timeZone} testID="time-off-off-from" />
            </View>
            <View style={styles.rangeField}>
              <DateTimeField mode="date" label={t('time_off.form.to')} value={to} onChange={setTo} clearable={false} timeZone={timeZone} testID="time-off-off-to" />
            </View>
          </HStack>
          {rangeProblem ? (
            <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="time-off-off-range-problem">
              {t(rangeProblem, { days: TIME_OFF_MAX_RANGE_DAYS })}
            </Text>
          ) : null}
        </VStack>
      }
      testID="time-off-off"
    >
      {days.map((day) => (
        <VStack key={day.date} testID={`time-off-day-${day.date}`}>
          <TimeOffSectionHeader title={formatLocalDate(day.date, locale, { weekday: 'long', month: 'long', day: 'numeric' })} />
          {day.entries.map((entry) => (
            <EmployeeOffRow key={entry.TimeOffRequestId} entry={entry} date={day.date} timeZone={timeZone} />
          ))}
        </VStack>
      ))}
    </TimeOffList>
  );

  const approvalsPanel = (
    <TimeOffList isEmpty={queue.length === 0} isLoading={loading.queue === true} loadFailed={(errors.queue ?? null) !== null} emptyText={t('time_off.none_queue')} onRefresh={loadQueue} testID="time-off-approvals">
      {queue.map((row) => (
        <TimeOffRow key={row.TimeOffRequestId} row={row} showMember onOpen={open} />
      ))}
    </TimeOffList>
  );

  const items: TabItem[] = tabs.map((key) => ({
    key,
    title: TAB_TITLES[key],
    badge: key === 'approvals' && queue.length > 0 ? queue.length : undefined,
    content: key === 'mine' ? minePanel : key === 'off' ? offPanel : approvalsPanel,
  }));

  return (
    <View style={styles.fill} className="bg-background-50" testID="time-off-screen">
      <SharedTabs tabs={items} activeIndex={routeTab.activeIndex} onChange={routeTab.selectIndex} variant="pills" className="flex-1" tabStyle={styles.tab} />
      {tab === 'mine' ? (
        <Fab size="lg" placement="bottom right" onPress={() => router.push(timeOffRoutes.create())} accessibilityLabel={t('time_off.request')} testID="time-off-new">
          <View>
            <Plus size={24} color={colors.textInverse} />
          </View>
        </Fab>
      ) : null}
      <TimeOffConfirmSheet action={pending?.kind ?? null} subject={subject} busy={action.busy !== null} onConfirm={(note) => void confirm(note)} onClose={() => setPending(null)} />
    </View>
  );
}

/**
 * Time off (Shifts SM4, Responder): My time off (upcoming and past, each with its state and the Withdraw / Cancel / End early its
 * flags offer), Who's off (a date range, grouped by day; a type only where the caller may see it) and, for approvers, the queue
 * of pending requests oldest first. Online only; hidden while the department's Shifts.TimeOff flag is off.
 */
export default function TimeOffScreen() {
  return (
    <TimeOffGate>
      <TimeOffContent />
    </TimeOffGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tab: { minHeight: 44 },
  rangeField: { flex: 1 },
});
