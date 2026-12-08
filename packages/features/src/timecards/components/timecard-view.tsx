import { timePayErrorCode, useTimecardsStore } from '@resgrid/data';
import { useProtectedReveal } from '@resgrid/features/data-protection';
import { useTranslation } from '@resgrid/i18n';
import { type AccrualBalance, type PayFinding, TimecardState, type WorkforceTimecardDetailView, type WorkforceTimeEntryInput, type WorkforceTimeEntryView } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonSpinner, ButtonText, HStack, showToast, Text, useThemeColors, View, VStack } from '@resgrid/ui';
import { Globe, Lock, Plus, TriangleAlert, UserCheck } from 'lucide-react-native';
import React, { useState } from 'react';

import { approveBlockedKey, compElectionMax, findingTitle, formatHours, formatLocalDate, formatPeriod, timecardErrorKey, timecardStateAction, timecardStateKey } from '../lib/timecard-format';
import { CompElectionSheet } from './comp-election-sheet';
import { TimeEntrySheet } from './time-entry-sheet';
import { type TimecardReasonRequest, TimecardReasonSheet } from './timecard-reason-sheet';
import { groupByDate, TimecardBalances, TimecardFindings, TimecardHistory, TimecardMoney, TimecardPayLines, TimecardSection, TimecardTotals, TimeEntryRow } from './timecard-sections';

/** A confirmation waiting on the sheet. */
type PendingAction = { kind: 'submit' } | { kind: 'approve' } | { kind: 'return' } | { kind: 'override'; finding: PayFinding } | { kind: 'exclude'; view: WorkforceTimeEntryView };

/** The line sheet: a line to change, or null to add one. */
interface EntryEditing {
  entry: WorkforceTimeEntryView | null;
}

export interface TimecardViewProps {
  detail: WorkforceTimecardDetailView;
  timeZone: string | null;
  /** Reads the card again (after an unlock). */
  onReload: () => Promise<void>;
  /** Opens one of the member's own banks (My timecard); none on someone else's card. */
  onOpenBank?: (balance: AccrualBalance) => void;
  /** Below the lines (a supervisor's punch corrections). */
  children?: React.ReactNode;
}

/**
 * One timecard as Core returns it, for the member (My timecard) and their supervisor (a card from the board): the period and state, the
 * protected-values prompt, pay once revealed, the totals, findings with overrides, the time lines with Add / Change / Take off while the
 * card is open to the caller, the pay lines, the comp-time election, balances and history, and Sign and submit / Approve / Return / Refresh
 * from the card's own flags. Every figure is Resgrid's calculation for the department to confirm; lock, payroll export and pay setup stay
 * on the website.
 */
