/** The record with `key` set to `value` and moved last (insertion order is the read order: newest last). */
export const withNewest = <T>(record: Record<string, T>, key: string, value: T): Record<string, T> => Object.fromEntries([...Object.entries(record).filter(([existing]) => existing !== key), [key, value]]);

/**
 * Every entry in `keep` (the listed rows, which the lists read offline) plus the `max` newest others: a detail read outside the
 * lists always has room, however many listed details are held.
 */
export const retainNewest = <T>(record: Record<string, T>, keep: ReadonlySet<string>, max: number): Record<string, T> => {
  const others = Object.keys(record).filter((key) => !keep.has(key));

  if (others.length <= max) return record;
  const dropped = new Set(others.slice(0, others.length - max));

  return Object.fromEntries(Object.entries(record).filter(([key]) => !dropped.has(key)));
};

/** The newest entries whose sizes fit within `budget`; the newest entry always stays, whatever its size. */
export const retainWithinBudget = <T>(record: Record<string, T>, budget: number, sizeOf: (value: T) => number): Record<string, T> => {
  const keys = Object.keys(record);
  const kept = new Set<string>();
  let used = 0;

  for (let index = keys.length - 1; index >= 0; index--) {
    const key = keys[index];
    const size = sizeOf(record[key]);

    if (kept.size > 0 && used + size > budget) break;
    kept.add(key);
    used += size;
  }

  return kept.size === keys.length ? record : Object.fromEntries(keys.filter((key) => kept.has(key)).map((key) => [key, record[key]]));
};

/** Images shown from memory (`data:` URIs) per store: a few photos near the 10 MB limit, never the whole session's. */
export const IMAGE_CACHE_BUDGET_CHARS = 24 * 1024 * 1024;

/** An image cache with `uri` added as the newest, cut to the budget. */
export const withCachedImage = (images: Record<string, string>, id: string, uri: string): Record<string, string> => retainWithinBudget(withNewest(images, id, uri), IMAGE_CACHE_BUDGET_CHARS, (value) => value.length);
