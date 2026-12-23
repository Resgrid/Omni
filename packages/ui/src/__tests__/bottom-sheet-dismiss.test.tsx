import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet, Text } from 'react-native';

import { BOTTOM_SHEET_BACKDROP_ARM_DELAY_MS, BOTTOM_SHEET_MAX_WIDTH, CustomBottomSheet, getBottomSheetSidePadding } from '../bottom-sheet';
import { SHEET_DISMISS_DISTANCE, SHEET_DISMISS_VELOCITY, SHEET_SNAP_BACK_DELAY_MS, shouldDismissSheet, useSheetDrag } from '../sheet-drag';

const query = { includeHiddenElements: true } as const;

const Sheet = ({ isOpen = true, onClose }: { isOpen?: boolean; onClose: () => void }) => (
  <CustomBottomSheet isOpen={isOpen} onClose={onClose} testID="sheet">
    <Text>Sheet body</Text>
  </CustomBottomSheet>
);

beforeEach(() => jest.useFakeTimers());

afterEach(() => jest.useRealTimers());

describe('dismissing a bottom sheet', () => {
  it('has a handle a screen reader reads as Close, which ignores the tap that opened the sheet', async () => {
    const onClose = jest.fn();
    await render(<Sheet onClose={onClose} />);
    const handle = () => screen.getByTestId('sheet-handle', query);

    expect(handle()).toHaveProp('accessibilityRole', 'button');
    expect(handle()).toHaveProp('accessibilityLabel', 'Close');

    await fireEvent.press(handle());
    expect(onClose).not.toHaveBeenCalled();

    await act(() => {
      jest.advanceTimersByTime(BOTTOM_SHEET_BACKDROP_ARM_DELAY_MS);
    });
    await fireEvent.press(handle());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes from VoiceOver’s escape gesture', async () => {
    const onClose = jest.fn();
    await render(<Sheet onClose={onClose} />);

    await fireEvent(screen.getByTestId('sheet-content', query), 'accessibilityEscape');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open when the caller refuses to close', async () => {
    await render(<Sheet onClose={() => undefined} />);

    await fireEvent(screen.getByTestId('sheet-content', query), 'accessibilityEscape');
    await act(() => {
      jest.advanceTimersByTime(1000);
    });

    expect(screen.getByText('Sheet body', query)).toBeTruthy();
  });

  it('closes on a long drag or a downward flick, never on an upward one', () => {
    expect(shouldDismissSheet(SHEET_DISMISS_DISTANCE, 0, 800)).toBe(true);
    expect(shouldDismissSheet(SHEET_DISMISS_DISTANCE - 1, 0, 800)).toBe(false);
    // A short sheet asks for a quarter of itself.
    expect(shouldDismissSheet(75, 0, 300)).toBe(true);
    expect(shouldDismissSheet(20, SHEET_DISMISS_VELOCITY, 800)).toBe(true);
    expect(shouldDismissSheet(300, -10, 800)).toBe(false);
    expect(shouldDismissSheet(0, SHEET_DISMISS_VELOCITY, 800)).toBe(false);
  });

  it('asks the latest onClose once after a drag, goes back up if the sheet stays, and ignores the click that ends the drag', async () => {
    const first = jest.fn();
    const latest = jest.fn();
    const { result, rerender } = await renderHook(({ onClose }: { onClose: () => void }) => useSheetDrag({ isOpen: true, onClose, sheetHeight: 600 }), { initialProps: { onClose: first } });
    await rerender({ onClose: latest });
    const { handlers } = result.current.gesture;
    // SAFETY: the handlers read these two fields of the pan event and nothing else.
    const drag = { translationY: 200, velocityY: 0 } as Parameters<NonNullable<typeof handlers.onEnd>>[0];

    await act(() => handlers.onUpdate?.(drag));
    expect(result.current.offset.value).toBe(200);

    await act(() => handlers.onEnd?.(drag, true));
    result.current.onHandlePress();
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);

    await act(() => {
      jest.advanceTimersByTime(SHEET_SNAP_BACK_DELAY_MS);
    });
    expect(result.current.offset.value).toBe(0);
  });
});

describe('bottom sheet width', () => {
  it('spans a phone and stops at a readable width on a wide window, centred', async () => {
    await render(<Sheet onClose={jest.fn()} />);

    const parents = screen.getByTestId('sheet-keyboard-frame', query).queryAll((node) => StyleSheet.flatten(node.props.style)?.maxWidth === BOTTOM_SHEET_MAX_WIDTH);
    expect(parents.length).toBeGreaterThan(0);
  });

  it('keeps content clear of a landscape cutout only where the sheet reaches it', () => {
    const portrait = getBottomSheetSidePadding(390, 0, 0);
    const landscape = getBottomSheetSidePadding(600, 59, 0);
    const wide = getBottomSheetSidePadding(2000, 59, 59);

    expect(landscape.paddingLeft).toBeGreaterThan(portrait.paddingLeft);
    expect(landscape.paddingRight).toBe(portrait.paddingRight);
    expect(wide).toEqual(portrait);
  });
});
