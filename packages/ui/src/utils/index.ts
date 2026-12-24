export { type DomProps, lineClampStyle, toAriaProps, toDomProps } from './dom-props';
export { extractError, HEIGHT, IS_IOS, showError, showErrorMessage, WIDTH } from './errors';

// Press feedback, touch areas and reduced motion (docs/subsystems/design-system.md, "Touch and motion").

export { PRESSED_OPACITY, withPressedStyle } from './pressed-style';

// The system's "Reduce motion" setting.

export { isReduceMotionEnabled, useReduceMotion } from './reduce-motion';

// 44 pt touch areas for controls drawn smaller.

export { CHIP_HIT_SLOP, chipHitSlop, MIN_TOUCH_TARGET, touchHitSlop } from './touch-target';
