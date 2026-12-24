import { useShiftBoardStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { formatRosterDay, formatRosterWindow, ShiftsWorkspaceGate } from '@resgrid/features/shift-roster';
import { shiftRoutes } from '@resgrid/features/shifts/routes';
import { useTranslation } from '@resgrid/i18n';
import type { ShiftBoardData, ShiftBoardDay, ShiftBoardShift } from '@resgrid/models';
import { HStack, Input, InputField, Loading, Pressable, RefreshControl, ScreenHeader, Text, useFormFactor, usePullToRefresh, View, VStack, ZeroState } from '@resgrid/ui';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { CalendarClock } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { BoardGroupCard } from '../components/board-group-card';
import { type BoardIntent, BoardWriteSheet } from '../components/board-write-sheet';
import { useBoardRefetch } from '../hooks/use-board-refetch';
import { useIsOnline } from '../hooks/use-is-online';
import { boardDay, boardMemberName, boardShift, canChangeDay, canChangeGroup, NO_GROUP, poolCandidates, sortedDayGroups } from '../lib/board-model';

const SHIFT_DAY_ID = /^[1-9]\d{0,9}$/;

const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

/** The route's shift day id when it is a whole number, else null. */
export const readShiftDayBoardParam = (value: string | string[] | undefined): string | null => {
  const id = first(value)?.trim() ?? '';

  return SHIFT_DAY_ID.test(id) ? id : null;
};

interface PoolPanelProps {
  board: ShiftBoardData;
  day: ShiftBoardDay;
  onPick: BoardIntentHandler;
}

type BoardIntentHandler = (intent: BoardIntent) => void;

/** Tablet: the department pool beside the groups (search, then tap a member to add them). */
const PoolPanel: React.FC<PoolPanelProps> = ({ board, day, onPick }) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const candidates = useMemo(() => poolCandidates(board, day, query, null, t), [board, day, query, t]);

  return (
    <VStack space="sm" className="rounded-xl border border-outline-200 bg-background-0 p-4" testID="shift-day-board-pool">
      <Text className="text-base font-semibold text-typography-900" accessibilityRole="header">
        {t('shift_board.pool_title')}
      </Text>
      <Input className="min-h-[44px]">
        <InputField value={query} onChangeText={setQuery} placeholder={t('shift_board.search_pool')} accessibilityLabel={t('shift_board.search_pool')} testID="shift-day-board-pool-panel-search" />
      </Input>
      {candidates.length === 0 ? (
        <Text size="sm" className="text-typography-500">
          {t('shift_board.pool_empty')}
        </Text>
      ) : (
        candidates.map((member) => (
          <Pressable
            key={member.UserId}
            onPress={() => onPick({ kind: 'pool', member })}
            accessibilityRole="button"
            accessibilityHint={t('shift_board.pool_hint')}
            className="min-h-[44px] justify-center border-b border-outline-100 py-2"
            testID={`shift-day-board-pool-panel-${member.UserId}`}
          >
            <Text className="text-typography-900">{boardMemberName(member, t)}</Text>
          </Pressable>
        ))
      )}
    </VStack>
  );
};

interface BoardBodyProps {
  board: ShiftBoardData;
  day: ShiftBoardDay;
  shift: ShiftBoardShift | null;
  online: boolean;
  onIntent: BoardIntentHandler;
  onRetry: () => Promise<void>;
}

