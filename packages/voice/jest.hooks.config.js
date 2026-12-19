// React hooks: the shared React Native preset (jest-expo) with the same native-module fakes.
const preset = require('../../tooling/jest-preset/react-native');
const fakes = require('./jest.fakes');

module.exports = {
  ...preset,
  displayName: 'voice-hooks',
  rootDir: __dirname,
  moduleNameMapper: { ...fakes, ...preset.moduleNameMapper },
  // No <rootDir> in testMatch (scripts/ci/__tests__/jest-config-paths.test.mjs): `roots` limits the run to the hook tests instead.
  roots: ['<rootDir>/src/hooks/__tests__'],
  testMatch: ['**/*.test.[jt]s?(x)'],
};
