import type { ShiftBoardFailureCode } from '@resgrid/data';
import {
  SHIFT_BOARD_ERRORS,
  ShiftBoardAssignmentType,
  type ShiftBoardData,
  type ShiftBoardDay,
  type ShiftBoardDayGroup,
  type ShiftBoardMember,
  type ShiftBoardPoolMember,
  ShiftBoardScope,
  type ShiftBoardScopeValue,
  type ShiftBoardShift,
} from '@resgrid/models';

// The day board's reading of a `ShiftBoard/GetBoardDay` answer (Shifts SM2 §5.4 Responder): which day and shift it is, who may change
// it, each group's open needs and members, and who in the department pool can still be added. Pure, so the screen and tests share it.

type Translate = (key: string, options?: Record<string, string | number>) => string;

/** "No group": the board's group 0. */
export const NO_GROUP = 0;

/** Every reason a board write can fail, Core's codes first. */
export const SHIFT_BOARD_FAILURE_CODES: readonly ShiftBoardFailureCode[] = [...SHIFT_BOARD_ERRORS, 'network', 'unavailable', 'unknown'];

/** The translated message of a failed write. */
export const shiftBoardErrorKey = (code: ShiftBoardFailureCode | null | undefined): string => `shift_board.error.${code ?? 'unknown'}`;

/** The two scopes every write asks for, in the order shown. */
export const SHIFT_BOARD_SCOPES: readonly { value: ShiftBoardScopeValue; labelKey: string; helpKey: string }[] = [
  { value: ShiftBoardScope.DayOnly, labelKey: 'shift_board.scope.day_only', helpKey: 'shift_board.scope.day_only_help' },
  { value: ShiftBoardScope.FromThisDayOn, labelKey: 'shift_board.scope.from_this_day_on', helpKey: 'shift_board.scope.from_this_day_on_help' },
];

/**
 * The scopes a change on this shift can take: "From this day on" edits the standing roster, which only an assigned shift has (Core answers
 * `not_assigned_shift` for a sign-up shift), so a sign-up shift offers "This day only" alone.
 */
export const boardScopes = (shift: ShiftBoardShift | null | undefined): readonly { value: ShiftBoardScopeValue; labelKey: string; helpKey: string }[] =>
  shift?.AssignmentType === ShiftBoardAssignmentType.Assigned ? SHIFT_BOARD_SCOPES : SHIFT_BOARD_SCOPES.filter((option) => option.value === ShiftBoardScope.DayOnly);

/** The day the board was asked for (a GetBoardDay answer carries one; another id in it is never shown as this day). */
export const boardDay = (board: ShiftBoardData | null | undefined, shiftDayId: string): ShiftBoardDay | null => board?.Days.find((day) => String(day.ShiftDayId) === shiftDayId) ?? null;

/** The day's shift. */
export const boardShift = (board: ShiftBoardData, day: ShiftBoardDay): ShiftBoardShift | null => board.Shifts.find((shift) => shift.ShiftId === day.ShiftId) ?? null;

/** Whether the caller may change anything on the day: a supervisor of the shift or of one of its groups, and the day not past. */
export const canChangeDay = (board: ShiftBoardData, day: ShiftBoardDay, shift: ShiftBoardShift | null): boolean =>
  !day.IsPast && board.CanManage && !!shift && (shift.CanManage || shift.Groups.some((group) => group.CanManage));

/** Whether the caller may change one group of the day (no group: shift supervisors only). */
export const canChangeGroup = (board: ShiftBoardData, day: ShiftBoardDay, shift: ShiftBoardShift | null, groupId: number | null | undefined): boolean => {
  if (!canChangeDay(board, day, shift) || !shift) return false;

  if (shift.CanManage) return true;

  return !!groupId && shift.Groups.some((group) => group.GroupId === groupId && group.CanManage);
};

/** A group's name; "No group" for group 0 and a placeholder for a group the board does not name. */
export const boardGroupName = (board: ShiftBoardData, groupId: number | null | undefined, t: Translate): string => {
  if (!groupId) return t('shift_board.no_group');

  const name =
    board.Groups.find((group) => group.GroupId === groupId)?.Name?.trim() ??
    board.Shifts.flatMap((shift) => shift.Groups)
      .find((group) => group.GroupId === groupId)
      ?.Name?.trim();

  return name || t('shift_board.unnamed_group');
};

