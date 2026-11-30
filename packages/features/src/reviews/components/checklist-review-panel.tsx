import { useAuthStore } from '@resgrid/auth';
import { formatUtcInDepartmentTime, sortByUtcTime } from '@resgrid/core/utils/dates';
import { type ReviewDecision, useReviewsStore } from '@resgrid/data';
import { useIsOnline } from '@resgrid/features/calls/hooks/use-connectivity';
import { ProtectedLabel, useProtectedReveal } from '@resgrid/features/data-protection';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { ChecklistReviewState, type ChecklistReviewView } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonSpinner, ButtonText, HStack, Text, Textarea, TextareaInput, useThemeColors, View, VStack } from '@resgrid/ui';
import { BadgeCheck, CheckCheck, Lock, type LucideIcon, RotateCcw, Undo2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { useReviewsFlags } from '../hooks/use-reviews-visibility';
import { reviewActionKey, reviewErrorCode, reviewErrorKey, reviewStateAction, reviewStateKey } from '../lib/review-format';

export interface ChecklistReviewPanelProps {
  /** The submitted run (checklist completion) whose review this is. */
  completionId: string;
  /** Opens another run of the checklists screen (the correction run started here). */
  onOpenRun?: (completionId: string) => void;
}

type PanelAction = ReviewDecision | 'correction';

const DECISIONS: readonly { key: ReviewDecision; flag: keyof Pick<ChecklistReviewView, 'CanAcknowledge' | 'CanApprove' | 'CanReturn'>; icon: LucideIcon; action: 'primary' | 'positive' | 'secondary' }[] = [
  { key: 'acknowledge', flag: 'CanAcknowledge', icon: CheckCheck, action: 'primary' },
  { key: 'approve', flag: 'CanApprove', icon: BadgeCheck, action: 'positive' },
  { key: 'return', flag: 'CanReturn', icon: Undo2, action: 'secondary' },
];

/**
 * The supervisor review of a submitted checklist run (Workforce Pro SM11), on the run sheet: its state, the reviewer and when,
 * the due time, the log with reviewers' notes (or the ADP unlock prompt when the department withheld them), and the
 * decisions the review's Can flags offer — Acknowledge, Approve, Return (a comment is required to return). The submitter of a
 * returned run starts its correction run here and it opens on the sheet. Decisions are online only (signed decisions, like a
 * witness); nothing shows without the module, both flags, or a review for this run.
 */
export const ChecklistReviewPanel: React.FC<ChecklistReviewPanelProps> = ({ completionId, onOpenRun }) => {
  const { hasModule, flags } = useReviewsFlags();

  if (!hasModule || flags !== 'enabled') return null;

  return <ReviewPanelBody completionId={completionId} onOpenRun={onOpenRun} />;
};

function ReviewPanelBody({ completionId, onOpenRun }: ChecklistReviewPanelProps) {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const isOnline = useIsOnline();
  const userId = useAuthStore((state) => state.userId);
  const view = useReviewsStore((state) => state.reviewsByCompletion[completionId] ?? null);
  const availability = useReviewsStore((state) => state.availability);
  const readOnly = useReviewsStore((state) => state.readOnly);
  const [busy, setBusy] = useState<PanelAction | null>(null);
  const [note, setNote] = useState('');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);

    try {
      const read = await useReviewsStore.getState().loadForCompletion(completionId, { bypassCache: true });

      // Retry only when the read failed (offline, a server error) with no review to show; an answer of "no review" shows nothing.
      setLoadFailed(!read.ok && read.view === null);
    } catch {
      // The store reports a failed read in its answer; anything thrown on the way is a failed read too.
      setLoadFailed(useReviewsStore.getState().reviewsByCompletion[completionId] == null);
    } finally {
      setIsLoading(false);
    }
  }, [completionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const { reveal, isRequesting } = useProtectedReveal(() => void load());
  const actions = useMemo(() => sortByUtcTime(view?.Actions ?? [], (entry) => entry.On, 'desc'), [view?.Actions]);

  if (availability === 'unavailable') return null;

  if (!view) {
    return loadFailed ? (
      <HStack space="sm" className="mt-3 items-center rounded-xl border border-outline-200 bg-background-0 p-3" testID="checklist-review-load-failed">
        <Text size="sm" accessibilityRole="alert" className="flex-1 text-error-600">
          {t('reviews.load_failed')}
        </Text>
        <Button size="sm" variant="outline" className="min-h-[44px]" onPress={() => void load()} isDisabled={isLoading} accessibilityLabel={t('common.retry')} testID="checklist-review-retry">
          {isLoading ? <ButtonSpinner /> : null}
          <ButtonText>{t('common.retry')}</ButtonText>
        </Button>
      </HStack>
    ) : null;
  }

  const review = view.Review;
  const locale = i18n.language;
  const time = (value: string | null | undefined) => (value ? formatUtcInDepartmentTime(value, timeZone, { dateStyle: 'medium', timeStyle: 'short' }, locale) : '');
  const offered = readOnly ? [] : DECISIONS.filter((decision) => view[decision.flag]);
  // Omni cannot make the approval signature a policy can ask for: that approval is signed on the web.
  const needsSignature = review.ApprovalSignatureLevel !== null && review.ApprovalSignatureLevel !== undefined;
  const isSubmitter = !!userId && review.SubmitterUserId === userId;
  const canCorrect = !readOnly && isSubmitter && review.State === ChecklistReviewState.Returned;
  const decided = review.ReviewedOn ? time(review.ReviewedOn) : '';

  const decide = async (decision: ReviewDecision) => {
    setBusy(decision);
    setErrorCode(null);
    setNotice(null);

    try {
      const ok = await useReviewsStore.getState().decide(completionId, decision, note);

      if (ok) {
        setNote('');
        setNotice(t(`reviews.done.${decision}`));
      } else setErrorCode(reviewErrorCode(useReviewsStore.getState().actionError));
    } finally {
      setBusy(null);
    }
  };

  const correct = async () => {
    setBusy('correction');
    setErrorCode(null);

    try {
      const id = await useReviewsStore.getState().startCorrection(completionId);

      if (id) onOpenRun?.(id);
      else setErrorCode(reviewErrorCode(useReviewsStore.getState().actionError));
    } finally {
      setBusy(null);
    }
  };

  return (
    <VStack space="sm" className="mt-3 rounded-xl border border-outline-200 bg-background-0 p-3" testID="checklist-review-panel">
      <HStack space="sm" className="items-center">
        <Text className="flex-1 font-semibold text-typography-900" accessibilityRole="header">
          {t('reviews.panel_title')}
        </Text>
        <Badge action={reviewStateAction(review.State)} testID="checklist-review-state">
          <BadgeText>{t(reviewStateKey(review.State))}</BadgeText>
        </Badge>
      </HStack>
      {decided ? (
        <Text size="sm" className="text-typography-700" testID="checklist-review-reviewer">
          {t('reviews.reviewed_by', { name: view.ReviewedByName || t('reviews.reviewer_unknown'), date: decided })}
        </Text>
      ) : null}
      {review.State === ChecklistReviewState.Pending && review.DueOn ? (
        <Text size="sm" className="text-typography-700">
          {t('reviews.due', { date: time(review.DueOn) })}
        </Text>
      ) : null}
      {review.FailedItemCount > 0 ? (
        <Text size="sm" className="text-error-600">
          {t('reviews.failed_items', { count: review.FailedItemCount })}
        </Text>
      ) : null}
      {review.CorrectsCompletionId ? (
        <Text size="sm" className="text-typography-600">
          {t('reviews.corrects_earlier')}
        </Text>
      ) : null}

      {errorCode ? (
        <Text accessibilityRole="alert" className="text-error-600" testID="checklist-review-error">
          {t(reviewErrorKey(errorCode))}
        </Text>
      ) : null}
      {notice ? (
        <Text className="text-typography-700" accessibilityLiveRegion="polite" testID="checklist-review-notice">
          {notice}
        </Text>
      ) : null}

      {view.PrivateRedacted || errorCode === 'ProtectedDataRequired' ? (
        <HStack space="sm" className="items-center rounded-lg bg-background-50 p-2" testID="checklist-review-protected">
          <View>
            <Lock size={16} color={colors.textMuted} />
          </View>
          <Text size="sm" className="flex-1 text-typography-700">
            {t('reviews.protected_prompt')}
          </Text>
          <Button size="sm" className="min-h-[44px]" onPress={() => void reveal()} isDisabled={isRequesting} accessibilityLabel={t('reviews.unlock')} testID="checklist-review-unlock">
            {isRequesting ? <ButtonSpinner /> : null}
            <ButtonText>{t('reviews.unlock')}</ButtonText>
          </Button>
        </HStack>
      ) : null}

      {offered.length > 0 ? (
        <VStack space="sm" testID="checklist-review-decisions">
          <Textarea>
            <TextareaInput value={note} onChangeText={setNote} placeholder={t('reviews.note_hint')} accessibilityLabel={t('reviews.note_hint')} maxLength={8000} testID="checklist-review-note" />
          </Textarea>
          <View className="flex-row flex-wrap">
            {offered.map((decision) => {
              const Icon = decision.icon;
              const missingNote = decision.key === 'return' && note.trim() === '';
              const unsigned = decision.key === 'approve' && needsSignature;

              return (
                <Button
                  key={decision.key}
                  action={decision.action}
                  variant={decision.action === 'secondary' ? 'outline' : 'solid'}
                  className="mb-2 mr-2 min-h-[44px]"
                  onPress={() => void decide(decision.key)}
                  isDisabled={busy !== null || !isOnline || missingNote || unsigned}
                  accessibilityLabel={t(`reviews.decision.${decision.key}`)}
                  testID={`checklist-review-${decision.key}`}
                >
                  {busy === decision.key ? (
                    <ButtonSpinner />
                  ) : (
                    <View>
                      <Icon size={18} color={decision.action === 'secondary' ? colors.icon : colors.textInverse} />
                    </View>
                  )}
                  <ButtonText>{t(`reviews.decision.${decision.key}`)}</ButtonText>
                </Button>
              );
            })}
          </View>
          {view.CanReturn ? (
            <Text size="sm" className="text-typography-500">
              {t('reviews.return_needs_note')}
            </Text>
          ) : null}
          {view.CanApprove && needsSignature ? (
            <Text size="sm" className="text-typography-500" testID="checklist-review-sign-on-web">
              {t('reviews.sign_on_web')}
            </Text>
          ) : null}
        </VStack>
      ) : null}

      {canCorrect ? (
        <Button className="min-h-[44px] self-start" onPress={() => void correct()} isDisabled={busy !== null || !isOnline} accessibilityLabel={t('reviews.start_correction')} testID="checklist-review-correction">
          {busy === 'correction' ? (
            <ButtonSpinner />
          ) : (
            <View>
              <RotateCcw size={18} color={colors.textInverse} />
            </View>
          )}
          <ButtonText>{review.CorrectedByCompletionId ? t('reviews.continue_correction') : t('reviews.start_correction')}</ButtonText>
        </Button>
      ) : null}

      {!isOnline && (offered.length > 0 || canCorrect) ? (
        <Text size="sm" className="text-typography-500" testID="checklist-review-offline">
          {t('reviews.online_only')}
        </Text>
      ) : null}

      {actions.length > 0 ? (
        <VStack space="xs" testID="checklist-review-log">
          {actions.map((entry) => (
            <VStack key={entry.Id} className="border-b border-outline-100 pb-2" testID={`checklist-review-action-${entry.Id}`}>
              <Text size="sm" className="text-typography-500">
                {[time(entry.On), entry.ActorName, t(reviewActionKey(entry.Kind))].filter(Boolean).join(' · ')}
              </Text>
              {entry.NoteRedacted ? <ProtectedLabel size="sm" testID={`checklist-review-action-${entry.Id}-protected`} /> : entry.Note ? <Text className="text-typography-800">{entry.Note}</Text> : null}
            </VStack>
          ))}
        </VStack>
      ) : null}
    </VStack>
  );
}