const BoardBody: React.FC<BoardBodyProps> = ({ board, day, shift, online, onIntent, onRetry }) => {
  const { t, i18n } = useTranslation();
  const departmentZone = useDepartmentTimeZone();
  const { isPhone } = useFormFactor();
  const zone = board.TimeZone?.trim() || departmentZone;
  const groups = sortedDayGroups(board, day, t);
  const changeable = canChangeDay(board, day, shift);
  const writable = changeable && online;
  const notice = day.IsPast ? 'shift_board.read_only_past' : !changeable ? 'shift_board.read_only_not_allowed' : !online ? 'shift_board.offline' : null;
  const twoColumns = !isPhone && writable;

  const groupList =
    groups.length === 0 ? (
      <ZeroState icon={CalendarClock} heading={t('shift_board.no_groups')} onRetry={onRetry} viewClassName="w-full p-6" testID="shift-day-board-empty" />
    ) : (
      groups.map((group) => (
        <BoardGroupCard
          key={group.GroupId}
          board={board}
          group={group}
          writable={writable ? canChangeGroup(board, day, shift, group.GroupId === NO_GROUP ? null : group.GroupId) : false}
          onMember={(member) => onIntent({ kind: 'member', member, groupId: group.GroupId })}
          onAdd={twoColumns ? null : () => onIntent({ kind: 'add', groupId: group.GroupId })}
        />
      ))
    );

  return (
    <VStack space="md">
      <VStack space="xs" testID="shift-day-board-summary">
        <Text className="text-base font-semibold text-typography-900">{formatRosterDay(day.Date, i18n.language, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</Text>
        <Text size="sm" className="text-typography-700" testID="shift-day-board-window">
          {formatRosterWindow(day.StartsOnUtc, day.EndsOnUtc, zone, t, i18n.language)}
        </Text>
        <HStack space="md" className="flex-wrap">
          <Text size="sm" className={day.OpenSlots > 0 ? 'text-warning-700' : 'text-typography-600'} testID="shift-day-board-open-slots">
            {t('shift_board.open_slots', { count: day.OpenSlots })}
          </Text>
          {day.RequiredShortfall > 0 ? (
            <Text size="sm" className="font-medium text-error-700" testID="shift-day-board-shortfall">
              {t('shift_board.required_shortfall', { count: day.RequiredShortfall })}
            </Text>
          ) : null}
        </HStack>
        {!day.IsActive ? (
          <Text size="sm" className="text-typography-600" testID="shift-day-board-inactive">
            {t('shift_board.inactive_day')}
          </Text>
        ) : null}
        {day.LeaveUnavailable ? (
          <Text size="xs" className="text-typography-500" testID="shift-day-board-leave-unavailable">
            {t('shift_board.leave_unavailable')}
          </Text>
        ) : null}
        {notice ? (
          <Text size="sm" className="rounded-lg bg-background-muted p-3 text-typography-700" testID="shift-day-board-notice">
            {t(notice)}
          </Text>
        ) : null}
      </VStack>
      {twoColumns ? (
        <View style={styles.columns}>
          <View style={styles.groupsColumn}>{groupList}</View>
          <View style={styles.poolColumn}>
            <PoolPanel board={board} day={day} onPick={onIntent} />
          </View>
        </View>
      ) : (
        <View>{groupList}</View>
      )}
    </VStack>
  );
};

function BoardContent({ id }: { id: string }) {
  const { t } = useTranslation();
  const board = useShiftBoardStore((state) => state.daysById[id] ?? null);
  const missing = useShiftBoardStore((state) => state.missingDayIds[id] === true);
  const loading = useShiftBoardStore((state) => state.loading.day === true);
  const failed = useShiftBoardStore((state) => (state.errors.day ?? null) !== null);
  const online = useIsOnline();
  const [intent, setIntent] = useState<BoardIntent | null>(null);
  const day = boardDay(board, id);
  const shift = board && day ? boardShift(board, day) : null;

  const load = useCallback(async () => {
    await useShiftBoardStore.getState().fetchDay(id, { bypassCache: true });
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );
  useBoardRefetch(id, load);
  const pull = usePullToRefresh(load);

  const title = shift?.Name?.trim() || t('shift_board.title');

  return (
    <View style={styles.fill} className="bg-background-0" testID="shift-day-board-screen">
      <ScreenHeader title={title} onBack={() => goBackOr(shiftRoutes.list())} testID="shift-day-board-header" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
        {board && day ? (
          <BoardBody board={board} day={day} shift={shift} online={online} onIntent={setIntent} onRetry={load} />
        ) : missing || (board && !day) ? (
          <ZeroState icon={CalendarClock} heading={t('shift_board.not_found')} description={t('shift_board.not_found_description')} onRetry={load} testID="shift-day-board-missing" />
        ) : failed && !loading ? (
          <ZeroState isError icon={CalendarClock} heading={t('shift_board.load_failed')} onRetry={load} testID="shift-day-board-failed" />
        ) : (
          <Loading testID="shift-day-board-loading" />
        )}
      </ScrollView>
      {board && day ? <BoardWriteSheet board={board} day={day} shift={shift} intent={intent} online={online} onClose={() => setIntent(null)} /> : null}
    </View>
  );
}

export interface ShiftDayBoardScreenProps {
  /** Tests and embedding pass the id; the route reads `[id]`. */
  shiftDayId?: string;
}

/**
 * A shift day's board (`/shifts/day/[id]/board`, Shifts SM2 §5.4 Responder supervisors, behind Shifts.Workspace): the day's groups with
 * their open role needs and members (Pending, Off, trades, certification warnings and conflicts), and tap-to-assign, move and remove for
 * this day only or from this day on, with labor-rule reasons. Read-only for a past day or a member who does not supervise the shift or
 * group; online only (a change is sent at once, never queued). Tablets show the department pool beside the groups.
 */
export default function ShiftDayBoardScreen({ shiftDayId }: ShiftDayBoardScreenProps) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = shiftDayId !== undefined ? readShiftDayBoardParam(shiftDayId) : readShiftDayBoardParam(params.id);

  return (
    <ShiftsWorkspaceGate>
      {id ? (
        <BoardContent id={id} />
      ) : (
        <View style={styles.fill} className="bg-background-0">
          <ScreenHeader title={t('shift_board.title')} onBack={() => goBackOr(shiftRoutes.list())} />
          <ZeroState isError icon={CalendarClock} heading={t('shift_board.not_found')} testID="shift-day-board-invalid" />
        </View>
      )}
    </ShiftsWorkspaceGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
  columns: { flexDirection: 'row', alignItems: 'flex-start' },
  // The space between the columns as a margin: `gap` in a StyleSheet is not applied the same on web and Electron.
  groupsColumn: { flex: 3, marginRight: 16 },
  poolColumn: { flex: 2 },
});
