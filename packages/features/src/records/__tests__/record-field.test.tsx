import '../../calls/__tests__/test-setup';

import { type RecordFieldSchema, RmsFieldClassification, RmsFieldType } from '@resgrid/models';
import { render, screen } from '@testing-library/react-native';
import React from 'react';

import { RecordField } from '../components/record-field';

const select = (Type: RmsFieldType, active: number): RecordFieldSchema => ({
  Key: 'cause',
  Label: 'Cause',
  Type,
  Classification: RmsFieldClassification.Standard,
  Options: [
    ...Array.from({ length: active }, (_, index) => ({ Key: `k${index}`, Label: `Choice ${index}` })),
    { Key: 'held', Label: 'Retired, recorded', IsInactive: true },
    { Key: 'gone', Label: 'Retired, unused', IsInactive: true },
  ],
});

describe('RecordField with a retired option', () => {
  it.each([
    ['a searchable list', select(RmsFieldType.SingleSelect, 20), { Value: 'held' }],
    ['chips', select(RmsFieldType.SingleSelect, 3), { Value: 'held' }],
    ['multiple chips', select(RmsFieldType.MultiSelect, 3), { Values: ['k1', 'held'] }],
  ])('names the one the record holds and offers no other, as %s', async (_control, field, value) => {
    await render(<RecordField field={field} value={{ SectionKey: 'main', FieldKey: 'cause', ...value }} required={false} onChange={jest.fn()} testID="field" />);
    expect(screen.getByText('Retired, recorded')).toBeTruthy();
    expect(screen.queryByText('Retired, unused')).toBeNull();
    expect(screen.queryByText('held')).toBeNull();
  });
});
