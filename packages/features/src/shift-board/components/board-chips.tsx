import { Pressable, Text } from '@resgrid/ui';
import React from 'react';
import { StyleSheet, View } from 'react-native';

export interface BoardChipOption {
  /** Unique within the row; also the end of each chip's test id. */
  value: string;
  label: string;
}

export interface BoardChipsProps {
  options: readonly BoardChipOption[];
  /** The chosen value, or null before one is picked. */
  selected: string | null;
  onSelect: (value: string) => void;
  isDisabled?: boolean;
  accessibilityLabel: string;
  testID: string;
}

/** One choice of a few (a scope, a group): radio chips with 44 pt targets, no native picker, working in sheets and on web. */
export const BoardChips: React.FC<BoardChipsProps> = ({ options, selected, onSelect, isDisabled = false, accessibilityLabel, testID }) => (
  <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} testID={testID}>
    {options.map((option) => {
      const isSelected = selected === option.value;

      return (
        <Pressable
          key={option.value}
          onPress={() => onSelect(option.value)}
          disabled={isDisabled}
          accessibilityRole="radio"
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
