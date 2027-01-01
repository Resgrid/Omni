import { render, renderHook, screen } from '@testing-library/react-native';
import React, { type ReactNode } from 'react';
import { Platform, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fab, FAB_EDGE, FAB_LIST_CLEARANCE, useFabListPadding } from '../fab';
import { NativeModal } from '../native-modal';
import { BottomInsetConsumedContext, useBottomSafeAreaInset, useTabBarSafeAreaInsets } from '../safe-area-view';

const IPHONE_INSETS = { top: 59, bottom: 34, left: 0, right: 0 };

const consumed = ({ children }: { children: ReactNode }) => <BottomInsetConsumedContext.Provider value>{children}</BottomInsetConsumedContext.Provider>;

const styleOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).props.style) ?? {};

beforeEach(() => {
  jest.mocked(useSafeAreaInsets).mockReturnValue(IPHONE_INSETS);
});

afterEach(() => {
  jest.mocked(useSafeAreaInsets).mockReturnValue({ top: 0, bottom: 0, left: 0, right: 0 });
});

describe('useBottomSafeAreaInset', () => {
  it('is the device inset where the screen reaches the bottom of the display', async () => {
    const { result } = await renderHook(() => useBottomSafeAreaInset());

    expect(result.current).toBe(34);
  });

  it('is 0 above a bottom tab bar, which pads the inset itself', async () => {
    const { result } = await renderHook(() => useBottomSafeAreaInset(), { wrapper: consumed });

    expect(result.current).toBe(0);
  });

  // A modal is its own window over the tab bar: a control at its bottom keeps clear of the home indicator again.
  it('is the device inset again inside a native modal opened from a tab screen', async () => {
    function Probe() {
      return <Text testID="probe">{String(useBottomSafeAreaInset())}</Text>;
    }

    await render(
      <BottomInsetConsumedContext.Provider value>
        <NativeModal visible transparent>
          <Probe />
        </NativeModal>
      </BottomInsetConsumedContext.Provider>
    );

    expect(screen.getByTestId('probe', { includeHiddenElements: true })).toHaveTextContent('34');
  });
});

describe('useTabBarSafeAreaInsets', () => {
  const insetsOn = async (os: typeof Platform.OS, bottom: number) => {
    const platform = jest.replaceProperty(Platform, 'OS', os);

    jest.mocked(useSafeAreaInsets).mockReturnValue({ ...IPHONE_INSETS, bottom });
    const { result } = await renderHook(() => useTabBarSafeAreaInsets());

    platform.restore();

    return result.current;
  };

  // The whole 34 pt inset left an empty strip under the labels: the bar looked far taller than on Android.
  it('only clears the home indicator on a portrait iPhone', async () => {
    expect(await insetsOn('ios', 34)).toEqual({ left: 0, right: 0, bottom: 22 });
  });

  it('keeps a smaller iOS inset (landscape, iPad, home button) as it is', async () => {
    expect(await insetsOn('ios', 21)).toEqual({ left: 0, right: 0, bottom: 21 });
    expect(await insetsOn('ios', 0)).toEqual({ left: 0, right: 0, bottom: 0 });
  });

  it('pads the whole Android navigation bar', async () => {
    expect(await insetsOn('android', 48)).toEqual({ left: 0, right: 0, bottom: 48 });
  });
});

describe('Fab', () => {
  it('sits FAB_EDGE above the home indicator at the bottom of a screen', async () => {
    await render(<Fab testID="fab" />);

    expect(styleOf('fab')).toMatchObject({ bottom: FAB_EDGE + 34 });
  });

  it('sits FAB_EDGE above a bottom tab bar, which already clears the home indicator', async () => {
    await render(<Fab testID="fab" placement="bottom left" />, { wrapper: consumed });

    expect(styleOf('fab')).toMatchObject({ bottom: FAB_EDGE });
  });

  it('leaves a top placement alone', async () => {
    await render(<Fab testID="fab" placement="top right" />);

    expect(styleOf('fab').bottom).toBeUndefined();
  });

  it('lets a caller style move it', async () => {
    await render(<Fab testID="fab" style={{ bottom: 80 }} />);

    expect(styleOf('fab')).toMatchObject({ bottom: 80 });
  });
});

// The Fab is lifted by the inset, so the list under it needs the same extra room for its last row to scroll clear.
describe('useFabListPadding', () => {
  it('adds the bottom inset the Fab is lifted by', async () => {
    const { result } = await renderHook(() => useFabListPadding());

    expect(result.current).toBe(FAB_LIST_CLEARANCE + 34);
  });

  it('is the bare clearance above a bottom tab bar', async () => {
    const { result } = await renderHook(() => useFabListPadding(), { wrapper: consumed });

    expect(result.current).toBe(FAB_LIST_CLEARANCE);
  });
});
