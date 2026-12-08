import { useTranslation } from '@resgrid/i18n';
import type { ShiftBoardData, ShiftBoardDayGroup, ShiftBoardMember } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonText, HStack, Pressable, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { boardGroupName, boardMemberName, memberBadges, memberRoles, openGroupNeeds } from '../lib/board-model';

const BADGE_KEYS = { pending: 'shift_board.badge.pending', off: 'shift_board.badge.off', traded: 'shift_board.badge.traded' } as const;
const BADGE_ACTIONS = { pending: 'warning', off: 'muted', traded: 'info' } as const;

interface MemberRowProps {
  board: ShiftBoardData;
  member: ShiftBoardMember;
  /** Opens the member's actions; null while the group cannot be changed (past day, not a supervisor, offline). */
  onPress: (() => void) | null;
}

const MemberRow: React.FC<MemberRowProps> = ({ board, member, onPress }) => {
  const { t } = useTranslation();
  const name = boardMemberName(member, t);
  const roles = memberRoles(board, member.RoleIds);
  const badges = memberBadges(member);

  const notes = [
    ...member.CertificationWarnings.map((warning) => t('shift_board.cert_warning', { role: memberRoles(board, [warning.RoleId]) || t('shift_board.unnamed_role') })),
    // Core's conflict Kind is a number (RosterConflictKinds); an unnamed overlap reads as "another assignment".
    ...member.Conflicts.map((conflict) => t('shift_board.conflict', { label: conflict.Label?.trim() || t('shift_board.conflict_other') })),
  ];

  const testID = `shift-day-board-member-${member.UserId}`;

  const body = (
    <VStack space="xs" className="flex-1">
      <HStack space="sm" className="flex-wrap items-center">
        <Text className="font-medium text-typography-900">{name}</Text>
        {badges.map((badge) => (
          <Badge key={badge} action={BADGE_ACTIONS[badge]} size="sm" testID={`${testID}-${badge}`}>
            <BadgeText>{t(BADGE_KEYS[badge])}</BadgeText>
          </Badge>
        ))}
      </HStack>
      {roles ? (
        <Text size="xs" className="text-typography-600">
          {roles}
        </Text>
      ) : null}
      {notes.map((note, index) => (
        <Text key={`${index}-${note}`} size="xs" className="text-warning-700" testID={`${testID}-note-${index}`}>
          {note}
        </Text>
      ))}
    </VStack>
  );

  return onPress ? (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityHint={t('shift_board.member_hint')}
      className="min-h-[44px] flex-row items-center border-b border-outline-100 py-2"
      testID={testID}
    >
      {body}
    </Pressable>
  ) : (
    <HStack className="min-h-[44px] items-center border-b border-outline-100 py-2" testID={testID}>
      {body}
    </HStack>
  );
};

export interface BoardGroupCardProps {
  board: ShiftBoardData;
  group: ShiftBoardDayGroup;
  /** Whether the caller can change this group now. */
  writable: boolean;
  onMember: (member: ShiftBoardMember) => void;
  /** Adds a member from the pool; null hides the button (a tablet adds from the pool column). */
  onAdd: (() => void) | null;
}

/** One group of the day: its open role needs, its members (tap for move / remove) and Add member. */
export const BoardGroupCard: React.FC<BoardGroupCardProps> = ({ board, group, writable, onMember, onAdd }) => {
  const { t } = useTranslation();
  const needs = openGroupNeeds(board, group, t);
  const testID = `shift-day-board-group-${group.GroupId}`;

  return (
    <VStack space="sm" className="mb-4 rounded-xl border border-outline-200 bg-background-0 p-4" testID={testID}>
      <Text className="text-base font-semibold text-typography-900" accessibilityRole="header">
        {boardGroupName(board, group.GroupId, t)}
      </Text>
      {needs.length > 0 ? (
        <HStack space="xs" className="flex-wrap" testID={`${testID}-needs`}>
          {needs.map((need) => (
            <Badge key={need.roleId} action="error" size="sm" className="mb-1">
              <BadgeText>{t('shift_board.need', { role: need.label, count: need.needed })}</BadgeText>
            </Badge>
          ))}
        </HStack>
      ) : null}
      {group.Members.length === 0 ? (
        <Text size="sm" className="text-typography-500" testID={`${testID}-empty`}>
          {t('shift_board.no_members')}
        </Text>
      ) : (
        group.Members.map((member) => <MemberRow key={member.UserId} board={board} member={member} onPress={writable ? () => onMember(member) : null} />)
      )}
      {writable && onAdd ? (
        <Button variant="outline" size="sm" className="min-h-[44px] self-start" onPress={onAdd} testID={`${testID}-add`}>
          <ButtonText>{t('shift_board.add_member')}</ButtonText>
        </Button>
      ) : null}
    </VStack>
  );
};
