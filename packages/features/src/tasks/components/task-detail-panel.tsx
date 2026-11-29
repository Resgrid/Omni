import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { selectQueuedForTask, type TaskFileUpload, type TaskOfflineStep, useTasksStore, type WriteResult } from '@resgrid/data';
import { useIsOnline } from '@resgrid/features/calls/hooks/use-connectivity';
import { ProtectedLabel, useProtectedReveal } from '@resgrid/features/data-protection';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { type DepartmentTaskDetail, DepartmentTaskEventKind } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonSpinner, ButtonText, HStack, Loading, showToast, Text, Textarea, TextareaInput, useThemeColors, View, VStack, ZeroState } from '@resgrid/ui';
import { Camera, ImagePlus, ListTodo, Lock, Send } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { formatTaskDue, queuedStateOf, type TaskActionKey, taskErrorCode, taskErrorKey, taskOwnerLabel, taskPriorityKey, taskStateAction, taskStateKey } from '../lib/task-format';
import { pickTaskPhoto, type TaskPhotoSource } from '../lib/task-photo';
import { TaskActions } from './task-actions';
import { TaskFiles } from './task-files';

const EVENT_KEYS: Record<number, string> = Object.fromEntries(Object.entries(DepartmentTaskEventKind).map(([name, value]) => [value, name.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()]));

const eventKey = (kind: number): string => `tasks.event.${EVENT_KEYS[kind] ?? 'created'}`;

const OFFLINE_STEPS: readonly TaskOfflineStep[] = ['claim', 'start', 'block', 'complete'];

const isOfflineStep = (action: TaskActionKey): action is TaskOfflineStep => OFFLINE_STEPS.some((step) => step === action);

const Field: React.FC<{ label: string; children: React.ReactNode; testID?: string }> = ({ label, children, testID }) => (
  <VStack space="xs" testID={testID}>
    <Text size="sm" className="font-semibold uppercase text-typography-600">
      {label}
    </Text>
    {children}
  </VStack>
);

/** Private text: the value, or the protected label when the department withheld it (no ADP grant). */
const PrivateText: React.FC<{ value: string | null | undefined; redacted: boolean; testID: string }> = ({ value, redacted, testID }) =>
  redacted ? (
    <ProtectedLabel size="sm" testID={`${testID}-protected`} />
  ) : (
    <Text className="text-typography-800" testID={testID}>
      {value ?? ''}
    </Text>
  );

export interface TaskDetailPanelProps {
  taskId: string;
}

/**
 * One task: summary, description (or "protected — unlock" through the ADP reveal when the department withheld it), the notes,
 * the step buttons from its `Can` flags, a comment box and the timeline (department time). Steps that work offline queue
 * through the outbox and show at once; a refused step reads the task again and says why. Used by the task screen and by the
 * split views of My tasks and the board.
 */
