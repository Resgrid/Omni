import { useTranslation } from '@resgrid/i18n';
import type { RecordOptionSchema, RecordValueInput } from '@resgrid/models';
import { Text } from '@resgrid/ui';
import React, { useMemo } from 'react';

import { RecordOptionPicker } from './record-option-picker';

export interface RecordReferenceProps {
  label: string;
  value: RecordValueInput | undefined;
  options: RecordOptionSchema[];
  /** The reference as the server recorded it; its name stands for that id even when the list no longer has it. */
  recorded?: RecordOptionSchema;
  disabled: boolean;
  onChange: (next: Partial<RecordValueInput>) => void;
  testID?: string;
}

const NO_REFERENCE = '–';

/** A field that names a person, unit, group, contact or call: its name to read, a searchable list to change it, never the id. */
export const RecordReference: React.FC<RecordReferenceProps> = ({ label, value, options, recorded, disabled, onChange, testID }) => {
  const { t } = useTranslation();
  const id = value?.ReferenceId || value?.Value || '';

  const choices = useMemo(() => {
    if (!id) return options;

    if (recorded?.Key === id) return [recorded, ...options.filter((option) => option.Key !== id)];

    return options.some((option) => option.Key === id) ? options : [{ Key: id, Label: t('common.unknown') }, ...options];
  }, [id, options, recorded, t]);

  if (disabled) {
    return (
      <Text className="text-typography-900" testID={testID}>
        {choices.find((option) => option.Key === id)?.Label ?? NO_REFERENCE}
      </Text>
    );
  }

  return <RecordOptionPicker label={label} options={choices} value={id} onChange={(key) => onChange({ Value: key, ReferenceId: key || null })} testID={testID} />;
};
