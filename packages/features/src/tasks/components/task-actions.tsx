import type { TaskFileUpload } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import type { DepartmentTaskPermissions } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, HStack, Text, Textarea, TextareaInput, useThemeColors, View, VStack } from '@resgrid/ui';
import { Ban, Camera, CircleCheck, CircleX, Hand, ImagePlus, LockOpen, type LucideIcon, Play, RotateCcw, ShieldCheck, Undo2, UserMinus } from 'lucide-react-native';
import React, { useState } from 'react';

import { availableTaskActions, type TaskActionKey, type TaskActionSpec } from '../lib/task-format';
import type { TaskPhotoSource } from '../lib/task-photo';

const ICONS: Record<TaskActionKey, LucideIcon> = {
  claim: Hand,
  start: Play,
  complete: CircleCheck,
  unblock: LockOpen,
  block: Ban,
  verify: ShieldCheck,
  return: Undo2,
  release: UserMinus,
  reopen: RotateCcw,
  cancel: CircleX,
};

/** What the task's category asks for at completion (SM10b). */
export interface TaskCompletionPolicy {
  /** A completion photo must come with Complete. */
  photoRequired: boolean;
  /** A signature must come with Complete: Omni cannot sign, so Complete is done on the web. */
  signatureRequired: boolean;
}

export interface TaskActionsProps {
  /** The server's per-item flags: the only thing that decides which buttons show. */
  can: DepartmentTaskPermissions | null | undefined;
  completionNoteRequired?: boolean;
  completion?: TaskCompletionPolicy;
  /** The action being sent, if any. */
  busy: TaskActionKey | null;
  /** Online-only steps wait for a connection (the offline ones queue). */
  isOnline: boolean;
  /** Takes or picks a photo for Complete; null when cancelled or refused. Without it Complete offers no photo. */
  onPickPhoto?: (source: TaskPhotoSource) => Promise<TaskFileUpload | null>;
  /** `photo` only for Complete (sent with `CompleteWithFile`). True once the step was sent or queued; false when refused. */
  onRun: (action: TaskActionKey, note: string | null, photo?: TaskFileUpload | null) => Promise<boolean>;
}

const NO_POLICY: TaskCompletionPolicy = { photoRequired: false, signatureRequired: false };

/**
 * A task's step buttons, from its `Can` flags: always one row of equal widths, the icon above the text so four or five fit a phone. A step that takes a note (block reason, completion note,
 * return reason, cancel or reopen reason) opens a note box first; a required note keeps Confirm disabled until written. Complete
 * can carry a photo (required when the category asks for one, and then sent online); a category that asks for a signature is
 * completed on the web.
 */
