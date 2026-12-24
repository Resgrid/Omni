import { render, screen } from '@testing-library/react-native';
import React from 'react';
import { Platform, Text } from 'react-native';

import { Badge, BadgeText } from '../badge';
import { Button, buttonContentColor, ButtonSpinner, ButtonText } from '../button';
import { HeaderBackButton } from '../common/header-back-button';
import { ZeroState } from '../common/zero-state';
import { Pressable } from '../pressable';
import { ColorSchemeProvider, contrastRatio, getThemeColors, TEXT_CONTRAST } from '../theme';
import { TOKEN_NAMES } from '../theme/tokens';
import { CHIP_HIT_SLOP, chipHitSlop, MIN_TOUCH_TARGET, PRESSED_OPACITY, touchHitSlop, withPressedStyle } from '../utils';

const SCHEMES = ['light', 'dark'] as const;
const PRESSED = 'data-[active=true]:opacity-70';

describe('pressed state', () => {
  it('fades a Pressable that does something, and nothing else', async () => {
    await render(
      <>
        <Pressable testID="press" onPress={jest.fn()} />
        <Pressable testID="long-press" onLongPress={jest.fn()} />
        <Pressable testID="disabled" onPress={jest.fn()} disabled />
        <Pressable testID="still" />
        <Pressable testID="own" onPress={jest.fn()} className="data-[active=true]:opacity-100" />
      </>
    );

    expect(screen.getByTestId('press').props.className).toContain(PRESSED);
    expect(screen.getByTestId('long-press').props.className).toContain(PRESSED);
    expect(screen.getByTestId('disabled').props.className ?? '').not.toContain(PRESSED);
    expect(screen.getByTestId('still').props.className ?? '').not.toContain(PRESSED);
    expect(screen.getByTestId('own').props.className).toContain('data-[active=true]:opacity-100');
  });

  it('gives a plainly styled React Native Pressable the same fade and keeps its style', () => {
    const style = withPressedStyle([{ width: 40 }, { opacity: 0.9 }]);

    expect(style({ pressed: false, hovered: false })).toEqual({ width: 40, opacity: 0.9 });
    expect(style({ pressed: true, hovered: false })).toEqual({ width: 40, opacity: PRESSED_OPACITY });
    expect(withPressedStyle()({ pressed: false, hovered: false })).toEqual({});
  });
});

describe('touch targets', () => {
  it('grows a small control to 44 and leaves a large one and the web alone', () => {
    expect(touchHitSlop(24)).toEqual({ top: 10, bottom: 10 });
    expect(touchHitSlop(40, 40)).toEqual({ top: 2, bottom: 2, left: 2, right: 2 });
    expect(touchHitSlop(MIN_TOUCH_TARGET)).toBeUndefined();
    expect(touchHitSlop(24, 24, 'web')).toBeUndefined();
  });

  it('grows a chip no further than the gap to the row above and below', () => {
    expect(CHIP_HIT_SLOP).toEqual({ top: 8, bottom: 8 });
    expect(chipHitSlop(4)).toEqual({ top: 4, bottom: 4 });

    const os = Platform.OS;
    Platform.OS = 'web';

    try {
      expect(chipHitSlop()).toBeUndefined();
    } finally {
      Platform.OS = os;
    }
  });

  it('makes the 40 point back button 44 to a finger', async () => {
    await render(<HeaderBackButton onPress={jest.fn()} testID="back" />);

    expect(screen.getByTestId('back').props.hitSlop).toEqual({ top: 2, bottom: 2, left: 2, right: 2 });
  });
});

describe('content on fills', () => {
  it.each(SCHEMES)('draws the spinner in the colour of the button’s text in %s mode', async (scheme) => {
    const colors = getThemeColors(scheme);
    await render(
      <ColorSchemeProvider mode={scheme}>
        <Button>
          <ButtonSpinner testID="solid" />
          <ButtonText>Save</ButtonText>
        </Button>
        <Button variant="outline" action="negative">
          <ButtonSpinner testID="outline" />
        </Button>
        <Button>
          <ButtonSpinner testID="own" color="#123456" />
        </Button>
      </ColorSchemeProvider>
    );
    const colorOf = (testID: string) => screen.getByTestId(testID).props.color;

    expect([colorOf('solid'), colorOf('outline'), colorOf('own')]).toEqual([colors.textInverse, colors.token('error-600'), '#123456']);
  });

  it.each(SCHEMES)('keeps button content readable in %s mode', (scheme) => {
    const colors = getThemeColors(scheme);

    for (const action of ['primary', 'positive', 'negative'] as const) {
      expect(contrastRatio(buttonContentColor(colors, 'outline', action), colors.background)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    }
  });

  it.each(SCHEMES)('keeps badge text readable on its badge in %s mode', async (scheme) => {
    const colors = getThemeColors(scheme);
    const ramp = TOKEN_NAMES.filter((name) => /^(?:error|warning|success|info)-/.test(name));

    for (const action of ['error', 'warning', 'success', 'info'] as const) {
      const { unmount } = await render(
        <Badge action={action}>
          <BadgeText testID="text">Label</BadgeText>
        </Badge>
      );

      const classNames = String(screen.getByTestId('text').props.className).split(' ');
      const tone = ramp.find((name) => classNames.includes(`text-${name}`));

      expect(tone).toBeDefined();

      expect(contrastRatio(tone ? colors.token(tone) : '', colors.token(`background-${action}`))).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      await unmount();
    }
  });

  it('writes an empty or failed state in theme tokens', async () => {
    await render(
      <>
        <ZeroState heading="Nothing here" description="Try later" />
        <ZeroState heading="Failed" isError />
        <Text>end</Text>
      </>
    );

    expect(screen.getByText('Nothing here').props.className).toContain('text-typography-800');
    expect(screen.getByText('Try later').props.className).toContain('text-typography-500');
    expect(screen.getByText('Failed').props.className).toContain('text-error-600');
  });
});