export const TimecardView: React.FC<TimecardViewProps> = ({ detail, timeZone, onReload, onOpenBank, children }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const locale = i18n.language;
  const card = detail.Timecard;
  const cardId = card.Id;
  const readOnly = useTimecardsStore((state) => state.access?.ReadOnly === true);
  const approver = useTimecardsStore((state) => state.access?.CanApproveTimecards === true);
  const managesPay = useTimecardsStore((state) => state.access?.CanManagePay === true);
  const { reveal, isRequesting } = useProtectedReveal(() => void onReload());
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [editing, setEditing] = useState<EntryEditing | null>(null);
  const [electing, setElecting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  // The rule set offers no comp time (Core answered CompTimeUnavailable): the election is not offered again on this card.
  const [compUnavailable, setCompUnavailable] = useState(false);
  // A command refused because the card changed or was rebuilt since it was read: the store reads it again and the member reviews it
  // before trying again (the confirm sheet closes, so the next signature is given on what they now see).
  const [changed, setChanged] = useState(false);
  const canEdit = detail.CanEdit && !readOnly;
  // Rights are the server's per-card flags only (an older server without CanOverride offers no overrides).
  const canOverride = detail.CanOverride === true && !readOnly;
  const approveBlocked = detail.CanApprove ? null : approveBlockedKey(detail.ApproveBlockedReason);
  const compMax = compElectionMax(card);
  const showComp = detail.IsOwn && (card.CompElectionHours > 0 || (canEdit && compMax > 0 && !compUnavailable));
  const currency = detail.Money?.Currency ?? null;
  const subject = [detail.IsOwn ? '' : (detail.MemberName ?? ''), formatPeriod(card.PeriodStart, card.PeriodEnd, locale)].filter(Boolean).join(' · ');

  const closeSheets = () => {
    setPending(null);
    setEditing(null);
    setElecting(false);
    setSheetError(null);
  };

  /**
   * Runs a card command; done says so and closes the sheet, a refusal says why where the member is looking. A card that changed since it
   * was read (409 Conflict / TimecardChanged, read again by the store) closes the sheet instead: the member reviews the card and confirms
   * again on what they now see.
   */
  const run = async (key: string, work: () => Promise<boolean>, doneKey: string, inSheet: boolean): Promise<void> => {
    if (busy) return;
    setBusy(key);
    setSheetError(null);
    setChanged(false);

    try {
      if (await work()) {
        showToast('success', t(doneKey));
        closeSheets();

        return;
      }

      const code = timePayErrorCode(useTimecardsStore.getState().actionError);

      if (code === 'CompTimeUnavailable') setCompUnavailable(true);
      const message = t(timecardErrorKey(code));

      if (code === 'Conflict' || code === 'TimecardChanged') {
        closeSheets();
        setChanged(true);
        showToast('warning', message);
      } else if (inSheet) setSheetError(message);
      else showToast('error', message);
    } finally {
      setBusy(null);
    }
  };

  const store = useTimecardsStore.getState;

  const confirm = (reason: string) => {
    if (!pending) return;

    switch (pending.kind) {
      case 'submit':
        void run('submit', () => store().submit(cardId), 'timecards.done.submitted', true);
        break;
      case 'approve':
        void run('approve', () => store().approve(cardId), 'timecards.done.approved', true);
        break;
      case 'return':
        void run('return', () => store().returnCard(cardId, reason), 'timecards.done.returned', true);
        break;
      case 'override':
        void run('override', () => store().overrideFinding(cardId, pending.finding.Key, reason), 'timecards.done.overridden', true);
        break;
      case 'exclude':
        void run('exclude', () => store().excludeEntry(cardId, pending.view.Entry.Id, true, reason), 'timecards.done.excluded', true);
        break;
    }
  };

  const toggleExcluded = (view: WorkforceTimeEntryView) => {
    if (view.Entry.IsExcluded) void run(`restore-${view.Entry.Id}`, () => store().excludeEntry(cardId, view.Entry.Id, false, null), 'timecards.done.restored', false);
    else {
      setSheetError(null);
      setPending({ kind: 'exclude', view });
    }
  };

  const saveEntry = (input: WorkforceTimeEntryInput) => void run('entry', () => store().saveEntry(cardId, input), 'timecards.done.saved', true);

  const request: TimecardReasonRequest | null = !pending
    ? null
    : pending.kind === 'submit'
      ? { title: t('timecards.submit_title'), subject, body: t('timecards.submit_body'), confirmLabel: t('timecards.submit'), tone: 'primary', reason: 'none' }
      : pending.kind === 'approve'
        ? { title: t('timecards.approve_title'), subject, body: t('timecards.approve_body'), confirmLabel: t('timecards.approve'), tone: 'positive', reason: 'none' }
        : pending.kind === 'return'
          ? { title: t('timecards.return_title'), subject, body: t('timecards.return_body'), confirmLabel: t('timecards.return'), tone: 'negative', reason: 'required' }
          : pending.kind === 'override'
            ? { title: t('timecards.override_title'), subject: findingTitle(t, pending.finding), body: t('timecards.override_body'), confirmLabel: t('timecards.override'), tone: 'primary', reason: 'required' }
            : { title: t('timecards.exclude_title'), subject, body: t('timecards.exclude_body'), confirmLabel: t('timecards.entry.exclude'), tone: 'negative', reason: 'required' };

  const days = groupByDate(detail.Entries ?? [], (view) => view.Entry.WorkDate);
  // Why Approve is not offered, shown in its place: the server's reason (the approver's own lines are on the card), else blocking findings.
  const blockedFromApproval = approveBlocked === null && !detail.IsOwn && approver && card.State === TimecardState.Submitted && card.BlockingCount > 0 && !detail.CanApprove;
  const hasActions = (detail.CanSubmit || detail.CanApprove || detail.CanReturn || canEdit) && !readOnly;

  return (
    <VStack space="md" testID="timecard-view">
      <VStack space="xs">
        <HStack space="sm" className="items-center">
          <Text className="flex-1 text-xl font-bold text-typography-900" accessibilityRole="header" testID="timecard-period">
            {formatPeriod(card.PeriodStart, card.PeriodEnd, locale)}
          </Text>
          <Badge action={timecardStateAction(card.State)} size="md" testID="timecard-state">
            <BadgeText>{t(timecardStateKey(card.State))}</BadgeText>
          </Badge>
        </HStack>
        {!detail.IsOwn && detail.MemberName ? (
          <Text className="text-typography-800" testID="timecard-member">
            {detail.MemberName}
          </Text>
        ) : null}
        {detail.RuleSetName ? (
          <Text size="sm" className="text-typography-600">
            {t('timecards.rule_set', { name: detail.RuleSetName })}
          </Text>
        ) : null}
        <Text size="xs" className="text-typography-500" testID="timecard-calculated-note">
          {t('timecards.calculated_note')}
        </Text>
      </VStack>

      {detail.Withheld ? (
        <HStack space="sm" className="items-center rounded-xl border border-outline-200 bg-background-0 p-3" testID="timecard-protected">
          <View>
            <Lock size={18} color={colors.textMuted} />
          </View>
          <Text size="sm" className="flex-1 text-typography-700">
            {t('timecards.protected_prompt')}
          </Text>
          <Button size="sm" className="min-h-[44px]" onPress={() => void reveal()} isDisabled={isRequesting} accessibilityLabel={t('timecards.unlock')} testID="timecard-unlock">
            {isRequesting ? <ButtonSpinner /> : null}
            <ButtonText>{t('timecards.unlock')}</ButtonText>
          </Button>
        </HStack>
      ) : null}

      {detail.Money ? <TimecardMoney money={detail.Money} showEmployerCost={managesPay} /> : null}
      <TimecardTotals card={card} />
      <TimecardFindings findings={detail.Findings ?? []} canOverride={canOverride} onOverride={(finding) => setPending({ kind: 'override', finding })} />

      <TimecardSection
        title={t('timecards.time_lines')}
        action={
          canEdit ? (
            <Button size="sm" variant="outline" className="min-h-[44px]" onPress={() => setEditing({ entry: null })} accessibilityLabel={t('timecards.entry.add')} testID="timecard-entry-add">
              <View>
                <Plus size={16} color={colors.primary} />
              </View>
              <ButtonText>{t('timecards.entry.add')}</ButtonText>
            </Button>
          ) : null
        }
        testID="timecard-lines"
      >
        {days.length === 0 ? (
          <Text size="sm" className="text-typography-500" testID="timecard-lines-empty">
            {t('timecards.no_lines')}
          </Text>
        ) : null}
        {days.map(([date, views]) => (
          <VStack key={date} space="xs" testID={`timecard-day-${date}`}>
            <Text size="xs" className="mt-1 font-semibold uppercase text-typography-500">
              {formatLocalDate(date, locale, { weekday: 'long', month: 'short', day: 'numeric' })}
            </Text>
            {views.map((view) => (
              <TimeEntryRow key={view.Entry.Id} view={view} currency={currency} canEdit={canEdit} onEdit={(entry) => setEditing({ entry })} onToggleExcluded={toggleExcluded} />
            ))}
          </VStack>
        ))}
      </TimecardSection>

      <TimecardPayLines lines={detail.Lines ?? []} currency={currency} />

      {showComp ? (
        <TimecardSection title={t('timecards.comp.title')} testID="timecard-comp">
          <HStack space="sm" className="items-center">
            <Text size="sm" className="flex-1 text-typography-800" testID="timecard-comp-elected">
              {t('timecards.comp.elected', { hours: formatHours(card.CompElectionHours, locale) })}
            </Text>
            {canEdit && compMax > 0 && !compUnavailable ? (
              <Button size="sm" variant="outline" className="min-h-[44px]" onPress={() => setElecting(true)} testID="timecard-comp-change">
                <ButtonText>{t('timecards.comp.change')}</ButtonText>
              </Button>
            ) : null}
          </HStack>
        </TimecardSection>
      ) : null}

      <TimecardBalances balances={detail.Balances ?? []} onOpen={detail.IsOwn ? onOpenBank : undefined} />
      {children}
      <TimecardHistory events={detail.Events ?? []} timeZone={timeZone} />

      {blockedFromApproval ? (
        <Text size="sm" className="text-error-600" testID="timecard-blocked">
          {t('timecards.blocked_hint')}
        </Text>
      ) : null}

      {approveBlocked !== null ? (
        <HStack space="sm" className="items-center rounded-xl border border-outline-200 bg-background-0 p-3" testID="timecard-approve-blocked">
          <View>
            <UserCheck size={18} color={colors.textMuted} />
          </View>
          <Text size="sm" className="flex-1 text-typography-700">
            {t(approveBlocked)}
          </Text>
        </HStack>
      ) : null}

      {changed ? (
        <HStack space="sm" className="items-center rounded-xl border border-warning-300 bg-warning-50 p-3" accessibilityRole="alert" testID="timecard-changed">
          <View>
            <TriangleAlert size={18} color={colors.warning} />
          </View>
          <Text size="sm" className="flex-1 text-typography-800">
            {t('timecards.errors.TimecardChanged')}
          </Text>
        </HStack>
      ) : null}

      {hasActions ? (
        <VStack space="sm" testID="timecard-actions">
          {detail.CanSubmit ? (
            <Button className="min-h-[44px]" onPress={() => setPending({ kind: 'submit' })} isDisabled={busy !== null} testID="timecard-submit">
              <ButtonText>{t('timecards.submit')}</ButtonText>
            </Button>
          ) : null}
          {detail.CanApprove ? (
            <Button action="positive" className="min-h-[44px]" onPress={() => setPending({ kind: 'approve' })} isDisabled={busy !== null} testID="timecard-approve">
              <ButtonText>{t('timecards.approve')}</ButtonText>
            </Button>
          ) : null}
          {detail.CanReturn ? (
            <Button action="negative" variant="outline" className="min-h-[44px]" onPress={() => setPending({ kind: 'return' })} isDisabled={busy !== null} testID="timecard-return">
              <ButtonText>{t('timecards.return')}</ButtonText>
            </Button>
          ) : null}
          {canEdit ? (
            <Button
              variant="outline"
              action="secondary"
              className="min-h-[44px]"
              onPress={() => void run('refresh', () => store().refresh(cardId), 'timecards.done.refreshed', false)}
              isDisabled={busy !== null}
              accessibilityState={{ disabled: busy !== null, busy: busy === 'refresh' }}
              testID="timecard-refresh"
            >
              {busy === 'refresh' ? <ButtonSpinner /> : null}
              <ButtonText>{t('timecards.refresh')}</ButtonText>
            </Button>
          ) : null}
        </VStack>
      ) : null}

      {detail.CanLock || detail.CanReopen ? (
        <HStack space="sm" className="items-center" testID="timecard-web-only">
          <View>
            <Globe size={16} color={colors.textMuted} />
          </View>
          <Text size="xs" className="flex-1 text-typography-500">
            {t('timecards.web_only')}
          </Text>
        </HStack>
      ) : null}

      <TimecardReasonSheet request={request} busy={busy !== null} error={sheetError} onConfirm={confirm} onClose={closeSheets} />
      <TimeEntrySheet isOpen={editing !== null} detail={detail} entry={editing?.entry ?? null} busy={busy === 'entry'} error={sheetError} onSave={saveEntry} onClose={closeSheets} />
      <CompElectionSheet
        isOpen={electing}
        current={card.CompElectionHours}
        max={compMax}
        busy={busy === 'comp'}
        error={sheetError}
        onConfirm={(hours) => void run('comp', () => store().setCompElection(cardId, hours), 'timecards.done.comp', true)}
        onClose={closeSheets}
      />
    </VStack>
  );
};
