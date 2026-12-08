import { type ShiftBoardOutcome, useShiftBoardStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { type LaborRuleFindingData, type ShiftBoardData, type ShiftBoardDay, type ShiftBoardMember, type ShiftBoardPoolMember, ShiftBoardScope, type ShiftBoardScopeValue, type ShiftBoardShift } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, CustomBottomSheet, HStack, Input, InputField, Pressable, showToast, Text, Textarea, TextareaInput, VStack } from '@resgrid/ui';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { assignTargets, boardGroupName, boardMemberName, boardScopes, moveTargets, NO_GROUP, poolCandidates, shiftBoardErrorKey } from '../lib/board-model';
import { BoardChips } from './board-chips';

/** What opened the sheet: a member on the day (move / remove), Add member on a group, or a pool member (tablet). */
export type BoardIntent = { kind: 'member'; member: ShiftBoardMember; groupId: number } | { kind: 'add'; groupId: number } | { kind: 'pool'; member: ShiftBoardPoolMember };

/** The write being put together. A null group is still to be picked; group 0 is "no group" (sent as null). */
export type BoardWrite =
  | { kind: 'assign'; userId: string; name: string; groupId: number | null }
  | { kind: 'move'; userId: string; name: string; fromGroupId: number; toGroupId: number | null }
  | { kind: 'remove'; userId: string; name: string; groupId: number };

type Step = 'menu' | 'member' | 'group' | 'scope' | 'reason' | 'blocked';

const DONE_KEYS: Record<BoardWrite['kind'], string> = { assign: 'shift_board.done.assign', move: 'shift_board.done.move', remove: 'shift_board.done.remove' };

const asGroupId = (groupId: number | null): number | null => (groupId && groupId !== NO_GROUP ? groupId : null);

/** Sends a board write for the day (the store reads the day again after a change). */
export const sendBoardWrite = (shiftDayId: number, write: BoardWrite, scope: ShiftBoardScopeValue, reason?: string): Promise<ShiftBoardOutcome> => {
  const store = useShiftBoardStore.getState();

  switch (write.kind) {
    case 'assign':
      return store.assignMember({ ShiftDayId: shiftDayId, UserId: write.userId, GroupId: asGroupId(write.groupId), Scope: scope, LaborRuleReason: reason });
    case 'move':
      return store.moveMember({ ShiftDayId: shiftDayId, UserId: write.userId, FromGroupId: asGroupId(write.fromGroupId), ToGroupId: asGroupId(write.toGroupId), Scope: scope, LaborRuleReason: reason });
    case 'remove':
      // The member's entry in this group only (as the web board sends it); "No group" (null) takes every entry the member has on the day.
      return store.removeMember({ ShiftDayId: shiftDayId, UserId: write.userId, GroupId: asGroupId(write.groupId), Scope: scope });
  }
};

const Findings: React.FC<{ findings: readonly LaborRuleFindingData[]; testID: string }> = ({ findings, testID }) =>
  findings.length > 0 ? (
    <VStack space="xs" testID={testID}>
      {findings.map((finding, index) => (
        <Text key={`${finding.LaborRuleId}-${index}`} size="sm" className="text-typography-800">
          {[finding.SeverityName?.trim(), finding.Message?.trim() || finding.KindName?.trim()].filter((part) => !!part).join(': ')}
        </Text>
      ))}
    </VStack>
  ) : null;

export interface BoardWriteSheetProps {
  board: ShiftBoardData;
  day: ShiftBoardDay;
  shift: ShiftBoardShift | null;
  /** Null keeps the sheet closed. */
  intent: BoardIntent | null;
  /** False while offline: nothing can be sent. */
  online: boolean;
  onClose: () => void;
}

/**
 * The day board's one sheet for every change (tap, no drag): pick a member or a group when needed, then the scope ("This day only" or
 * "From this day on") and send. A labor rule asking for a reason gets one and sends again; a blocking rule shows why. Online only.
 */