/** A role's name, or nothing when the board does not name it. */
export const boardRoleName = (board: ShiftBoardData, roleId: number): string => board.Roles.find((role) => role.RoleId === roleId)?.Name?.trim() ?? '';

/** A member's name, or a placeholder. */
export const boardMemberName = (member: { Name?: string | null }, t: Translate): string => member.Name?.trim() || t('shift_board.unnamed_member');

/** The day's groups, named groups by name and "No group" last; members in name order. */
export const sortedDayGroups = (board: ShiftBoardData, day: ShiftBoardDay, t: Translate): ShiftBoardDayGroup[] =>
  [...day.Groups]
    .sort((a, b) => (a.GroupId === NO_GROUP ? 1 : 0) - (b.GroupId === NO_GROUP ? 1 : 0) || boardGroupName(board, a.GroupId, t).localeCompare(boardGroupName(board, b.GroupId, t)))
    .map((group) => ({ ...group, Members: [...group.Members].sort((a, b) => boardMemberName(a, t).localeCompare(boardMemberName(b, t))) }));

/** A group's open role needs ("Engineer", 1); roles the board does not name read as "Role". */
export const openGroupNeeds = (board: ShiftBoardData, group: ShiftBoardDayGroup, t: Translate): { roleId: number; label: string; needed: number }[] =>
  group.Needs.filter((need) => need.Needed > 0).map((need) => ({ roleId: need.RoleId, label: boardRoleName(board, need.RoleId) || t('shift_board.unnamed_role'), needed: need.Needed }));

/** Members already on the day (any group). */
export const membersOnDay = (day: ShiftBoardDay): Set<string> => new Set(day.Groups.flatMap((group) => group.Members.map((member) => member.UserId)));

/**
 * Pool members who can still be added to the day: not on it already and not hidden, matching the search (name, any case), the group's
 * own members first.
 */
export const poolCandidates = (board: ShiftBoardData, day: ShiftBoardDay, query: string, groupId: number | null | undefined, t: Translate): ShiftBoardPoolMember[] => {
  const onDay = membersOnDay(day);
  const needle = query.trim().toLocaleLowerCase();

  return board.Members.filter((member) => !member.Hidden && !onDay.has(member.UserId) && (!needle || boardMemberName(member, t).toLocaleLowerCase().includes(needle))).sort(
    (a, b) => (groupId && a.GroupId === groupId ? 0 : 1) - (groupId && b.GroupId === groupId ? 0 : 1) || boardMemberName(a, t).localeCompare(boardMemberName(b, t))
  );
};

/** What a member's badges say: waiting for approval, Off (leave, never its type), on a trade. */
export const memberBadges = (member: Pick<ShiftBoardMember, 'Pending' | 'OnLeave' | 'TradedFromUserId'>): ('pending' | 'off' | 'traded')[] => [
  ...(member.Pending ? (['pending'] as const) : []),
  ...(member.OnLeave ? (['off'] as const) : []),
  ...(member.TradedFromUserId ? (['traded'] as const) : []),
];

/** A member's role names, joined. */
export const memberRoles = (board: ShiftBoardData, roleIds: readonly number[]): string => roleIds.flatMap((roleId) => boardRoleName(board, roleId) || []).join(', ');

/** Groups a member can be moved to: the groups the caller may change, other than the member's own. */
export const moveTargets = (board: ShiftBoardData, day: ShiftBoardDay, shift: ShiftBoardShift | null, fromGroupId: number | null | undefined): number[] => {
  const ids = new Set<number>([...(shift?.Groups.map((group) => group.GroupId) ?? []), ...day.Groups.map((group) => group.GroupId)]);

  return [...ids].filter((groupId) => groupId !== (fromGroupId ?? NO_GROUP) && canChangeGroup(board, day, shift, groupId === NO_GROUP ? null : groupId));
};

/** Groups a pool member can be added to (the ones the caller may change), the member's own group first. */
export const assignTargets = (board: ShiftBoardData, day: ShiftBoardDay, shift: ShiftBoardShift | null, memberGroupId: number | null | undefined): number[] =>
  moveTargets(board, day, shift, -1).sort((a, b) => (a === memberGroupId ? 0 : 1) - (b === memberGroupId ? 0 : 1));

/** Whether a `shiftRosterUpdated` ping is about this day: its own id, or a shift-wide change (no id). */
export const rosterPingMatches = (id: string | null | undefined, shiftDayId: string): boolean => !id || id === shiftDayId;