export const TaskDetailPanel: React.FC<TaskDetailPanelProps> = ({ taskId }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const isOnline = useIsOnline();
  const locale = i18n.language;
  const detail: DepartmentTaskDetail | null = useTasksStore((state) => state.detailsById[taskId] ?? null);
  const isLoading = useTasksStore((state) => state.loading.detail === true);
  const queued = useTasksStore(useShallow((state) => selectQueuedForTask(state, taskId)));
  const allPendingComments = useTasksStore((state) => state.pendingComments);
  const pendingComments = useMemo(() => Object.entries(allPendingComments).filter(([, comment]) => comment.taskId === taskId), [allPendingComments, taskId]);
  const [busy, setBusy] = useState<TaskActionKey | 'comment' | 'attach' | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [comment, setComment] = useState('');

  const load = useCallback(async () => {
    await useTasksStore.getState().fetchTask(taskId, { bypassCache: true });
  }, [taskId]);

  useEffect(() => {
    setErrorCode(null);
    void load();
  }, [load]);

  // The private text arrives decrypted only on a request carrying the grant: unlocking reads the task again.
  const { reveal, isRequesting } = useProtectedReveal(() => void load());

  const timeline = useMemo(() => [...(detail?.Timeline ?? [])].sort((a, b) => String(b.On).localeCompare(String(a.On))), [detail?.Timeline]);

  const outcome = (result: WriteResult, queuedKey: string): void => {
    if (result.outcome === 'rejected') {
      setErrorCode(taskErrorCode(useTasksStore.getState().actionError));

      return;
    }

    setErrorCode(null);

    if (result.outcome === 'queued') showToast('info', t(queuedKey));
  };

  /** A photo from the camera or the library; access refused says so, a cancel says nothing. */
  const pickPhoto = async (source: TaskPhotoSource): Promise<TaskFileUpload | null> => {
    try {
      const result = await pickTaskPhoto(source, detail?.Task.DisplayNumber);

      if (result.kind === 'denied') setErrorCode('photo_denied');

      return result.kind === 'picked' ? result.file : null;
    } catch {
      setErrorCode('retry');

      return null;
    }
  };

  const attach = async (source: TaskPhotoSource): Promise<void> => {
    const file = await pickPhoto(source);

    if (!file) return;
    setBusy('attach');
    setErrorCode(null);

    try {
      const ok = await useTasksStore.getState().attachFile(taskId, file);

      if (ok) showToast('success', t('tasks.file_attached'));
      else setErrorCode(taskErrorCode(useTasksStore.getState().actionError));
    } finally {
      setBusy(null);
    }
  };

  const run = async (action: TaskActionKey, note: string | null, photo?: TaskFileUpload | null): Promise<void> => {
    setBusy(action);
    const store = useTasksStore.getState();

    try {
      if (action === 'complete' && photo) {
        // A completion photo goes online (the server scans it); the step itself is the same Complete at the revision read.
        const ok = await store.completeWithPhoto(taskId, photo, note);

        setErrorCode(ok ? null : taskErrorCode(useTasksStore.getState().actionError));
      } else if (isOfflineStep(action)) {
        const result = action === 'block' ? await store.block(taskId, note) : action === 'complete' ? await store.complete(taskId, note) : action === 'claim' ? await store.claim(taskId) : await store.start(taskId);

        outcome(result, 'tasks.step_queued');
      } else {
        const ok = await store.runStep(taskId, action, note);

        setErrorCode(ok ? null : taskErrorCode(useTasksStore.getState().actionError));
      }
    } finally {
      setBusy(null);
    }
  };

  const sendComment = async (): Promise<void> => {
    const text = comment.trim();

    if (!text) return;
    setBusy('comment');

    try {
      const result = await useTasksStore.getState().comment(taskId, text);

      outcome(result, 'tasks.comment_queued');

      if (result.outcome !== 'rejected') setComment('');
    } finally {
      setBusy(null);
    }
  };

  if (!detail) {
    return isLoading ? <Loading testID="task-detail-loading" /> : <ZeroState isError icon={ListTodo} heading={t('tasks.errors.TaskNotFound')} onRetry={load} testID="task-detail-missing" />;
  }

  const task = detail.Task;
  const redacted = detail.PrivateRedacted;
  const due = formatTaskDue(task.DueOn, timeZone, locale);
  const owner = taskOwnerLabel(task);
  const queuedState = queuedStateOf(queued);
  const needsUnlock = errorCode === 'ProtectedDataRequired';

  return (
    <VStack space="md" testID={`task-detail-${task.Id}`}>
      <VStack space="xs">
        <HStack space="sm" className="items-center">
          <Text className="flex-1 text-xl font-bold text-typography-900" accessibilityRole="header">
            {task.Title}
          </Text>
          <Badge action={taskStateAction(task.State)}>
            <BadgeText>{t(taskStateKey(task.State))}</BadgeText>
          </Badge>
        </HStack>
        <Text className="text-typography-600" testID="task-detail-summary">
          {[task.DisplayNumber, t(taskPriorityKey(task.Priority)), task.CategoryName].filter(Boolean).join(' · ')}
        </Text>
        {owner ? <Text className="text-typography-800">{t('tasks.for', { name: owner })}</Text> : null}
        {due ? (
          <Text className={task.Overdue ? 'font-semibold text-error-600' : 'text-typography-700'} testID="task-detail-due">
            {task.Overdue ? t('tasks.overdue_since', { date: due }) : t('tasks.due', { date: due })}
          </Text>
        ) : null}
        {task.SourceLabel ? <Text className="text-typography-600">{t('tasks.source', { label: task.SourceLabel })}</Text> : null}
      </VStack>

      {queuedState ? (
        <Badge action={queuedState === 'rejected' ? 'error' : 'warning'} className="self-start" testID="task-detail-queued">
          <BadgeText>{queuedState === 'rejected' ? t('tasks.not_sent') : t('tasks.waiting_to_send')}</BadgeText>
        </Badge>
      ) : null}

      {errorCode ? (
        <Text accessibilityRole="alert" className="text-error-600" testID="task-detail-error">
          {t(taskErrorKey(errorCode))}
        </Text>
      ) : null}

      {redacted || needsUnlock ? (
        <HStack space="sm" className="items-center rounded-xl border border-outline-200 bg-background-50 p-3" testID="task-detail-protected">
          <View>
            <Lock size={18} color={colors.textMuted} />
          </View>
          <Text size="sm" className="flex-1 text-typography-700">
            {t('tasks.protected_prompt')}
          </Text>
          <Button size="sm" className="min-h-[44px]" onPress={() => void reveal()} isDisabled={isRequesting} accessibilityLabel={t('tasks.unlock')} testID="task-detail-unlock">
            {isRequesting ? <ButtonSpinner /> : null}
            <ButtonText>{t('tasks.unlock')}</ButtonText>
          </Button>
        </HStack>
      ) : null}

      {redacted ? null : detail.Description ? (
        <Field label={t('tasks.description')} testID="task-detail-description">
          <PrivateText value={detail.Description} redacted={false} testID="task-detail-description-text" />
        </Field>
      ) : null}
      {detail.BlockReason ? (
        <Field label={t('tasks.block_reason')}>
          <PrivateText value={detail.BlockReason} redacted={redacted} testID="task-detail-block-reason" />
        </Field>
      ) : null}
      {detail.CompletionNote ? (
        <Field label={t('tasks.completion_note')}>
          <PrivateText value={detail.CompletionNote} redacted={redacted} testID="task-detail-completion-note" />
        </Field>
      ) : null}
      {detail.CancelNote ? (
        <Field label={t('tasks.cancel_note')}>
          <PrivateText value={detail.CancelNote} redacted={redacted} testID="task-detail-cancel-note" />
        </Field>
      ) : null}

      <TaskActions
        can={detail.Can}
        completionNoteRequired={detail.CompletionNoteRequired}
        completion={{ photoRequired: detail.CompletionPhotoRequired === true, signatureRequired: detail.CompletionSignatureLevel !== null && detail.CompletionSignatureLevel !== undefined }}
        busy={busy === 'comment' || busy === 'attach' ? null : busy}
        isOnline={isOnline}
        onPickPhoto={pickPhoto}
        onRun={run}
      />

      <TaskFiles files={detail.Files ?? []} />
      {detail.Can.CanAttach ? (
        <VStack space="xs" testID="task-attach">
          <View className="flex-row flex-wrap">
            <Button
              variant="outline"
              className="mb-2 mr-2 min-h-[44px]"
              onPress={() => void attach('camera')}
              isDisabled={busy !== null || !isOnline}
              accessibilityLabel={t('tasks.attach_photo')}
              testID="task-attach-camera"
            >
              {busy === 'attach' ? (
                <ButtonSpinner />
              ) : (
                <View>
                  <Camera size={18} color={colors.icon} />
                </View>
              )}
              <ButtonText>{t('tasks.attach_photo')}</ButtonText>
            </Button>
            <Button
              variant="outline"
              className="mb-2 mr-2 min-h-[44px]"
              onPress={() => void attach('library')}
              isDisabled={busy !== null || !isOnline}
              accessibilityLabel={t('tasks.attach_choose')}
              testID="task-attach-library"
            >
              <View>
                <ImagePlus size={18} color={colors.icon} />
              </View>
              <ButtonText>{t('tasks.attach_choose')}</ButtonText>
            </Button>
          </View>
          {isOnline ? null : (
            <Text size="sm" className="text-typography-500" testID="task-attach-offline">
              {t('tasks.photo_needs_connection')}
            </Text>
          )}
        </VStack>
      ) : null}

      {detail.Can.CanComment ? (
        <VStack space="sm" testID="task-comment">
          <Textarea>
            <TextareaInput value={comment} onChangeText={setComment} placeholder={t('tasks.comment_hint')} accessibilityLabel={t('tasks.comment_hint')} maxLength={8000} testID="task-comment-input" />
          </Textarea>
          <Button className="min-h-[44px] self-start" onPress={() => void sendComment()} isDisabled={busy !== null || !comment.trim()} accessibilityLabel={t('tasks.add_comment')} testID="task-comment-send">
            {busy === 'comment' ? (
              <ButtonSpinner />
            ) : (
              <View>
                <Send size={16} color={colors.textInverse} />
              </View>
            )}
            <ButtonText>{t('tasks.add_comment')}</ButtonText>
          </Button>
        </VStack>
      ) : null}

      <VStack space="xs" testID="task-timeline">
        <Text className="font-semibold text-typography-900" accessibilityRole="header">
          {t('tasks.timeline')}
        </Text>
        {pendingComments.map(([id, pending]) => (
          <VStack key={id} className="border-b border-outline-100 pb-2" testID={`task-pending-comment-${id}`}>
            <Text size="sm" className="text-typography-500">
              {t('tasks.waiting_to_send')}
            </Text>
            <Text className="text-typography-800">{pending.note}</Text>
          </VStack>
        ))}
        {timeline.length === 0 && pendingComments.length === 0 ? <Text className="text-typography-500">{t('tasks.timeline_empty')}</Text> : null}
        {timeline.map((entry) => (
          <VStack key={entry.Id} className="border-b border-outline-100 pb-2" testID={`task-event-${entry.Id}`}>
            <Text size="sm" className="text-typography-500">
              {[formatUtcInDepartmentTime(entry.On, timeZone, { dateStyle: 'medium', timeStyle: 'short' }, locale), entry.ActorName, t(eventKey(entry.Kind))].filter(Boolean).join(' · ')}
            </Text>
            {entry.NoteRedacted ? <ProtectedLabel size="sm" testID={`task-event-${entry.Id}-protected`} /> : entry.Note ? <Text className="text-typography-800">{entry.Note}</Text> : null}
          </VStack>
        ))}
      </VStack>
    </VStack>
  );
};
