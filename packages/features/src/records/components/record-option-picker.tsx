import { CallModalFrame } from '@resgrid/features/calls';
import { useTranslation } from '@resgrid/i18n';
import type { RecordOptionSchema } from '@resgrid/models';
import { FlatList, Input, InputField, InputIcon, InputSlot, Pressable, Text, useThemeColors } from '@resgrid/ui';
import { Check, ChevronDown, Search } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

export interface RecordOptionPickerProps {
  label: string;
  options: RecordOptionSchema[];
  /** The picked option's key, or ''. */
  value: string;
  disabled?: boolean;
  onChange: (key: string) => void;
  testID?: string;
}

/** One choice from a list too long for chips (the roster, the units): a field that opens a searchable list. */
export const RecordOptionPicker: React.FC<RecordOptionPickerProps> = ({ label, options, value, disabled = false, onChange, testID = 'record-option' }) => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const picked = value ? (options.find((option) => option.Key === value)?.Label ?? value) : '';

  const visible = useMemo(() => {
    const text = query.trim().toLowerCase();

    return text ? options.filter((option) => option.Label.toLowerCase().includes(text)) : options;
  }, [options, query]);

  const open = () => {
    setQuery('');
    setIsOpen(true);
  };

  const pick = useCallback(
    (key: string) => {
      onChange(key);
      setIsOpen(false);
    },
    [onChange]
  );

  const renderItem = useCallback(
    ({ item }: { item: RecordOptionSchema }) => (
      <Pressable
        onPress={() => pick(item.Key)}
        accessibilityRole="button"
        accessibilityLabel={item.Label || t('common.none')}
        accessibilityState={{ selected: item.Key === value }}
        testID={`${testID}-choice-${item.Key || 'none'}`}
        className="flex-row items-center border-b border-outline-100 px-4 py-3"
      >
        <Text className={item.Key ? 'flex-1 text-typography-900' : 'flex-1 text-typography-500'}>{item.Label || t('common.none')}</Text>
        {item.Key === value ? (
          <View>
            <Check size={18} color={colors.primary} />
          </View>
        ) : null}
      </Pressable>
    ),
    [colors.primary, pick, t, testID, value]
  );

  return (
    <View>
      <Pressable
        onPress={open}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={picked ? `${label}: ${picked}` : label}
        accessibilityState={{ disabled }}
        testID={testID}
        className={`flex-row items-center rounded border border-outline-300 px-3 py-2 ${disabled ? 'opacity-50' : ''}`}
      >
        <Text className={picked ? 'flex-1 text-typography-900' : 'flex-1 text-typography-500'} numberOfLines={1}>
          {picked || t('records.choose')}
        </Text>
        <View>
          <ChevronDown size={16} color={colors.icon} />
        </View>
      </Pressable>
      <CallModalFrame isOpen={isOpen} onClose={() => setIsOpen(false)} title={label} scrollable={false} testID={`${testID}-list`}>
        <View style={styles.search}>
          <Input variant="outline" size="sm">
            <InputSlot className="pl-3">
              <InputIcon as={Search} />
            </InputSlot>
            <InputField value={query} onChangeText={setQuery} placeholder={t('common.search')} accessibilityLabel={t('common.search')} testID={`${testID}-search`} />
          </Input>
        </View>
        {visible.length === 0 ? (
          <Text className="py-4 text-center text-typography-500">{t('common.no_results_found')}</Text>
        ) : (
          <FlatList
            data={query.trim() ? visible : [{ Key: '', Label: '' }, ...visible]}
            keyExtractor={(option: RecordOptionSchema) => option.Key || 'none'}
            renderItem={renderItem}
            keyboardShouldPersistTaps="handled"
            avoidsKeyboard
          />
        )}
      </CallModalFrame>
    </View>
  );
};

const styles = StyleSheet.create({
  search: { paddingHorizontal: 16, paddingVertical: 8 },
});
