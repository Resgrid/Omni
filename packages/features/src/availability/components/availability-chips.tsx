import { Pressable, Text, View } from '@resgrid/ui';
import React from 'react';
import { StyleSheet } from 'react-native';

export interface AvailabilityChipOption<T extends string | number> {
  value: T;
  label: string;
}

export interface AvailabilityChipsProps<T extends string | number> {
  options: readonly AvailabilityChipOption<T>[];
  /** One value (radio) or the values picked (checkboxes). */
  isSelected: (value: T) => boolean;
  onPress: (value: T) => void;
  /** Checkboxes (days) rather than one choice. */
  multiple?: boolean;
  label: string;
  testID: string;
}

/** A wrapping row of 44 pt chips: one choice (kind, length) or several (days). */
export function AvailabilityChips<T extends string | number>({ options, isSelected, onPress, multiple = false, label, testID }: AvailabilityChipsProps<T>) {
  return (
    <View style={styles.wrap} accessibilityRole={multiple ? undefined : 'radiogroup'} accessibilityLabel={label} testID={testID}>
      {options.map((option) => {
        const selected = isSelected(option.value);

        return (
          <Pressable
            key={String(option.value)}
            onPress={() => onPress(option.value)}
            accessibilityRole={multiple ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: selected }}
            accessibilityLabel={option.label}
            testID={`${testID}-${option.value}`}
            className={`mb-2 mr-2 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border px-4 ${selected ? 'border-primary-600 bg-primary-100' : 'border-outline-300 bg-background-0'}`}
          >
            <Text className={selected ? 'font-semibold text-primary-800' : 'text-typography-700'}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
});
