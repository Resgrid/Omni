import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Keyboard, Platform, Text } from 'react-native';

import { CustomBottomSheet } from '../bottom-sheet';
import { Modal } from '../modal';
import { NativeModal } from '../native-modal';
import { MODAL_ANIMATED_DISMISS_MS, MODAL_INSTANT_DISMISS_MS, MODAL_UNSEEN_AFTER_MS, resetModalWindowTurns } from '../native-modal/window-turn';
import { SideDrawer } from '../side-drawer';

const hidden = { includeHiddenElements: true } as const;
const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
const setPlatform = (os: typeof Platform.OS) => Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
const isOpen = (testID: string) => screen.queryByTestId(testID, hidden) !== null;

function Pair({ first, second, secondInside = false }: { first: boolean; second: boolean; secondInside?: boolean }) {
  const dialog = (
    <NativeModal visible={second} transparent animationType="fade" testID="second">
      <Text>Discard changes?</Text>
    </NativeModal>
  );

  return (
    <>
      <NativeModal visible={first} transparent animationType="fade" testID="first">
        <Text>Menu</Text>
        {secondInside ? dialog : null}
      </NativeModal>
      {secondInside ? null : dialog}
    </>
  );
}

// iOS drops a modal opened while another is still up, and React Native then takes it for shown: the "discard changes?"
// question asked as Dispatch's menu closed never appeared, and New Call took no more touches.
describe('native modals take turns on iOS', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    resetModalWindowTurns({ waitsForDismissal: true });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens a modal once the one closing before it has gone', async () => {
    const { rerender } = await render(<Pair first second={false} />);

    await fireEvent(screen.getByTestId('first', hidden), 'show');
    await rerender(<Pair first={false} second />);
    expect(isOpen('second')).toBe(false);

    await wait(MODAL_ANIMATED_DISMISS_MS);
    expect(isOpen('second')).toBe(true);
  });

  it.each([
    ['the side menu', SideDrawer],
    ['a bottom sheet', CustomBottomSheet],
  ])('opens a question asked by the press that closes %s', async (_name, Overlay) => {
    const Page = ({ isMenuOpen, isAsking }: { isMenuOpen: boolean; isAsking: boolean }) => (
      <>
        <Overlay isOpen={isMenuOpen} onClose={jest.fn()} testID="menu">
          <Text>Calls</Text>
        </Overlay>
        <NativeModal visible={isAsking} testID="question" />
      </>
    );

    const { rerender } = await render(<Page isMenuOpen isAsking={false} />);

    await wait(500);
    expect(isOpen('menu')).toBe(true);
    await rerender(<Page isMenuOpen={false} isAsking />);
    expect(isOpen('question')).toBe(false);

    await wait(500);
    await wait(MODAL_INSTANT_DISMISS_MS);
    expect(isOpen('menu')).toBe(false);
    expect(isOpen('question')).toBe(true);
  });

  it('opens a modal inside another at once', async () => {
    await render(<Pair first second secondInside />);
    expect(isOpen('second')).toBe(true);
  });

  it('never opens a modal closed again while it waited', async () => {
    const { rerender } = await render(<Pair first second />);

    expect(isOpen('second')).toBe(false);
    await rerender(<Pair first second={false} />);
    await rerender(<Pair first={false} second={false} />);
    await wait(MODAL_ANIMATED_DISMISS_MS);
    expect(isOpen('second')).toBe(false);
  });

  it('is not held up by a modal that never appeared (its screen is covered)', async () => {
    await render(<Pair first second />);
    await wait(MODAL_UNSEEN_AFTER_MS);
    expect(isOpen('second')).toBe(true);
  });

  it('waits as long as a modal on screen stays open', async () => {
    await render(<Pair first second />);
    await fireEvent(screen.getByTestId('first', hidden), 'show');
    await wait(MODAL_UNSEEN_AFTER_MS * 2);
    expect(isOpen('second')).toBe(false);
  });

  it('holds a gluestack dialog in its own window back as well', async () => {
    const Page = ({ isMenuOpen }: { isMenuOpen: boolean }) => (
      <>
        <NativeModal visible={isMenuOpen} testID="menu" />
        <Modal isOpen={!isMenuOpen} useRNModal>
          <Text>Verify it is you</Text>
        </Modal>
      </>
    );

    const { rerender } = await render(<Page isMenuOpen />);

    await rerender(<Page isMenuOpen={false} />);
    expect(screen.queryByText('Verify it is you', hidden)).toBeNull();
    await wait(MODAL_INSTANT_DISMISS_MS);
    expect(screen.getByText('Verify it is you', hidden)).toBeTruthy();
  });

  it('leaves Android and the web alone, which stack modals themselves', async () => {
    const original = Platform.OS;

    setPlatform('android');

    try {
      await render(<Pair first second />);
      expect(isOpen('second')).toBe(true);
    } finally {
      setPlatform(original);
    }
  });
});