export const TaskActions: React.FC<TaskActionsProps> = ({ can, completionNoteRequired = false, completion = NO_POLICY, busy, isOnline, onPickPhoto, onRun }) => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const [noteFor, setNoteFor] = useState<TaskActionSpec | null>(null);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<TaskFileUpload | null>(null);
  const actions = availableTaskActions(can, completionNoteRequired);

  if (actions.length === 0) return null;

  const run = async (action: TaskActionSpec, text: string | null) => {
    // A refused step keeps the box open with its note and photo, so the member can try again without writing them anew.
    if (!(await onRun(action.key, text, action.key === 'complete' ? photo : null))) return;
    setNoteFor(null);
    setNote('');
    setPhoto(null);
  };

  const press = (action: TaskActionSpec) => {
    // A photo-required completion always opens the box, where the photo is taken.
    if (action.note === 'none' && !(action.key === 'complete' && completion.photoRequired)) {
      void run(action, null);

      return;
    }

    setNote('');
    setPhoto(null);
    setNoteFor(action);
  };

  const pick = async (source: TaskPhotoSource) => {
    const picked = onPickPhoto ? await onPickPhoto(source) : null;

    if (picked) setPhoto(picked);
  };

  if (noteFor) {
    const required = noteFor.note === 'required';
    const missing = required && note.trim() === '';
    const isComplete = noteFor.key === 'complete';
    const missingPhoto = isComplete && completion.photoRequired && !photo;
    // A photo is scanned on the server before anyone can open it: it is sent online, never queued.
    const needsConnection = (!noteFor.offline || (isComplete && !!photo)) && !isOnline;

    return (
      <VStack space="sm" className="rounded-xl border border-outline-200 bg-background-0 p-3" testID={`task-note-${noteFor.key}`}>
        <Text className="font-semibold text-typography-900">{t(`tasks.note_prompt.${noteFor.key}`)}</Text>
        <Textarea>
          <TextareaInput
            value={note}
            onChangeText={setNote}
            placeholder={required ? t('tasks.note_required') : t('tasks.note_optional')}
            accessibilityLabel={t(`tasks.note_prompt.${noteFor.key}`)}
            maxLength={8000}
            testID="task-note-input"
          />
        </Textarea>
        {isComplete && onPickPhoto ? (
          <VStack space="xs" testID="task-complete-photo">
            {completion.photoRequired ? (
              <Text size="sm" className="text-typography-600">
                {t('tasks.photo_required')}
              </Text>
            ) : null}
            {photo ? (
              <HStack space="sm" className="items-center">
                <Text size="sm" className="flex-1 text-typography-800" testID="task-complete-photo-name">
                  {t('tasks.photo_added', { name: photo.name })}
                </Text>
                <Button variant="link" size="sm" className="min-h-[44px]" onPress={() => setPhoto(null)} testID="task-complete-photo-remove">
                  <ButtonText>{t('tasks.photo_remove')}</ButtonText>
                </Button>
              </HStack>
            ) : (
              <View className="flex-row flex-wrap">
                <Button variant="outline" className="mb-2 mr-2 min-h-[44px]" onPress={() => void pick('camera')} isDisabled={busy !== null} testID="task-complete-photo-camera">
                  <View>
                    <Camera size={18} color={colors.icon} />
                  </View>
                  <ButtonText>{t('tasks.photo_take')}</ButtonText>
                </Button>
                <Button variant="outline" className="mb-2 mr-2 min-h-[44px]" onPress={() => void pick('library')} isDisabled={busy !== null} testID="task-complete-photo-library">
                  <View>
                    <ImagePlus size={18} color={colors.icon} />
                  </View>
                  <ButtonText>{t('tasks.photo_choose')}</ButtonText>
                </Button>
              </View>
            )}
            {photo && !isOnline ? (
              <Text size="sm" className="text-typography-500" testID="task-complete-photo-offline">
                {t('tasks.photo_needs_connection')}
              </Text>
            ) : null}
          </VStack>
        ) : null}
        <HStack space="sm">
          <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={() => setNoteFor(null)} isDisabled={busy !== null} testID="task-note-cancel">
            <ButtonText>{t('common.cancel')}</ButtonText>
          </Button>
          <Button
            action={noteFor.tone === 'negative' ? 'negative' : 'primary'}
            className="min-h-[44px] flex-1"
            onPress={() => void run(noteFor, note.trim() || null)}
            isDisabled={busy !== null || missing || missingPhoto || needsConnection}
            testID="task-note-confirm"
          >
            {busy === noteFor.key ? <ButtonSpinner /> : null}
            <ButtonText>{t(`tasks.action.${noteFor.key}`)}</ButtonText>
          </Button>
        </HStack>
      </VStack>
    );
  }

  return (
    <VStack space="xs" testID="task-actions">
      <View className="mb-2 flex-row gap-2" testID="task-actions-row">
        {actions.map((action) => {
          const Icon = ICONS[action.key];
          const waiting = !action.offline && !isOnline;
          // Omni cannot make the completion signature a category can ask for: that completion is done on the web.
          const unsigned = action.key === 'complete' && completion.signatureRequired;
          const iconColor = action.tone === 'secondary' ? colors.icon : colors.textInverse;

          return (
            <Button
              key={action.key}
              action={action.tone}
              variant={action.tone === 'secondary' ? 'outline' : 'solid'}
              className="h-auto min-h-[56px] min-w-0 max-w-[160px] flex-1 flex-col gap-1 px-1 py-2"
              onPress={() => press(action)}
              isDisabled={busy !== null || waiting || unsigned}
              accessibilityLabel={t(`tasks.action.${action.key}`)}
              testID={`task-action-${action.key}`}
            >
              {busy === action.key ? (
                <ButtonSpinner />
              ) : (
                <View>
                  <Icon size={18} color={iconColor} />
                </View>
              )}
              <ButtonText className="text-center text-xs" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
                {t(`tasks.action.${action.key}`)}
              </ButtonText>
            </Button>
          );
        })}
      </View>
      {completion.signatureRequired && actions.some((action) => action.key === 'complete') ? (
        <Text size="sm" className="text-typography-500" testID="task-complete-on-web">
          {t('tasks.complete_on_web')}
        </Text>
      ) : null}
      {!isOnline && actions.some((action) => !action.offline) ? (
        <Text size="sm" className="text-typography-500" testID="task-actions-offline">
          {t('tasks.online_only')}
        </Text>
      ) : null}
    </VStack>
  );
};
