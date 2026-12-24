import { type ExternalFlag, hasExternal, isExternal, ownUnlessShown } from '../external-resources';

interface Row extends ExternalFlag {
  id: string;
}

const own: Row = { id: 'own', IsExternal: false };
const unknown: Row = { id: 'older server' };
const external: Row = { id: 'external', IsExternal: true };

describe('external resources', () => {
  it('counts only a stamped row as external', () => {
    expect([own, unknown, { IsExternal: null }, external].map(isExternal)).toEqual([false, false, false, true]);
    expect(hasExternal([own, unknown])).toBe(false);
    expect(hasExternal([own, external])).toBe(true);
  });

  it('leaves external rows out unless they are shown', () => {
    expect(ownUnlessShown([own, external, unknown], false)).toEqual([own, unknown]);
    expect(ownUnlessShown([own, external, unknown], true)).toHaveLength(3);
  });

  it('hands back the same array when there is nothing to hide', () => {
    const rows = [own, unknown];

    expect(ownUnlessShown(rows, false)).toBe(rows);
  });
});
