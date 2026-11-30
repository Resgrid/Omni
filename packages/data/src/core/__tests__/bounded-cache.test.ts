import { IMAGE_CACHE_BUDGET_CHARS, retainNewest, retainWithinBudget, withCachedImage, withNewest } from '../bounded-cache';

describe('bounded caches', () => {
  it('moves a re-read entry to the newest place', () => {
    expect(Object.keys(withNewest({ a: 1, b: 2, c: 3 }, 'a', 9))).toEqual(['b', 'c', 'a']);
    expect(withNewest({ a: 1 }, 'b', 2)).toEqual({ a: 1, b: 2 });
  });

  it('keeps every listed entry and the newest others up to the cap, however many listed ones there are', () => {
    const record = { l1: 1, l2: 2, o1: 3, l3: 4, o2: 5, o3: 6 };
    const kept = retainNewest(record, new Set(['l1', 'l2', 'l3']), 2);

    expect(Object.keys(kept)).toEqual(['l1', 'l2', 'l3', 'o2', 'o3']);
    expect(retainNewest({ l1: 1, o1: 2 }, new Set(['l1']), 2)).toEqual({ l1: 1, o1: 2 });
  });

  it('keeps the newest entries within a size budget, and always the newest one', () => {
    const size = (value: string) => value.length;

    expect(Object.keys(retainWithinBudget({ a: 'xxxx', b: 'xxxx', c: 'xxxx' }, 9, size))).toEqual(['b', 'c']);
    expect(Object.keys(retainWithinBudget({ a: 'xx', b: 'xxxxxxxxxxxx' }, 4, size))).toEqual(['b']);
    expect(retainWithinBudget({ a: 'x' }, 10, size)).toEqual({ a: 'x' });
  });

  it('holds task and work order photos within the image budget', () => {
    const half = 'x'.repeat(Math.floor(IMAGE_CACHE_BUDGET_CHARS / 2) + 1);
    const images = withCachedImage(withCachedImage(withCachedImage({}, 'f1', half), 'f2', half), 'f3', 'data:small');

    expect(Object.keys(images)).toEqual(['f2', 'f3']);
  });
});
