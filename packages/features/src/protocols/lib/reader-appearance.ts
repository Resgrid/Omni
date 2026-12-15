import type { TextStyle } from 'react-native';

/**
 * How the protocol reader shows a protocol on this device: the text size and the theme. "Follow app" keeps the app's own colours;
 * "night" is a dim, low-glare palette for reading in a dark cab or at night: a near-black warm background, warm muted text and no
 * pure white anywhere. Sizes scale the reader's own text on top of the system font size (both apply).
 */
export const READER_TEXT_SIZES = ['normal', 'large', 'xlarge'] as const;

export type ReaderTextSize = (typeof READER_TEXT_SIZES)[number];

export const READER_THEMES = ['app', 'night'] as const;

export type ReaderTheme = (typeof READER_THEMES)[number];

export interface ReaderAppearance {
  textSize: ReaderTextSize;
  theme: ReaderTheme;
}

export const DEFAULT_READER_APPEARANCE: ReaderAppearance = { textSize: 'normal', theme: 'app' };

/** How much bigger than normal each size is. */
export const READER_TEXT_SCALE = { normal: 1, large: 1.25, xlarge: 1.5 } satisfies Record<ReaderTextSize, number>;

/** The night palette: low luminance, warm, no pure white (the brightest colour is the heading's warm off-white). */
export const READER_NIGHT_PALETTE = {
  background: '#14110F',
  surface: '#1C1814',
  border: '#2E2721',
  text: '#D9C9B0',
  muted: '#A8987F',
  heading: '#E3D3B8',
  link: '#C9A36A',
} as const;

export type ReaderNightPalette = typeof READER_NIGHT_PALETTE;

/** Body text size in the HTML before the reader's size (the renderer's own default). */
const HTML_BASE_PX = 16;

/** The system font scale the reader honours (a very large accessibility size still fits a line). */
const clampFontScale = (fontScale: number): number => (Number.isFinite(fontScale) && fontScale > 0 ? Math.min(Math.max(fontScale, 0.8), 3) : 1);

/**
 * A React Native text style at the reader's size: `base` (the size the screen uses at normal) times the size's scale. RN text already
 * follows the system font size on its own (`allowFontScaling`), so the system scale is not applied again here.
 */
export function readerTextStyle(base: number, size: ReaderTextSize, color?: string | null): TextStyle {
  const fontSize = Math.round(base * READER_TEXT_SCALE[size]);
  const lineHeight = Math.round(fontSize * 1.45);

  return color ? { fontSize, lineHeight, color } : { fontSize, lineHeight };
}

export interface ReaderHtmlOptions {
  /** `PixelRatio.getFontScale()` / `useWindowDimensions().fontScale`. */
  fontScale: number;
  /**
   * Whether the web view ignores the system font size on its own. iOS (WKWebView) does, so the reader multiplies the system scale in;
   * Android's WebView already follows it (the renderer sets no `textZoom`) and the web follows the browser's own zoom.
   */
  applySystemScale: boolean;
}

/** Trusted CSS for the protocol text at the reader's size and, at night, in the night palette (appended after the renderer's defaults). */
export function readerHtmlCss(appearance: ReaderAppearance, options: ReaderHtmlOptions): string {
  const systemScale = options.applySystemScale ? clampFontScale(options.fontScale) : 1;
  const px = Math.round(HTML_BASE_PX * READER_TEXT_SCALE[appearance.textSize] * systemScale * 10) / 10;
  const lineHeight = appearance.textSize === 'normal' ? 1.5 : 1.6;
  const rules = [`body { font-size: ${px}px; line-height: ${lineHeight}; }`, 'h1 { font-size: 1.5em; } h2 { font-size: 1.3em; } h3 { font-size: 1.15em; } li { margin-bottom: 0.3em; }'];

  if (appearance.theme === 'night') {
    const night = READER_NIGHT_PALETTE;

    rules.push(
      `h1, h2, h3, h4, h5, h6, strong, b { color: ${night.heading}; }`,
      `table, th, td, hr { border-color: ${night.border}; }`,
      `img { opacity: 0.85; }`,
      `mark { background-color: ${night.border}; color: ${night.heading}; }`
    );
  }

  return rules.join('\n');
}
