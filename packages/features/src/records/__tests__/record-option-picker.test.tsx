import '../../calls/__tests__/test-setup';

import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { RecordOptionPicker } from '../components/record-option-picker';

const options = ['Alex', 'Blair', 'Casey'].map((Label) => ({ Key: Label.toLowerCase(), Label }));

describe('RecordOptionPicker', () => {
  it('searches the list, picks one and can clear it', async () => {
    const onChange = jest.fn();

    await render(<RecordOptionPicker label="Person" options={options} value="alex" onChange={onChange} testID="pick" />);
    expect(screen.getByText('Alex')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('pick'));
    await fireEvent.changeText(screen.getByTestId('pick-search'), 'bla');
    expect(screen.queryByTestId('pick-choice-casey')).toBeNull();
    await fireEvent.press(screen.getByTestId('pick-choice-blair'));
    expect(onChange).toHaveBeenLastCalledWith('blair');

    await fireEvent.press(screen.getByTestId('pick'));
    await fireEvent.press(screen.getByTestId('pick-choice-none'));
    expect(onChange).toHaveBeenLastCalledWith('');
  });
});
