import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { isSafeRouteId } from '@resgrid/core/utils/route-ids';
import { useNotesStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { HtmlRenderer, Loading, Pressable, ScreenHeader, ScrollView, Text, useThemeColors, View, ZeroState } from '@resgrid/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { StickyNote, Trash2 } from 'lucide-react-native';
import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';

import { canDeleteNote, useDeleteNote } from '../hooks/use-delete-note';
import { noteRoutes } from '../routes';

export interface NoteDetailScreenProps {
  noteId?: string;
}

/**
 * A department note at `/notes/[id]`, read from the persisted notes list so it opens offline. The body is server HTML
 * and renders only through the sanitizing HtmlRenderer; it grows to fit its text and the page scrolls the rest.
 */
export default function NoteDetailScreen({ noteId: noteIdProp }: NoteDetailScreenProps) {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const rawId = noteIdProp ?? (Array.isArray(params.id) ? params.id[0] : params.id);
  const noteId = isSafeRouteId(rawId) ? rawId : null;
  const note = useNotesStore((state) => (noteId ? state.notes.find((item) => item.NoteId === noteId) : undefined));
  const isLoading = useNotesStore((state) => state.loading.notes === true);
  const failure = useNotesStore((state) => (noteId ? (state.errors.notes ?? null) : null));
  const hasNote = note !== undefined;
  const back = () => (router.canGoBack() ? router.back() : router.replace(noteRoutes.noteList()));
  const deletion = useDeleteNote(back);
  const isRemoving = noteId !== null && deletion.removingId === noteId;

  // Opened from a link, or before the list loaded on this device: there is no single-note read, so load the list.
  useEffect(() => {
    if (noteId && !hasNote && !isRemoving) void useNotesStore.getState().fetchNotes();
  }, [noteId, hasNote, isRemoving]);

  if (!note) {
    return (
      <View className="flex-1 bg-background-50" testID="note-detail-screen">
        <ScreenHeader title={t('notes.details.title')} onBack={back} />
        {(isLoading && noteId) || isRemoving ? (
          <Loading />
        ) : (
          <ZeroState
            icon={StickyNote}
            isError={failure !== null}
            heading={failure ? undefined : t('notes.not_found')}
            description={failure ? t(failure.messageKey) : undefined}
            onRetry={noteId ? () => useNotesStore.getState().fetchNotes({ bypassCache: true }) : undefined}
            testID="note-detail-missing"
          />
        )}
      </View>
    );
  }

  const added = formatUtcInDepartmentTime(note.AddedOn, timeZone);
  const expires = note.ExpiresOn ? formatUtcInDepartmentTime(note.ExpiresOn, timeZone) : '';

  return (
    <View className="flex-1 bg-background-50" testID="note-detail-screen">
      <ScreenHeader
        title={note.Title}
        onBack={back}
        right={
          canDeleteNote(note) ? (
            <Pressable onPress={() => deletion.requestDelete(note)} accessibilityRole="button" accessibilityLabel={t('notes.delete_note')} hitSlop={8} className="p-2.5" testID="note-detail-delete">
              <View>
                <Trash2 size={20} color={colors.error} />
              </View>
            </Pressable>
          ) : undefined
        }
      />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View className="rounded-xl border border-outline-200 bg-background-0 p-4">
          <Text className="text-lg font-bold text-typography-900" accessibilityRole="header">
            {note.Title}
          </Text>
          {note.Category ? (
            <Text size="sm" className="text-typography-500">
              {`${t('notes.details.tags')}: ${note.Category}`}
            </Text>
          ) : null}
          {note.Body ? <HtmlRenderer html={note.Body} rendererKey={note.NoteId} autoHeight style={styles.html} testID="note-detail-html" /> : null}
          {added ? (
            <Text size="xs" className="mt-3 text-typography-500">
              {`${t('notes.details.created')}: ${added}`}
            </Text>
          ) : null}
          {expires ? (
            <Text size="xs" className="text-typography-500">
              {`${t('notes.details.expires')}: ${expires}`}
            </Text>
          ) : null}
        </View>
      </ScrollView>
      {deletion.dialog}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 32 },
  html: { marginTop: 8 },
});
