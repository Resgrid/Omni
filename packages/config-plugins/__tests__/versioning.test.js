const { calendarVersion, computeVariantVersion, runNumberFromEnv, loadAllVariants } = require('..');
const ts = require('../../config/src/versioning');

describe('versioning', () => {
  it('matches the TypeScript implementation for every variant', () => {
    for (const m of loadAllVariants()) {
      for (const run of [0, 1, 57, 9999]) {
        expect(computeVariantVersion(m, run)).toEqual(ts.computeVariantVersion(m, run));
      }
    }
  });

  it('uses independent variant tags for identical calendar numbers', () => {
    const variants = loadAllVariants();
    const results = variants.map((manifest) => calendarVersion(manifest, '2026.12.3', 4));
    expect(new Set(results.map((x) => x.tag)).size).toBe(variants.length);

    for (const [index, manifest] of variants.entries()) {
      expect(results[index]).toEqual(ts.calendarVersion(manifest, '2026.12.3', 4));
      expect(results[index].buildNumber).toBe(2026120304);
    }
  });

  it('rejects invalid releases and refuses an exhausted upload counter', () => {
    const [manifest] = loadAllVariants();
    expect(calendarVersion(manifest, '2099.12.99', 99).buildNumber).toBeLessThan(2100000000);

    for (const value of ['2026.13.1', '2026.12.0', '2026.12.01', '2100.1.1']) {
      expect(() => calendarVersion(manifest, value, 1)).toThrow();
    }

    expect(() => calendarVersion(manifest, '2026.12.2', 100)).toThrow();
  });

  it('reads RELEASE_RUN_NUMBER and defaults to 0', () => {
    expect(runNumberFromEnv({})).toBe(0);
    expect(runNumberFromEnv({ RELEASE_RUN_NUMBER: '42' })).toBe(42);
    expect(() => runNumberFromEnv({ RELEASE_RUN_NUMBER: '-1' })).toThrow();
    expect(() => runNumberFromEnv({ RELEASE_RUN_NUMBER: 'abc' })).toThrow();
  });
});
