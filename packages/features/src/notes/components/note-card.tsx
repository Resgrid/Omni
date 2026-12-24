import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { NoteResultData } from '@resgrid/models';
import { HStack, htmlToPlainText, Pressable, Text, useReadableColor, useThemeColors } from '@resgrid/ui';
import { Trash2 } from 'lucide-react-native';
import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

export interface NoteCardProps {
  note: NoteResultData;
  onPress: (note: NoteResultData) => void;
  /** Shows a delete button beside the note (never inside its button: a button in a button is invalid on the web). */
  onDelete?: (note: NoteResultData) => void;
}

/**
 * A department note row (Dispatch's note card): title with its category badge, a plain-text preview of the body (no
 * HTML in list rows) and the date. A note colour, when the department set one, edges the card. Same raised surface as
 * the other list cards (protocols, contacts): `bg-background-0` on the screen's `bg-background-50`.
 */
export const NoteCard: React.FC<NoteCardProps> = ({ note, onPress, onDelete }) => {
  const { t } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const readable = useReadableColor();
  const colors = useThemeColors();
  const preview = useMemo(() => (note.Body ? htmlToPlainText(note.Body) : ''), [note.Body]);
  const added = formatUtcInDepartmentTime(note.AddedOn, timeZone, { dateStyle: 'medium' });

  return (
    <View className="mb-2 flex-row rounded-xl border border-outline-200 bg-background-0" style={note.Color ? StyleSheet.flatten([styles.edged, { borderLeftColor: readable.mark(note.Color) }]) : undefined}>
      <Pressable
        onPress={() => onPress(note)}
        accessibilityRole="button"
        accessibilityLabel={note.Category ? `${note.Title}, ${note.Category}` : note.Title}
        accessibilityHint={t('notes.open_hint')}
        testID={`note-card-${note.NoteId}`}
        className="min-w-0 flex-1 p-3"
      >
        <HStack space="sm" className="items-start justify-between">
          <Text className="flex-1 font-semibold text-typography-900" numberOfLines={1}>
            {note.Title}
          </Text>
          {note.Category ? (
            <View className="max-w-[40%] shrink rounded bg-info-50 px-1.5 py-0.5">
              <Text className="text-xs text-info-700" numberOfLines={1}>
                {note.Category}
              </Text>
            </View>
          ) : null}
        </HStack>
        {preview ? (
          <Text size="sm" className="mt-1 text-typography-600" numberOfLines={2}>
            {preview}
          </Text>
        ) : null}
        {added ? <Text className="mt-1 text-xs text-typography-500">{added}</Text> : null}
      </Pressable>
      {onDelete ? (
        <Pressable
          onPress={() => onDelete(note)}
          accessibilityRole="button"
          accessibilityLabel={`${t('notes.delete_note')}: ${note.Title}`}
          testID={`note-delete-${note.NoteId}`}
          className="min-w-11 items-center justify-center rounded-r-xl"
        >
          <View>
            <Trash2 size={16} color={colors.error} />
          </View>
        </Pressable>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  edged: { borderLeftWidth: 3 },
});
