import { type Insets, Platform } from 'react-native';

/** The smallest touch target on a touch screen (Apple HIG and Material both ask for 44 pt / 48 dp). */
export const MIN_TOUCH_TARGET = 44;

const reach = (drawn: number): number => Math.max(0, (MIN_TOUCH_TARGET - drawn) / 2);

/**
 * The touch area a control drawn smaller than MIN_TOUCH_TARGET gets beyond what it draws: `height` alone for a control
 * that is already wide enough (a button, a tab), `width` too for a square icon button. Web and Electron have a precise
 * pointer and get none, and neither does a control already large enough.
 */
export const touchHitSlop = (height: number, width: number = MIN_TOUCH_TARGET, platform: typeof Platform.OS = Platform.OS): Insets | undefined => {
  const vertical = reach(height);
  const horizontal = reach(width);

  if (platform === 'web' || (vertical === 0 && horizontal === 0)) return undefined;

  return horizontal === 0 ? { top: vertical, bottom: vertical } : { top: vertical, bottom: vertical, left: horizontal, right: horizontal };
};

/**
 * The touch area of a small chip (a filter, an option, a toggle, drawn about 26 to 34 tall): as far as the gap between
 * its wrapped rows (`gap-2` or `mb-2` unless given), so a finger on one row never presses the chip above or below. With
 * the usual gap that makes it 44 or close to it without the chip growing.
 */
export const chipHitSlop = (rowGap = 8): Insets | undefined => (Platform.OS === 'web' ? undefined : { top: rowGap, bottom: rowGap });

/** `chipHitSlop` for the usual 8 between rows, and for a single row of chips. */
export const CHIP_HIT_SLOP = chipHitSlop();
