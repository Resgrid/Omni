import { Modal, ModalContent, NativeModal, Text } from '@resgrid/ui';
import { act, screen } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import React from 'react';

// The real router: a screen stays mounted, its open sheet included, when another page opens over it.
jest.unmock('expo-router');

jest.unmock('expo-linking');

jest.unmock('expo-status-bar');

jest.mock('react-native-safe-area-context', () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default);

const hidden = { includeHiddenElements: true } as const;
const isOpen = (text: string) => screen.queryByText(text, hidden) !== null;

const NativeSheet = () => (
  <NativeModal visible testID="picker">
    <Text>Pick one</Text>
  </NativeModal>
);

const GluestackSheet = () => (
  <Modal isOpen useRNModal>
    <ModalContent>
      <Text>Pick one</Text>
    </ModalContent>
  </Modal>
);

const CallScreen = () => <Text>Call 7</Text>;

describe('a sheet open on a screen that another page covers', () => {
  it.each([
    ['a native modal', () => <NativeSheet />],
    ['a gluestack modal', () => <GluestackSheet />],
  ])('goes with its screen and is back with it: %s', async (_name, FormScreen) => {
    await renderRouter({ _layout: () => <Stack />, index: FormScreen, 'call/[id]': CallScreen }, { initialUrl: '/' });
    expect(isOpen('Pick one')).toBe(true);

    await act(async () => router.push('/call/7'));
    expect([isOpen('Call 7'), isOpen('Pick one')]).toEqual([true, false]);

    await act(async () => router.back());
    expect(isOpen('Pick one')).toBe(true);
  });

  it('leaves a pop-up of the shell, which belongs to no screen, where it is', async () => {
    const wrapper = ({ children }: React.PropsWithChildren) => (
      <>
        {children}
        <NativeSheet />
      </>
    );

    await renderRouter({ _layout: () => <Stack />, index: () => <Text>Home</Text>, 'call/[id]': CallScreen }, { initialUrl: '/', wrapper });

    await act(async () => router.push('/call/7'));
    expect([isOpen('Call 7'), isOpen('Pick one')]).toEqual([true, true]);
  });
});