export const BoardWriteSheet: React.FC<BoardWriteSheetProps> = ({ board, day, shift, intent, online, onClose }) => {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>('menu');
  const [write, setWrite] = useState<BoardWrite | null>(null);
  const [scope, setScope] = useState<ShiftBoardScopeValue>(ShiftBoardScope.DayOnly);
  const [query, setQuery] = useState('');
  const [reason, setReason] = useState('');
  const [findings, setFindings] = useState<LaborRuleFindingData[]>([]);
  const [busy, setBusy] = useState(false);

  // Every opening starts over: a reason or scope chosen for one change is never sent with another.
  useEffect(() => {
    setScope(ShiftBoardScope.DayOnly);
    setQuery('');
    setReason('');
    setFindings([]);

    if (!intent) return;

    if (intent.kind === 'member') {
      setWrite(null);
      setStep('menu');
    } else if (intent.kind === 'add') {
      setWrite({ kind: 'assign', userId: '', name: '', groupId: intent.groupId });
      setStep('member');
    } else {
      const targets = assignTargets(board, day, shift, intent.member.GroupId);
      const single = targets.length === 1 ? targets[0] : null;

      setWrite({ kind: 'assign', userId: intent.member.UserId, name: boardMemberName(intent.member, t), groupId: single });
      setStep(single === null ? 'group' : 'scope');
    }
    // The board and shift are read when the sheet opens; a refetch while it is open does not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intent]);

  const scopes = useMemo(() => boardScopes(shift), [shift]);

  const candidates = useMemo(() => (step === 'member' && write?.kind === 'assign' ? poolCandidates(board, day, query, write.groupId, t) : []), [board, day, query, step, t, write]);

  const groupOptions = useMemo(() => {
    if (!write) return [];
    const ids = write.kind === 'move' ? moveTargets(board, day, shift, write.fromGroupId) : write.kind === 'assign' ? assignTargets(board, day, shift, null) : [];

    return ids.map((groupId) => ({ value: String(groupId), label: boardGroupName(board, groupId, t) }));
  }, [board, day, shift, t, write]);

  const summary = (() => {
    if (!write) return intent?.kind === 'member' ? boardMemberName(intent.member, t) : '';

    if (write.kind === 'assign') return write.groupId === null ? write.name : t('shift_board.summary.assign', { name: write.name, group: boardGroupName(board, write.groupId, t) });

    if (write.kind === 'move')
      return write.toGroupId === null ? write.name : t('shift_board.summary.move', { name: write.name, from: boardGroupName(board, write.fromGroupId, t), to: boardGroupName(board, write.toGroupId, t) });

    return t('shift_board.summary.remove', { name: write.name, group: boardGroupName(board, write.groupId, t) });
  })();

  const close = () => {
    if (!busy) onClose();
  };

  const send = async (withReason?: string) => {
    if (!write || busy || !online) return;
    setBusy(true);
    const outcome = await sendBoardWrite(day.ShiftDayId, write, scope, withReason);

    setBusy(false);

    if (outcome.success) {
      showToast('success', t(DONE_KEYS[write.kind], { name: write.name }));
      onClose();

      return;
    }

    if (outcome.requiresReason || outcome.error === 'requires_reason') {
      setFindings(outcome.laborRuleFindings);
      setStep('reason');

      return;
    }

    if (outcome.error === 'labor_rule_blocked') {
      setFindings(outcome.laborRuleFindings);
      setStep('blocked');

      return;
    }

    showToast('error', t(shiftBoardErrorKey(outcome.error)));

    // A lost connection keeps the sheet so the same change can be sent again; anything else is final.
    if (outcome.error !== 'network') onClose();
  };

  const member = intent?.kind === 'member' ? intent : null;
  const canMove = member ? moveTargets(board, day, shift, member.groupId).length > 0 : false;

  return (
    <CustomBottomSheet isOpen={intent !== null} onClose={close} snapPoints={[75]} testID="shift-day-board-sheet">
      {intent ? (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <VStack space="md">
            <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header" testID="shift-day-board-sheet-summary">
              {summary}
            </Text>
            {!online ? (
              <Text size="sm" className="text-error-700" testID="shift-day-board-sheet-offline">
                {t('shift_board.offline')}
              </Text>
            ) : null}

            {step === 'menu' && member ? (
              <VStack space="sm">
                {canMove ? (
                  <Button
                    variant="outline"
                    className="min-h-[44px]"
                    onPress={() => {
                      setWrite({ kind: 'move', userId: member.member.UserId, name: boardMemberName(member.member, t), fromGroupId: member.groupId, toGroupId: null });
                      setStep('group');
                    }}
                    testID="shift-day-board-move"
                  >
                    <ButtonText>{t('shift_board.move')}</ButtonText>
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  action="negative"
                  className="min-h-[44px]"
                  onPress={() => {
                    setWrite({ kind: 'remove', userId: member.member.UserId, name: boardMemberName(member.member, t), groupId: member.groupId });
                    setStep('scope');
                  }}
                  testID="shift-day-board-remove"
                >
                  <ButtonText>{t('shift_board.remove')}</ButtonText>
                </Button>
              </VStack>
            ) : null}

            {step === 'member' && write?.kind === 'assign' ? (
              <VStack space="sm" testID="shift-day-board-pool-picker">
                <Text size="sm" className="font-medium text-typography-700">
                  {t('shift_board.pick_member', { group: boardGroupName(board, write.groupId, t) })}
                </Text>
                <Input className="min-h-[44px]">
                  <InputField value={query} onChangeText={setQuery} placeholder={t('shift_board.search_pool')} accessibilityLabel={t('shift_board.search_pool')} testID="shift-day-board-pool-search" />
                </Input>
                {candidates.length === 0 ? (
                  <Text size="sm" className="text-typography-500" testID="shift-day-board-pool-empty">
                    {t('shift_board.pool_empty')}
                  </Text>
                ) : (
                  candidates.map((candidate) => (
                    <Pressable
                      key={candidate.UserId}
                      onPress={() => {
                        setWrite({ ...write, userId: candidate.UserId, name: boardMemberName(candidate, t) });
                        setStep('scope');
                      }}
                      accessibilityRole="button"
                      className="min-h-[44px] justify-center border-b border-outline-100 py-2"
                      testID={`shift-day-board-pool-${candidate.UserId}`}
                    >
                      <Text className="text-typography-900">{boardMemberName(candidate, t)}</Text>
                    </Pressable>
                  ))
                )}
              </VStack>
            ) : null}

            {step === 'group' && write ? (
              <VStack space="sm">
                <Text size="sm" className="font-medium text-typography-700">
                  {t(write.kind === 'move' ? 'shift_board.pick_target_group' : 'shift_board.pick_group')}
                </Text>
                <BoardChips
                  options={groupOptions}
                  selected={null}
                  onSelect={(value) => {
                    const groupId = Number(value);

                    setWrite(write.kind === 'move' ? { ...write, toGroupId: groupId } : write.kind === 'assign' ? { ...write, groupId } : write);
                    setStep('scope');
                  }}
                  accessibilityLabel={t('shift_board.pick_group')}
                  testID="shift-day-board-group-choice"
                />
              </VStack>
            ) : null}

            {step === 'scope' && write ? (
              <VStack space="sm">
                <Text size="sm" className="font-medium text-typography-700">
                  {t('shift_board.scope.label')}
                </Text>
                <BoardChips
                  options={scopes.map((option) => ({ value: String(option.value), label: t(option.labelKey) }))}
                  selected={String(scope)}
                  onSelect={(value) => setScope(Number(value) === ShiftBoardScope.FromThisDayOn ? ShiftBoardScope.FromThisDayOn : ShiftBoardScope.DayOnly)}
                  isDisabled={busy}
                  accessibilityLabel={t('shift_board.scope.label')}
                  testID="shift-day-board-scope"
                />
                <Text size="xs" className="text-typography-600">
                  {t(scopes.find((option) => option.value === scope)?.helpKey ?? 'shift_board.scope.day_only_help')}
                </Text>
                <HStack space="sm">
                  <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={close} isDisabled={busy} testID="shift-day-board-cancel">
                    <ButtonText>{t('shift_board.cancel')}</ButtonText>
                  </Button>
                  <Button
                    action={write.kind === 'remove' ? 'negative' : 'primary'}
                    className="min-h-[44px] flex-1"
                    onPress={() => void send()}
                    isDisabled={busy || !online}
                    accessibilityState={{ disabled: busy || !online, busy }}
                    testID="shift-day-board-confirm"
                  >
                    {busy ? <ButtonSpinner /> : null}
                    <ButtonText>{t(`shift_board.confirm.${write.kind}`)}</ButtonText>
                  </Button>
                </HStack>
              </VStack>
            ) : null}

            {step === 'reason' && write ? (
              <VStack space="sm" testID="shift-day-board-reason">
                <Text size="sm" className="text-typography-800">
                  {t('shift_board.reason_prompt')}
                </Text>
                <Findings findings={findings} testID="shift-day-board-reason-findings" />
                <Textarea className="min-h-[88px]">
                  <TextareaInput value={reason} onChangeText={setReason} placeholder={t('shift_board.reason_placeholder')} accessibilityLabel={t('shift_board.reason_placeholder')} testID="shift-day-board-reason-input" />
                </Textarea>
                <HStack space="sm">
                  <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={close} isDisabled={busy} testID="shift-day-board-reason-cancel">
                    <ButtonText>{t('shift_board.cancel')}</ButtonText>
                  </Button>
                  <Button
                    action="primary"
                    className="min-h-[44px] flex-1"
                    onPress={() => void send(reason.trim())}
                    isDisabled={busy || !online || !reason.trim()}
                    accessibilityState={{ disabled: busy || !online || !reason.trim(), busy }}
                    testID="shift-day-board-reason-send"
                  >
                    {busy ? <ButtonSpinner /> : null}
                    <ButtonText>{t('shift_board.send_with_reason')}</ButtonText>
                  </Button>
                </HStack>
              </VStack>
            ) : null}

            {step === 'blocked' ? (
              <VStack space="sm" testID="shift-day-board-blocked">
                <Text size="sm" className="font-medium text-error-700">
                  {t('shift_board.error.labor_rule_blocked')}
                </Text>
                <Findings findings={findings} testID="shift-day-board-blocked-findings" />
                <Button variant="outline" className="min-h-[44px]" onPress={close} testID="shift-day-board-blocked-close">
                  <ButtonText>{t('shift_board.close')}</ButtonText>
                </Button>
              </VStack>
            ) : null}
          </VStack>
        </ScrollView>
      ) : null}
    </CustomBottomSheet>
  );
};

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  content: { padding: 16, paddingBottom: 32 },
});
