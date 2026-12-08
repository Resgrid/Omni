import { Pressable, Text } from '@resgrid/ui';
import React from 'react';
import { StyleSheet, View } from 'react-native';

export interface ShiftChoiceOption {
  /** Unique within the group; also the end of each chip's test id. */
  value: string;
  label: string;
}

export interface ShiftChoiceChipsProps {
  options: readonly ShiftChoiceOption[];
  /** The chosen values: one for a single choice, any number for several. */
  selected: readonly string[];
  onToggle: (value: string) => void;
  /** Several may be chosen (checkboxes); otherwise one (radios). */
  multiple?: boolean;
  isDisabled?: boolean;
  accessibilityLabel: string;
  testID: string;
}

/**
 * Choice chips for the Shifts SM5 forms (a cause, a seat, a reason, a status filter, a group, roles): no native picker, 44 pt targets,
 * and they work in sheets and on web.
 */
export const ShiftChoiceChips: React.FC<ShiftChoiceChipsProps> = ({ options, selected, onToggle, multiple = false, isDisabled = false, accessibilityLabel, testID }) => (
  <View style={styles.wrap} accessibilityRole={multiple ? undefined : 'radiogroup'} accessibilityLabel={accessibilityLabel} testID={testID}>
    {options.map((option) => {
      const isSelected = selected.includes(option.value);

      return (
        <Pressable
          key={option.value}
          onPress={() => onToggle(option.value)}
          disabled={isDisabled}
          accessibilityRole={multiple ? 'checkbox' : 'radio'}
          accessibilityState={{ checked: isSelected, disabled: isDisabled }}
          accessibilityLabel={option.label}
          testID={`${testID}-${option.value}`}
          className={`mb-2 mr-2 min-h-[44px] justify-center rounded-full border px-4 ${isSelected ? 'border-primary-600 bg-primary-100' : 'border-outline-300 bg-background-0'}`}
        >
          <Text size="sm" className={isSelected ? 'font-semibold text-primary-800' : 'text-typography-700'}>
            {option.label}
          </Text>
        </Pressable>
      );
    })}
  </View>
);

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
});
