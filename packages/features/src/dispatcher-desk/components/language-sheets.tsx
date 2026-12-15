import { useDispatcherDeskStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import type { DispatcherLanguageOption, DispatcherLanguageSettings, DispatcherQueueItemData } from '@resgrid/models';
import { Button, ButtonText, CustomBottomSheet, HStack, Input, InputField, Loading, Pressable, Text, VStack } from '@resgrid/ui';
import React, { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';

import { useDeskActions } from '../hooks/use-desk-actions';

interface LanguagePickerProps {
  label: string;
  options: DispatcherLanguageOption[];
  value: string[];
  limit: number;
  onChange: (tags: string[]) => void;
  testID: string;
}

const matches = (option: DispatcherLanguageOption, query: string): boolean => [option.Name, option.NativeName, option.Tag].some((part) => part.toLocaleLowerCase().includes(query));

const LanguagePicker: React.FC<LanguagePickerProps> = ({ label, options, value, limit, onChange, testID }) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const search = query.trim().toLocaleLowerCase();
  const selected = options.filter((option) => value.includes(option.Tag));
  const suggestions = options.filter((option) => !value.includes(option.Tag) && matches(option, search)).slice(0, 8);

  const button = ({ Tag, NativeName, Name }: DispatcherLanguageOption, isSelected: boolean) => (
    <Pressable
      key={Tag}
      testID={testID + '-' + Tag}
      accessibilityRole={limit === 1 ? 'radio' : 'checkbox'}
      accessibilityState={{ checked: isSelected, disabled: !isSelected && limit > 1 && value.length >= limit }}
      disabled={isSelected ? false : limit > 1 && value.length >= limit}
      onPress={() => onChange(isSelected ? value.filter((tag) => tag !== Tag) : limit === 1 ? [Tag] : [...value, Tag])}
      className={isSelected ? 'min-h-[44px] rounded-lg border border-primary-500 bg-primary-50 px-3 py-2' : 'min-h-[44px] rounded-lg border border-outline-200 px-3 py-2'}
    >
      <Text className="font-medium text-typography-900">{NativeName}</Text>
      {NativeName !== Name ? (
        <Text size="xs" className="text-typography-600">
          {Name}
        </Text>
      ) : null}
    </Pressable>
  );

  return (
    <VStack space="xs" testID={testID}>
      <Text accessibilityRole="header" className="font-semibold text-typography-900">
        {label}
      </Text>
      {selected.map((option) => button(option, true))}
      <Input>
        <InputField value={query} onChangeText={setQuery} accessibilityLabel={label + ' · ' + t('dispatcher_desk.languages.search')} placeholder={t('dispatcher_desk.languages.search')} testID={testID + '-search'} />
      </Input>
      {suggestions.map((option) => button(option, false))}
      {suggestions.length === 0 ? (
        <Text size="sm" className="text-typography-600">
          {t('dispatcher_desk.languages.none')}
        </Text>
      ) : null}
    </VStack>
  );
};

interface LanguageSheetProps {
  userId?: string;
  onClose: () => void;
}

function useLanguageSettings(userId?: string) {
  const [data, setData] = useState<DispatcherLanguageSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setData(null);
    void useDispatcherDeskStore
      .getState()
      .loadLanguageSettings(userId)
      .then(
        (result) => {
          if (current) setData(result);
        },
        () => {
          if (current) setData(null);
        }
      )
      .finally(() => {
        if (current) setLoading(false);
      });

    return () => {
      current = false;
    };
  }, [attempt, userId]);

  return { data, loading, retry: () => setAttempt((count) => count + 1) };
}

const LanguageSheetBody: React.FC<{
  title: string;
  loading: boolean;
  loaded: boolean;
  busy?: boolean;
  retry: () => void;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, loading, loaded, busy, retry, onClose, children }) => {
  const { t } = useTranslation();

  return (
    <CustomBottomSheet isOpen onClose={onClose} isLoading={busy} snapPoints={[85]} testID="desk-language-sheet">
      <ScrollView className="flex-1" keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" className="mb-3 text-lg font-semibold text-typography-900">
          {title}
        </Text>
        {loading ? (
          <Loading />
        ) : loaded ? (
          children
        ) : (
          <VStack space="sm">
            <Text accessibilityRole="alert">{t('dispatcher_desk.languages.load_failed')}</Text>
            <Button onPress={retry}>
              <ButtonText>{t('common.refresh')}</ButtonText>
            </Button>
          </VStack>
        )}
      </ScrollView>
    </CustomBottomSheet>
  );
};

