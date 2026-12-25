import { useNotesStore } from '@resgrid/data';
import { ConfirmDialog } from '@resgrid/features/auth-ui/components/confirm-dialog';
import { useTranslation } from '@resgrid/i18n';
import type { NoteResultData } from '@resgrid/models';
import { useToast } from '@resgrid/ui';
import React, { useCallback, useState } from 'react';

export interface DeleteNoteFlow {
  /** Asks for confirmation, then deletes. Offer it only when {@link canDeleteNote}. */
  requestDelete: (note: NoteResultData) => void;
  /** The note being deleted, or deleted: its screen shows neither the note nor "not found" while it closes. */
  removingId: string | null;
  /** Render once, anywhere in the screen. */
  dialog: React.ReactElement;
}

/** Core decides who may delete a note (admins, or its author). Older servers do not say, so the action stays hidden. */
export const canDeleteNote = (note: NoteResultData | undefined): boolean => note?.CanDelete === true;

/**
 * Deleting a department note: confirmation, the online-only delete, and a toast. When it fails the note stays and the
 * dialog stays open to try again. `onDeleted` runs after the note is gone (a detail screen goes back).
 */
export const useDeleteNote = (onDeleted?: () => void): DeleteNoteFlow => {
  const { t } = useTranslation();
  const toast = useToast();
  const [target, setTarget] = useState<NoteResultData | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const requestDelete = useCallback((note: NoteResultData) => setTarget(note), []);

  const confirm = async () => {
    if (!target) return;
    setRemovingId(target.NoteId);

    if (await useNotesStore.getState().deleteNote(target.NoteId)) {
      setTarget(null);
      toast.success(t('notes.delete_success'));
      onDeleted?.();

      return;
    }

    setRemovingId(null);
    toast.error(t('notes.delete_error'));
  };

  const dialog = (
    <ConfirmDialog
      isOpen={target !== null}
      title={target?.Title || t('notes.delete_note')}
      message={t('notes.actions.delete_confirm')}
      confirmLabel={t('notes.details.delete')}
      cancelLabel={t('common.cancel')}
      destructive
      isBusy={target ? removingId === target.NoteId : false}
      onConfirm={() => void confirm()}
      onCancel={() => setTarget(null)}
      testID="note-delete-confirm"
    />
  );

  return { requestDelete, removingId, dialog };
};
