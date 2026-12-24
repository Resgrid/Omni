import { useTranslation } from '@resgrid/i18n';
import { Search, X } from 'lucide-react-native';
import React from 'react';

import { Input, InputField, InputIcon, InputSlot } from '../input';

export interface SearchInputProps extends Omit<React.ComponentProps<typeof InputField>, 'value' | 'onChangeText' | 'placeholder' | 'className' | 'style' | 'testID'> {
  value: string;
  onChangeText: (query: string) => void;
  /** Also what a screen reader calls the box, unless `accessibilityLabel` says more. */
  placeholder: string;
  size?: 'sm' | 'md' | 'lg';
  isDisabled?: boolean;
  /** Classes of the box, not of the text in it. */
  className?: string;
  testID?: string;
}

/** The search box of a list or picker: magnifier, text, and a clear button once something is typed. */
export const SearchInput: React.FC<SearchInputProps> = ({ value, onChangeText, placeholder, accessibilityLabel, size = 'md', isDisabled = false, className, testID, ...field }) => {
  const { t } = useTranslation();

  return (
    <Input variant="outline" size={size} isDisabled={isDisabled} className={className}>
      <InputSlot className="pl-3">
        <InputIcon as={Search} />
      </InputSlot>
      <InputField autoCorrect={false} returnKeyType="search" {...field} value={value} onChangeText={onChangeText} placeholder={placeholder} accessibilityLabel={accessibilityLabel ?? placeholder} testID={testID} />
      {value && !isDisabled ? (
        <InputSlot className="h-full pr-3" hitSlop={8} onPress={() => onChangeText('')} accessibilityRole="button" accessibilityLabel={t('common.clear_search')} testID={testID ? `${testID}-clear` : undefined}>
          <InputIcon as={X} />
        </InputSlot>
      ) : null}
    </Input>
  );
};
