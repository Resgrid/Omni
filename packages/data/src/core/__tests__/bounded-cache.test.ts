import { type BoundedCache, IMAGE_CACHE_BUDGET_CHARS, retainNewest, retainWithinBudget, withCachedImage, withNewest } from '../bounded-cache';

const cache = <T>(...entries: [string, T][]): BoundedCache<T> => ({ entries: Object.fromEntries(entries), order: entries.map(([key]) => key) });

describe('bounded caches', () => {
  it('moves a re-read entry to the newest place', () => {
    expect(withNewest(cache(['a', 1], ['b', 2], ['c', 3]), 'a', 9)).toEqual({ entries: { a: 9, b: 2, c: 3 }, order: ['b', 'c', 'a'] });
    expect(withNewest(cache(['a', 1]), 'b', 2).order).toEqual(['a', 'b']);
  });

  it('keeps every listed entry and the newest others up to the cap, however many listed ones there are', () => {
    const kept = retainNewest(cache(['l1', 1], ['l2', 2], ['o1', 3], ['l3', 4], ['o2', 5], ['o3', 6]), new Set(['l1', 'l2', 'l3']), 2);

    expect(kept.order).toEqual(['l1', 'l2', 'l3', 'o2', 'o3']);
    expect(Object.keys(kept.entries).sort()).toEqual(['l1', 'l2', 'l3', 'o2', 'o3']);
    expect(retainNewest(cache(['l1', 1], ['o1', 2]), new Set(['l1']), 2).order).toEqual(['l1', 'o1']);
  });

  it('keeps the newest entries within a size budget, and always the newest one', () => {
    const size = (value: string) => value.length;

    expect(retainWithinBudget(cache(['a', 'xxxx'], ['b', 'xxxx'], ['c', 'xxxx']), 9, size).order).toEqual(['b', 'c']);
    expect(retainWithinBudget(cache(['a', 'xx'], ['b', 'xxxxxxxxxxxx']), 4, size).order).toEqual(['b']);
    expect(retainWithinBudget(cache(['a', 'x']), 10, size).entries).toEqual({ a: 'x' });
  });

  it('keeps recency for integer-like ids, which an object lists first in numeric order', () => {
    // An object lists "2" before "10" whatever order they were added in: recency comes from the order, not the keys.
    const read = withNewest(cache(['10', 'ten']), '2', 'two');

    expect(Object.keys(read.entries)).toEqual(['2', '10']);
    expect(retainNewest(read, new Set(), 1)).toEqual({ entries: { 2: 'two' }, order: ['2'] });
    expect(retainWithinBudget(read, 3, (value) => value.length).order).toEqual(['2']);
  });

  it('treats entries held from before the order was kept as the oldest', () => {
    const held: BoundedCache<number> = { entries: { a: 1, b: 2 }, order: ['b'] };

    expect(retainNewest(withNewest(held, 'c', 3), new Set(), 2).order).toEqual(['b', 'c']);
  });

  it('holds task and work order photos within the image budget', () => {
    const half = 'x'.repeat(Math.floor(IMAGE_CACHE_BUDGET_CHARS / 2) + 1);
    const images = withCachedImage(withCachedImage(withCachedImage(cache<string>(), 'f1', half), 'f2', half), 'f3', 'data:small');

    expect(images.order).toEqual(['f2', 'f3']);
    expect(Object.keys(images.entries).sort()).toEqual(['f2', 'f3']);
  });
});
