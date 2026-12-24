import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Platform, StyleSheet } from 'react-native';

import { Input, InputField } from '../input';
import { SearchInput } from '../search-input';

const Harness: React.FC<{ isDisabled?: boolean }> = ({ isDisabled }) => {
  const [query, setQuery] = React.useState('');

  return <SearchInput value={query} onChangeText={setQuery} placeholder="Search calls..." isDisabled={isDisabled} testID="calls-search" />;
};

describe('SearchInput', () => {
  it('is named by its placeholder and offers to clear only what was typed', async () => {
    await render(<Harness />);
    expect(screen.getByTestId('calls-search').props['aria-label']).toBe('Search calls...');
    expect(screen.queryByTestId('calls-search-clear')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('calls-search'), 'fire');
    await fireEvent.press(screen.getByTestId('calls-search-clear'));

    expect(screen.getByTestId('calls-search').props.value).toBe('');
    expect(screen.queryByTestId('calls-search-clear')).toBeNull();
  });
});

describe('text field padding on Android', () => {
  afterEach(() => jest.restoreAllMocks());

  it('is set under the names its text field knows, so the system’s own padding is not used', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await render(
      <Input>
        <InputField testID="field" />
      </Input>
    );

    expect(StyleSheet.flatten(screen.getByTestId('field').props.style)).toMatchObject({ paddingHorizontal: 12, paddingVertical: 0 });
  });
});
