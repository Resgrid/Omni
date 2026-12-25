interface FieldNameProps {
  'aria-label'?: string;
  accessibilityLabel?: string;
  placeholder?: string;
}

/**
 * What a screen reader calls a text field: its label, else its placeholder. gluestack names a field "Input Field" unless it
 * has an `aria-label`, and React Native prefers that over `accessibilityLabel`, so every field was read out the same.
 */
export const textFieldName = ({ 'aria-label': ariaLabel, accessibilityLabel, placeholder }: FieldNameProps): string => ariaLabel ?? accessibilityLabel ?? placeholder ?? '';
