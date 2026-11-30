/**
 * A bounded cache: the entries and the order their keys were last written in (oldest first). The order is kept apart from the
 * record, because an object lists integer-like keys ("2", "10") first and in numeric order, whatever order they were added in.
 */
export interface BoundedCache<T> {
  entries: Record<string, T>;
  order: string[];
}

/** The keys held, oldest first: any the order does not know (held from before it was kept) come before those it does. */
const oldestFirst = <T>(cache: BoundedCache<T>): string[] => {
  const known = new Set(cache.order);

  return [...Object.keys(cache.entries).filter((key) => !known.has(key)), ...cache.order.filter((key) => key in cache.entries)];
};

/** The cache without these keys. */
const without = <T>(cache: BoundedCache<T>, ordered: readonly string[], dropped: ReadonlySet<string>): BoundedCache<T> => ({
  entries: dropped.size === 0 ? cache.entries : Object.fromEntries(Object.entries(cache.entries).filter(([key]) => !dropped.has(key))),
  order: ordered.filter((key) => !dropped.has(key)),
});

/** The cache with `key` set to `value` as its newest entry. */
export const withNewest = <T>(cache: BoundedCache<T>, key: string, value: T): BoundedCache<T> => ({ entries: { ...cache.entries, [key]: value }, order: [...cache.order.filter((known) => known !== key), key] });

/**
 * Every entry in `keep` (the listed rows, which the lists read offline) plus the `max` newest others: a detail read outside the
 * lists always has room, however many listed details are held.
 */
export const retainNewest = <T>(cache: BoundedCache<T>, keep: ReadonlySet<string>, max: number): BoundedCache<T> => {
  const ordered = oldestFirst(cache);
  const others = ordered.filter((key) => !keep.has(key));

  return without(cache, ordered, new Set(others.slice(0, Math.max(0, others.length - max))));
};

/** The newest entries whose sizes fit within `budget`; the newest entry always stays, whatever its size. */
export const retainWithinBudget = <T>(cache: BoundedCache<T>, budget: number, sizeOf: (value: T) => number): BoundedCache<T> => {
  const ordered = oldestFirst(cache);
  const dropped = new Set<string>();
  let used = 0;

  for (let index = ordered.length - 1; index >= 0; index--) {
    const key = ordered[index];
    const size = sizeOf(cache.entries[key]);

    if (index < ordered.length - 1 && (dropped.size > 0 || used + size > budget)) {
      dropped.add(key);

      continue;
    }

    used += size;
  }

  return without(cache, ordered, dropped);
};

/** Images shown from memory (`data:` URIs) per store: a few photos near the 10 MB limit, never the whole session's. */
export const IMAGE_CACHE_BUDGET_CHARS = 24 * 1024 * 1024;

/** An image cache with `uri` added as the newest, cut to the budget. */
export const withCachedImage = (images: BoundedCache<string>, id: string, uri: string): BoundedCache<string> => retainWithinBudget(withNewest(images, id, uri), IMAGE_CACHE_BUDGET_CHARS, (value) => value.length);
