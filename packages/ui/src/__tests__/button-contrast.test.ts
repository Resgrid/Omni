import { buttonContentColor } from '../button';
import { contrastRatio } from '../theme/readable-color';
import { darkTokens, lightTokens } from '../theme/tokens';
import { getThemeColors } from '../theme/use-theme-colors';

const TEXT_CONTRAST = 4.5;

describe('solid button text', () => {
  // The secondary button was dark grey on mid grey (3.0:1), and light grey on mid grey in dark mode (2.3:1).
  it.each(['light', 'dark'] as const)('reads on the secondary fill at rest, hovered and pressed (%s)', (scheme) => {
    const tokens = scheme === 'light' ? lightTokens : darkTokens;
    const text = buttonContentColor(getThemeColors(scheme), 'solid', 'secondary');

    for (const fill of [tokens['secondary-500'], tokens['secondary-600'], tokens['secondary-700']]) expect(contrastRatio(text, fill)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });
});
