/**
 * Hands-free scrolling for text longer than a wall screen (the call alert overlay): hold at the top, move down slowly,
 * hold at the end, go back to the top and repeat. Pure: the view supplies the time that passed and moves the scroller.
 */

export const AUTO_SCROLL_SPEEDS = ['slow', 'normal', 'fast'] as const;

export type AutoScrollSpeed = (typeof AUTO_SCROLL_SPEEDS)[number];

const PIXELS_PER_SECOND: Record<AutoScrollSpeed, number> = { slow: 15, normal: 30, fast: 55 };

/** Text that moves faster than this cannot be read, however little time there is. */
export const MAX_PIXELS_PER_SECOND = 120;

/** Time still at the top (to start reading) and at the end (to finish). */
export const AUTO_SCROLL_HOLD_MS = 3000;

/** The most of the call's time each hold may take, so a short turn is not spent standing still. */
const MAX_HOLD_SHARE = 0.15;

/** The pass ends this share of the time early, so the last lines are up before the call goes. */
const PASS_SHARE = 0.95;

/** After someone scrolls by hand, the text stays where they put it for this long. */
export const USER_SCROLL_HOLD_MS = 10_000;

/** A timer that slept (a hidden tab) moves the text by at most this much time. */
const MAX_STEP_MS = 250;

export interface AutoScrollPace {
  pixelsPerSecond: number;
  holdMs: number;
}

/**
 * The chosen speed, raised as far as it takes to show everything once in the time the call is up (`availableMs`), but
 * never past what can be read.
 */
export const autoScrollPace = (overflow: number, speed: AutoScrollSpeed, availableMs: number): AutoScrollPace => {
  const holdMs = Math.min(AUTO_SCROLL_HOLD_MS, availableMs * MAX_HOLD_SHARE);
  const movingSeconds = (availableMs * PASS_SHARE - 2 * holdMs) / 1000;
  const needed = movingSeconds > 0 ? overflow / movingSeconds : MAX_PIXELS_PER_SECOND;

  return { pixelsPerSecond: Math.min(MAX_PIXELS_PER_SECOND, Math.max(PIXELS_PER_SECOND[speed], needed)), holdMs };
};

export interface AutoScrollMotion {
  offset: number;
  /** Time spent still at the top or the end so far. */
  heldMs: number;
  /** Time left of a pause someone caused by scrolling. */
  userHoldMs: number;
}

export const AUTO_SCROLL_START: AutoScrollMotion = { offset: 0, heldMs: 0, userHoldMs: 0 };

/** Where the text is after `elapsedMs` more; `overflow` is how far it can scroll. */
export const stepAutoScroll = (motion: AutoScrollMotion, elapsedMs: number, overflow: number, pace: AutoScrollPace): AutoScrollMotion => {
  const step = Math.min(MAX_STEP_MS, Math.max(0, elapsedMs));

  if (motion.userHoldMs > 0) return { ...motion, userHoldMs: Math.max(0, motion.userHoldMs - step) };
  const atEnd = motion.offset >= overflow;

  if (atEnd || motion.offset <= 0) {
    const heldMs = motion.heldMs + step;

    if (heldMs < pace.holdMs) return { ...motion, heldMs };

    if (atEnd) return AUTO_SCROLL_START;
  }

  const offset = Math.min(overflow, Math.max(0, motion.offset) + (pace.pixelsPerSecond * step) / 1000);

  return { offset, heldMs: offset >= overflow ? 0 : motion.heldMs, userHoldMs: 0 };
};

/** Someone scrolled to `offset`: stay there a while, then carry on from it. */
export const holdAfterUserScroll = (offset: number): AutoScrollMotion => ({ offset: Math.max(0, offset), heldMs: 0, userHoldMs: USER_SCROLL_HOLD_MS });
