// An iOS build scans the Swift sources of every Expo package for @ExpoModule classes ("[Expo] Configure project").
// expo-modules-autolinking gives that scan 5 seconds and fails the build when it takes longer, which a busy hosted macOS
// runner does now and then: patches/expo-modules-autolinking@58.0.17.patch gives it longer. pnpm drops a patch only with
// its version, so an Expo upgrade that leaves the patch behind fails here instead of now and then in CI.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const MIN_SCAN_TIMEOUT_MS = 60_000;

const appRequire = createRequire(path.join(__dirname, '..', 'package.json'));
const packageRoot = path.dirname(createRequire(appRequire.resolve('expo/package.json')).resolve('expo-modules-autolinking/package.json'));

describe('expo-modules-autolinking', () => {
  it('gives the @ExpoModule scan enough time on a busy build machine', () => {
    const source = fs.readFileSync(path.join(packageRoot, 'build', 'platforms', 'apple', 'moduleScanner.js'), 'utf8');
    const timeouts = [...source.matchAll(/timeout:\s*([\d_]+)/g)].map(([, value]) => Number(value?.replaceAll('_', '')));

    expect(timeouts).toHaveLength(1);
    expect(timeouts[0]).toBeGreaterThanOrEqual(MIN_SCAN_TIMEOUT_MS);
  });
});
