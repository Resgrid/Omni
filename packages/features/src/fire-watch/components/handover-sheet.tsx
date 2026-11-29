import { useAuthStore } from '@resgrid/auth';
import { usePersonnelStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import type { FireWatchView, PersonnelInfoResultData } from '@resgrid/models';
import { CustomBottomSheet, Input, InputField, Pressable, ScrollView, Text, VStack } from '@resgrid/ui';
import React, { useEffect, useMemo, useState } from 'react';

import { handoverCandidates } from '../lib/watch-format';

/** Most members listed at once; the search narrows a large department. */
const SHOWN_MAX = 60;

const fullName = (person: Pick<PersonnelInfoResultData, 'FirstName' | 'LastName'>): string => `${person.FirstName ?? ''} ${person.LastName ?? ''}`.trim();

export interface HandoverSheetProps {
  isOpen: boolean;
  view: FireWatchView;
  busy?: boolean;
  onClose: () => void;
  onSelect: (userId: string, name: string) => void;
}

/**
 * Picks the member a watch is handed over to (from the department's personnel, kept on the device): everyone but the
 * current watchers and the hot-work operator. The watch moves only once they accept it.
 */
export const HandoverSheet: React.FC<HandoverSheetProps> = ({ isOpen, view, busy = false, onClose, onSelect }) => {
  const { t } = useTranslation();
  const userId = useAuthStore((state) => state.userId);
  const personnel = usePersonnelStore((state) => state.personnel);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (isOpen && personnel.length === 0) void usePersonnelStore.getState().fetchPersonnel();

    if (!isOpen) setQuery('');
  }, [isOpen, personnel.length]);

  const candidates = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);

    return handoverCandidates(personnel, view, userId)
      .filter((person) => {
        const haystack = `${fullName(person)} ${person.GroupName ?? ''}`.toLowerCase();

        return words.every((word) => haystack.includes(word));
      })
      .sort((a, b) => fullName(a).localeCompare(fullName(b)))
      .slice(0, SHOWN_MAX);
  }, [personnel, query, userId, view]);

  return (
    <CustomBottomSheet isOpen={isOpen} onClose={onClose} isLoading={busy} snapPoints={[80]} testID="fire-watch-handover-sheet">
      <VStack space="sm" className="flex-1">
        <Text className="text-lg font-bold text-typography-900" accessibilityRole="header">
          {t('fire_watch.handover_title')}
        </Text>
        <Text className="text-sm text-typography-600">{t('fire_watch.handover_help')}</Text>
        <Input>
          <InputField value={query} onChangeText={setQuery} placeholder={t('fire_watch.handover_search')} accessibilityLabel={t('fire_watch.handover_search')} testID="fire-watch-handover-search" />
        </Input>
        <ScrollView className="flex-1" keyboardShouldPersistTaps="handled">
          {candidates.length === 0 ? <Text className="py-4 text-center text-typography-500">{t('fire_watch.handover_none')}</Text> : null}
          {candidates.map((person) => (
            <Pressable
              key={person.UserId}
              onPress={() => onSelect(person.UserId, fullName(person))}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={t('fire_watch.handover_to', { name: fullName(person) })}
              className="border-b border-outline-100 py-3"
              testID={`fire-watch-handover-${person.UserId}`}
            >
              <Text className="text-typography-900">{fullName(person) || t('fire_watch.unknown_member')}</Text>
              {person.GroupName ? <Text className="text-sm text-typography-500">{person.GroupName}</Text> : null}
            </Pressable>
          ))}
        </ScrollView>
      </VStack>
    </CustomBottomSheet>
  );
};
