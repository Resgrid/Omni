/** Space between the end of a marquee's content and its repeat. */
export const MARQUEE_GAP = 28;

const MIN_DURATION_MS = 4000;
const MS_PER_PIXEL = 25;

/** One full pass of a marquee: the same speed however long the content is. */
export const marqueeDurationMs = (contentWidth: number): number => Math.max(MIN_DURATION_MS, (contentWidth + MARQUEE_GAP) * MS_PER_PIXEL);
