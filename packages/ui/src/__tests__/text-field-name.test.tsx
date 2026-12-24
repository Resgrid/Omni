import { render, screen } from '@testing-library/react-native';
import React from 'react';

import { Input, InputField } from '../input';
import { Textarea, TextareaInput } from '../textarea';

describe('what a screen reader calls a text field', () => {
  it('is its label, else its placeholder, never gluestack’s "Input Field"', async () => {
    await render(
      <>
        <Input>
          <InputField accessibilityLabel="Name" placeholder="Enter the name" testID="labelled" />
        </Input>
        <Input>
          <InputField placeholder="Search calls..." testID="search" />
        </Input>
        <Textarea>
          <TextareaInput accessibilityLabel="Nature" testID="nature" />
        </Textarea>
        <Input>
          <InputField testID="unnamed" />
        </Input>
      </>
    );

    const name = (testID: string) => screen.getByTestId(testID).props['aria-label'];
    expect([name('labelled'), name('search'), name('nature'), name('unnamed')]).toEqual(['Name', 'Search calls...', 'Nature', '']);
  });
});
