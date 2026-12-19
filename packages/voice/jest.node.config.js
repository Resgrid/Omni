// Services, stores and pure logic: Node preset plus fakes for every native module (react-native included).
const path = require('path');

const preset = require('../../tooling/jest-preset/node');
const fakes = require('./jest.fakes');

module.exports = {
  ...preset,
  displayName: 'voice',
  rootDir: __dirname,
  moduleNameMapper: {
    '^react-native$': path.join(__dirname, 'src', '__tests__', 'fakes', 'react-native.ts'),
    ...fakes,
    ...preset.moduleNameMapper,
  },
  // The hook tests run in jest.hooks.config.js. A regex, so no <rootDir> (scripts/ci/__tests__/jest-config-paths.test.mjs); the
  // package path keeps a checkout under some other `src/hooks/` folder from ignoring every voice test.
  testPathIgnorePatterns: ['/node_modules/', '/packages/voice/src/hooks/'],
};
