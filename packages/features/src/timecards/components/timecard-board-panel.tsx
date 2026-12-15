import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { timePayErrorCode, useTimecardsStore } from '@resgrid/data';
import { type ChipOption, OptionChips } from '@resgrid/features/calls';
import { useTranslation } from '@resgrid/i18n';
import { TimecardState, type WorkforceTimecardBoardRow } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonSpinner, ButtonText, HStack, Loading, Pressable, RefreshFailedNotice, showToast, Text, useThemeColors, View, VStack, ZeroState } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight, ClipboardCheck } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { formatHours, formatPeriod, localDateOf, timecardErrorKey, timecardStateAction, timecardStateKey } from '../lib/timecard-format';
import { timecardRoutes } from '../routes';
import { TimecardScroll } from './timecard-scroll';

interface BoardRowProps {
  row: WorkforceTimecardBoardRow;
  onOpen: (row: WorkforceTimecardBoardRow) => void;
}

/** One seated member on the board: hours, findings and state; a member with a card opens it (the rate and cost estimate show on the card, in its currency). */
const BoardRow: React.FC<BoardRowProps> = ({ row, onOpen }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const locale = i18n.language;
  const hasCard = Boolean(row.TimecardId);

  const details = [
    t('timecards.hours_value', { hours: formatHours(row.TotalHours, locale) }),
    row.OvertimeHours + row.DoubleTimeHours > 0 ? t('timecards.board.overtime', { hours: formatHours(row.OvertimeHours + row.DoubleTimeHours, locale) }) : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const content = (
    <HStack space="sm" className="min-h-[56px] items-center rounded-lg border border-outline-100 bg-background-0 p-3">
      <VStack className="flex-1">
        <Text size="sm" className="font-semibold text-typography-900">
          {row.Name || t('timecards.board.member')}
        </Text>
        {row.GroupName ? (
          <Text size="xs" className="text-typography-500">
            {row.GroupName}
          </Text>
        ) : null}
        <Text size="xs" className="text-typography-700">
          {hasCard ? details : t('timecards.board.no_card')}
        </Text>
        {row.FindingCount > 0 ? (
          <Text size="xs" className={row.BlockingCount > 0 ? 'text-error-600' : 'text-warning-700'} testID={`timecard-board-findings-${row.UserId}`}>
            {row.BlockingCount > 0 ? t('timecards.board.blocking', { count: row.BlockingCount }) : t('timecards.board.findings', { count: row.FindingCount })}
          </Text>
        ) : null}
      </VStack>
      {hasCard ? (
        <Badge action={timecardStateAction(row.State)} size="sm">
          <BadgeText>{t(timecardStateKey(row.State))}</BadgeText>
        </Badge>
      ) : null}
      {hasCard ? (
        <View>
          <ChevronRight size={18} color={colors.textMuted} />
        </View>
      ) : null}
    </HStack>
  );

  return hasCard ? (
    <Pressable onPress={() => onOpen(row)} accessibilityRole="button" accessibilityLabel={row.Name || t('timecards.board.member')} className="mb-2" testID={`timecard-board-row-${row.UserId}`}>
      {content}
    </Pressable>
  ) : (
    <View className="mb-2" testID={`timecard-board-row-${row.UserId}`}>
      {content}
    </View>
  );
};

/** Cards waiting on the supervisor first, then the rest in the server's order (by name). */
const boardOrder = (rows: readonly WorkforceTimecardBoardRow[]): WorkforceTimecardBoardRow[] => [
  ...rows.filter((row) => row.State === TimecardState.Submitted),
  ...rows.filter((row) => row.State !== TimecardState.Submitted),
];

/**
 * Approvals: the period board for the supervisor's scope (every seated member, hours, findings and state), by pay calendar and period;
 * a card opens for approval, return, overrides and punch corrections. Build timecards makes the cards a period is still missing.
 */
export const TimecardBoardPanel: React.FC = () => {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const colors = useThemeColors();
  const locale = i18n.language;
  const board = useTimecardsStore((state) => state.board);
  const isLoading = useTimecardsStore((state) => state.loading.board === true);
  const loadError = useTimecardsStore((state) => state.errors.board ?? null);
  // Building cards is a write the server takes only from a seated, writable approver (GetAccess HoldsSeat, not ReadOnly).
  const canBuild = useTimecardsStore((state) => state.access?.HoldsSeat === true && state.access.ReadOnly !== true);
  const [building, setBuilding] = useState(false);

  const load = useCallback(async () => {
    await useTimecardsStore.getState().fetchBoard(undefined, { bypassCache: true });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(() => boardOrder(board?.Rows ?? []), [board?.Rows]);
  const calendarOptions: ChipOption<string>[] = useMemo(() => (board?.Calendars ?? []).map((calendar) => ({ value: calendar.Id, label: calendar.Name || calendar.Id })), [board?.Calendars]);

  const moveTo = (date: string | null | undefined) => {
    const day = localDateOf(date);

    if (day) void useTimecardsStore.getState().fetchBoard({ date: day }, { bypassCache: true });
  };

  const build = async () => {
    if (building) return;
    setBuilding(true);

    try {
      if (await useTimecardsStore.getState().generateBoard()) showToast('success', t('timecards.done.built'));
      else showToast('error', t(timecardErrorKey(timePayErrorCode(useTimecardsStore.getState().actionError))));
    } finally {
      setBuilding(false);
    }
  };

  if (!board) {
    return (
      <TimecardScroll onRefresh={load} testID="timecard-board">
        {loadError === null || isLoading ? (
          <Loading testID="timecard-board-loading" />
        ) : (
          <ZeroState isError icon={ClipboardCheck} heading={t(timecardErrorKey(timePayErrorCode(loadError)))} onRetry={load} testID="timecard-board-failed" />
        )}
      </TimecardScroll>
    );
  }

  const waiting = rows.filter((row) => row.State === TimecardState.Submitted).length;
  const missingCards = rows.some((row) => !row.TimecardId);

  return (
    <TimecardScroll onRefresh={load} testID="timecard-board">
      {loadError !== null && !isLoading ? <RefreshFailedNotice message={t('timecards.load_failed')} onRetry={load} testID="timecard-board-refresh-failed" /> : null}
      <VStack space="sm" className="mb-3">
        {calendarOptions.length > 1 ? (
          <OptionChips
            options={calendarOptions}
            selected={board.Calendar?.Id ? [board.Calendar.Id] : []}
            onToggle={(payCalendarId) => void useTimecardsStore.getState().fetchBoard({ payCalendarId, date: null }, { bypassCache: true })}
            scroll
            accessibilityLabel={t('timecards.board.calendar')}
            testID="timecard-board-calendars"
          />
        ) : null}
        <HStack space="sm" className="items-center" testID="timecard-board-period">
          <Button
            size="sm"
            variant="outline"
            action="secondary"
            className="min-h-[44px]"
            onPress={() => moveTo(board.PreviousPeriodStart)}
            accessibilityLabel={t('timecards.previous_period')}
            testID="timecard-board-previous"
          >
            <View>
              <ChevronLeft size={16} color={colors.text} />
            </View>
          </Button>
          <Text className="flex-1 text-center font-semibold text-typography-900" accessibilityRole="header">
            {formatPeriod(board.PeriodStart, board.PeriodEnd, locale)}
          </Text>
          <Button size="sm" variant="outline" action="secondary" className="min-h-[44px]" onPress={() => moveTo(board.NextPeriodStart)} accessibilityLabel={t('timecards.next_period')} testID="timecard-board-next">
            <View>
              <ChevronRight size={16} color={colors.text} />
            </View>
          </Button>
        </HStack>
        {waiting > 0 ? (
          <Text size="sm" className="text-typography-700" testID="timecard-board-waiting">
            {t('timecards.board.waiting', { count: waiting })}
          </Text>
        ) : null}
        <Text size="xs" className="text-typography-500">
          {t('timecards.calculated_note')}
        </Text>
      </VStack>

      {!board.IsConfigured ? <ZeroState icon={ClipboardCheck} heading={t('timecards.not_configured')} onRetry={load} testID="timecard-board-not-configured" /> : null}
      {board.IsConfigured && rows.length === 0 ? <ZeroState icon={ClipboardCheck} heading={t('timecards.board.empty')} onRetry={load} testID="timecard-board-empty" /> : null}
      {board.IsConfigured && missingCards && canBuild ? (
        <Button variant="outline" className="mb-3 min-h-[44px]" onPress={() => void build()} isDisabled={building} accessibilityState={{ disabled: building, busy: building }} testID="timecard-board-build">
          {building ? <ButtonSpinner /> : null}
          <ButtonText>{t('timecards.board.build')}</ButtonText>
        </Button>
      ) : null}
      {rows.map((row) => (
        <BoardRow key={row.UserId} row={row} onOpen={(open) => (open.TimecardId ? pushRoutePath(router, timecardRoutes.detail(open.TimecardId)) : undefined)} />
      ))}
    </TimecardScroll>
  );
};
