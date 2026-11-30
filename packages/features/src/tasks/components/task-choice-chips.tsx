import { Pressable, Text } from '@resgrid/ui';
import React from 'react';
import { StyleSheet, View } from 'react-native';

export interface TaskChoiceOption {
  value: string;
  label: string;
}

export interface TaskChoiceChipsProps {
  options: readonly TaskChoiceOption[];
  value: string;
  onChange: (value: string) => void;
  accessibilityLabel?: string;
  testID: string;
}

/** Single-choice chips (44 px targets) for category, priority and who a task is for; no native picker, so they work on web too. */
export const TaskChoiceChips: React.FC<TaskChoiceChipsProps> = ({ options, value, onChange, accessibilityLabel, testID }) => (
  <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} testID={testID}>
    {options.map((option) => {
      const isSelected = option.value === value;

      return (
        <Pressable
          key={option.value || '__none'}
          onPress={() => onChange(option.value)}
          accessibilityRole="radio"
          // A radio's state is `checked` (aria-checked on web); `selected` is not one a radio has.
          accessibilityState={{ checked: isSelected }}
          accessibilityLabel={option.label}
          testID={`${testID}-${option.value || 'none'}`}
          className={`mb-2 mr-2 min-h-[44px] justify-center rounded-full border px-4 ${isSelected ? 'border-primary-600 bg-primary-100' : 'border-outline-300 bg-background-0'}`}
        >
          <Text className={isSelected ? 'font-semibold text-primary-800' : 'text-typography-700'}>{option.label}</Text>
        </Pressable>
      );
    })}
  </View>
);

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
});
