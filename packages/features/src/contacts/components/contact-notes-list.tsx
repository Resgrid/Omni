import { formatUtcInDepartmentTime, parseUtcMs } from '@resgrid/core/utils/dates';
import { useContactsStore } from '@resgrid/data';
import { ProtectedLabel } from '@resgrid/features/data-protection';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { type ContactNoteResultData } from '@resgrid/models';
import { HStack, Spinner, Text, VStack, ZeroState } from '@resgrid/ui';
import { AlertTriangle, StickyNote } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo } from 'react';

import { htmlToText } from '../lib/contact-format';
import { SavedCopyNotice } from './saved-copy-notice';

const NO_NOTES: ContactNoteResultData[] = [];

/** Whether a note has passed its expiry (shown dimmed with a label, as Dispatch does). */
export const isContactNoteExpired = (note: Pick<ContactNoteResultData, 'ExpiresOnUtc'>, now = Date.now()): boolean => {
  const expires = parseUtcMs(note.ExpiresOnUtc);

  return expires !== null && expires < now;
};

/** A contact's notes (U/I + D): alert notes flagged, expired notes marked, rich text shown as plain text. */
export const ContactNotesList: React.FC<{ contactId: string }> = ({ contactId }) => {
  const { t } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const notes = useContactsStore((state) => state.notesByContact[contactId] ?? NO_NOTES);
  const isRead = useContactsStore((state) => contactId in state.notesByContact);
  const isLoading = useContactsStore((state) => state.loading.notes === true);
  const hasFailed = useContactsStore((state) => !!state.errors.notes) && !isLoading;

  // Deleted notes are never shown, so a contact whose notes are all deleted gets the empty state (and its Refresh).
  const visible = useMemo(() => notes.filter((note) => !note.IsDeleted), [notes]);
  const refresh = useCallback(() => useContactsStore.getState().fetchContactNotes(contactId, { bypassCache: true }), [contactId]);

  useEffect(() => {
    void useContactsStore.getState().fetchContactNotes(contactId);
  }, [contactId]);

  // "No notes" is only said when the server said it: a failed read is shown as one.
  if (visible.length === 0 && hasFailed) return <ZeroState icon={StickyNote} isError onRetry={refresh} viewClassName="p-4" testID="contact-notes-error" />;

  if (visible.length === 0 && (isLoading || !isRead)) return <Spinner testID="contact-notes-loading" />;

  if (visible.length === 0) {
    return <ZeroState icon={StickyNote} heading={t('contacts.contactNotesEmpty')} description={t('contacts.contactNotesEmptyDescription')} onRetry={refresh} viewClassName="p-4" testID="contact-notes-empty" />;
  }

  return (
    <VStack space="sm" testID="contact-notes-list">
      {hasFailed ? <SavedCopyNotice onRetry={refresh} testID="contact-notes-saved-copy" /> : null}
      {visible.map((note) => {
        const expired = isContactNoteExpired(note);

        return (
          <VStack
            key={note.ContactNoteId}
            space="xs"
            className={`rounded-lg border p-3 ${note.ShouldAlert ? 'border-warning-300 bg-warning-50' : 'border-outline-200 bg-background-0'} ${expired ? 'opacity-60' : ''}`}
            testID={`contact-note-${note.ContactNoteId}`}
          >
            <HStack space="sm" className="items-center">
              {note.ShouldAlert ? <AlertTriangle size={14} color="#d97706" /> : null}
              {note.NoteType ? <Text className="text-xs font-semibold uppercase text-typography-500">{note.NoteType}</Text> : null}
              {expired ? <Text className="text-xs text-error-600">{t('contacts.contactNotesExpired')}</Text> : null}
            </HStack>
            {note.Note === 'REDACTED' ? <ProtectedLabel size="sm" /> : <Text className="text-sm text-typography-900">{htmlToText(note.Note)}</Text>}
            <Text className="text-xs text-typography-500">{[note.AddedByName, note.AddedOnUtc ? formatUtcInDepartmentTime(note.AddedOnUtc, timeZone) : note.AddedOn].filter((part) => !!part).join(' • ')}</Text>
          </VStack>
        );
      })}
    </VStack>
  );
};