const ProfileForm: React.FC<LanguageSheetProps & { data: DispatcherLanguageSettings; retry: () => void; setBusy: (busy: boolean) => void }> = ({ userId, data, retry, setBusy, onClose }) => {
  const { t } = useTranslation();
  const [spoken, setSpoken] = useState(data.Profile.SpokenLanguages);
  const [written, setWritten] = useState(data.Profile.WrittenLanguages);
  const [editingShift, setEditingShift] = useState(false);
  const [unavailableSpoken, setUnavailableSpoken] = useState(data.ShiftOverride?.UnavailableSpoken.filter((tag) => data.Profile.SpokenLanguages.includes(tag)) ?? []);
  const [unavailableWritten, setUnavailableWritten] = useState(data.ShiftOverride?.UnavailableWritten.filter((tag) => data.Profile.WrittenLanguages.includes(tag)) ?? []);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const save = async () => {
    setSaving(true);
    setBusy(true);
    setFailed(false);

    try {
      const store = useDispatcherDeskStore.getState();
      const shift = editingShift ? data.ShiftOverride : null;

      const saved = shift
        ? await store.saveShiftLanguages({
            UserId: userId,
            ExpectedRevision: shift.Revision,
            ShiftDayId: shift.ShiftDayId,
            UnavailableSpoken: unavailableSpoken,
            UnavailableWritten: unavailableWritten,
          })
        : await store.saveLanguageSettings({ UserId: userId, ExpectedRevision: data.Profile.Revision, SpokenLanguages: spoken, WrittenLanguages: written });

      if (saved) onClose();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
      setBusy(false);
    }
  };

  return (
    <VStack space="lg" className="pb-4">
      <Text size="sm" className="text-typography-700">
        {t(editingShift ? 'dispatcher_desk.languages.shift_help' : 'dispatcher_desk.languages.help')}
      </Text>
      {data.ShiftOverride ? (
        <Button variant="outline" isDisabled={saving} onPress={() => setEditingShift((value) => !value)}>
          <ButtonText>{t(editingShift ? 'dispatcher_desk.languages.permanent_profile' : 'dispatcher_desk.languages.shift_profile')}</ButtonText>
        </Button>
      ) : null}
      <LanguagePicker
        label={t(editingShift ? 'dispatcher_desk.languages.unavailable_spoken' : 'dispatcher_desk.languages.spoken')}
        options={editingShift ? data.Languages.filter(({ Tag }) => data.Profile.SpokenLanguages.includes(Tag)) : data.Languages}
        value={editingShift ? unavailableSpoken : spoken}
        limit={24}
        onChange={editingShift ? setUnavailableSpoken : setSpoken}
        testID="desk-spoken-languages"
      />
      <LanguagePicker
        label={t(editingShift ? 'dispatcher_desk.languages.unavailable_written' : 'dispatcher_desk.languages.written')}
        options={editingShift ? data.Languages.filter(({ Tag }) => data.Profile.WrittenLanguages.includes(Tag)) : data.Languages}
        value={editingShift ? unavailableWritten : written}
        limit={24}
        onChange={editingShift ? setUnavailableWritten : setWritten}
        testID="desk-written-languages"
      />
      {failed ? (
        <VStack space="xs">
          <Text accessibilityRole="alert">{t('dispatcher_desk.languages.save_failed')}</Text>
          <Button variant="outline" onPress={retry}>
            <ButtonText>{t('common.refresh')}</ButtonText>
          </Button>
        </VStack>
      ) : null}
      <HStack space="sm">
        <Button variant="outline" onPress={onClose} isDisabled={saving}>
          <ButtonText>{t('common.cancel')}</ButtonText>
        </Button>
        <Button onPress={() => void save()} isDisabled={saving} testID="desk-languages-save">
          <ButtonText>{t('common.save')}</ButtonText>
        </Button>
      </HStack>
    </VStack>
  );
};

export const DispatcherLanguageSheet: React.FC<LanguageSheetProps> = ({ userId, onClose }) => {
  const { t } = useTranslation();
  const { data, loading, retry } = useLanguageSettings(userId);
  const [busy, setBusy] = useState(false);

  return (
    <LanguageSheetBody title={t(userId ? 'dispatcher_desk.languages.edit' : 'dispatcher_desk.languages.mine')} loaded={data != null} loading={loading} busy={busy} retry={retry} onClose={onClose}>
      {data ? <ProfileForm data={data} userId={userId} onClose={onClose} retry={retry} setBusy={setBusy} /> : null}
    </LanguageSheetBody>
  );
};

export const ReporterLanguageSheet: React.FC<{ item: DispatcherQueueItemData; onClose: () => void }> = ({ item, onClose }) => {
  const { t } = useTranslation();
  const { data, loading, retry } = useLanguageSettings();
  const actions = useDeskActions();
  const [value, setValue] = useState(item.ReporterLanguage ? [item.ReporterLanguage] : []);
  const [expectedVersion] = useState(item.Version);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (expectedVersion == null) return;
    setBusy(true);

    try {
      const outcome = await actions.run(() =>
        useDispatcherDeskStore.getState().setReporterLanguage({
          ItemId: item.DispatcherQueueItemId,
          ExpectedVersion: expectedVersion,
          Language: value[0] ?? null,
        })
      );

      if (outcome.ok) onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <LanguageSheetBody title={t('dispatcher_desk.languages.reporter')} loaded={data != null} loading={loading} busy={busy} retry={retry} onClose={onClose}>
      {data ? (
        <VStack space="md" className="pb-4">
          <LanguagePicker label={t('dispatcher_desk.languages.reporter')} options={data.Languages} value={value} limit={1} onChange={setValue} testID="desk-reporter-language-picker" />
          <HStack space="sm">
            <Button variant="outline" onPress={onClose} isDisabled={busy}>
              <ButtonText>{t('common.cancel')}</ButtonText>
            </Button>
            <Button onPress={() => void save()} isDisabled={busy} testID="desk-reporter-language-save">
              <ButtonText>{t('common.save')}</ButtonText>
            </Button>
          </HStack>
        </VStack>
      ) : null}
    </LanguageSheetBody>
  );
};