// An identity check, an incoming push or an offer is mounted once at the app's root and comes up at any moment: iOS cannot
// present it beside a sheet that is open, so there it is a view over the whole window.
describe('pop-ups above everything', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    resetModalWindowTurns({ waitsForDismissal: true });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const App = ({ isSheetOpen, children }: { isSheetOpen: boolean; children: React.ReactNode }) => (
    <>
      <CustomBottomSheet isOpen={isSheetOpen} onClose={jest.fn()} testID="sheet">
        <Text>Roster</Text>
      </CustomBottomSheet>
      {children}
    </>
  );

  it.each([
    [
      'a NativeModal',
      <NativeModal key="native" visible aboveEverything transparent animationType="fade" testID="popup">
        <Text>Offer</Text>
      </NativeModal>,
    ],
    [
      'a gluestack Modal',
      <Modal key="gluestack" isOpen aboveEverything testID="popup">
        <Text>Offer</Text>
      </Modal>,
    ],
  ])('shows %s over an open sheet at once, and keeps it when the sheet closes', async (_name, popup) => {
    const { rerender } = await render(<App isSheetOpen>{null}</App>);

    await wait(500);
    await rerender(<App isSheetOpen>{popup}</App>);
    expect(isOpen('sheet')).toBe(true);
    expect(screen.getByText('Offer', hidden)).toBeTruthy();

    await rerender(<App isSheetOpen={false}>{popup}</App>);
    await wait(500);
    expect(isOpen('sheet')).toBe(false);
    expect(screen.getByText('Offer', hidden)).toBeTruthy();
  });

  it('never holds up a sheet that opens after it', async () => {
    const popup = <NativeModal visible aboveEverything testID="popup" />;
    const { rerender } = await render(<App isSheetOpen={false}>{popup}</App>);

    await rerender(<App isSheetOpen>{popup}</App>);
    expect(isOpen('sheet')).toBe(true);
  });

  it('puts away the keyboard of the field underneath', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');

    await render(<NativeModal visible aboveEverything />);
    expect(dismiss).toHaveBeenCalled();
  });

  it('draws a dialog opened from inside it in the same place, which has no screen to present one from', async () => {
    await render(
      <NativeModal visible aboveEverything>
        <NativeModal visible testID="inner" />
      </NativeModal>
    );

    // Which native view holds the dialog is what is tested.
    expect(screen.getByTestId('inner', hidden).parent?.type).toBe('RNSFullWindowOverlay');
  });

  it('stays a native modal on Android', async () => {
    const original = Platform.OS;

    setPlatform('android');

    try {
      await render(<NativeModal visible aboveEverything testID="popup" />);
      expect(screen.getByTestId('popup', hidden).type).toBe('Modal');
    } finally {
      setPlatform(original);
    }
  });
});

describe('the soft keyboard of the screen underneath', () => {
  const platform = Platform.OS;
  let dismiss: jest.SpyInstance;

  beforeEach(() => {
    dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
  });

  afterEach(() => {
    dismiss.mockRestore();
    setPlatform(platform);
  });

  it('is put away when a modal opens, once, and not while it stays closed', async () => {
    const { rerender } = await render(<NativeModal visible={false} testID="sheet" />);
    expect(dismiss).not.toHaveBeenCalled();

    await rerender(<NativeModal visible testID="sheet" />);
    await rerender(<NativeModal visible testID="sheet" />);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('is left alone on the web, where dismissing it would take the focus from the modal', async () => {
    setPlatform('web');
    await render(<NativeModal visible testID="sheet" />);
    expect(dismiss).not.toHaveBeenCalled();
  });
});
