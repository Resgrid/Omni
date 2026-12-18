const preset = require('../../tooling/jest-preset/node');

module.exports = {
  ...preset,
  displayName: 'omni-app-config',
  rootDir: __dirname,
  // No <rootDir> in testMatch: it matches nothing in a Windows checkout under .claude/worktrees
  // (scripts/ci/__tests__/jest-config-paths.test.mjs). `roots` limits the run to __tests__ instead.
  roots: ['<rootDir>/__tests__'],
  testMatch: ['**/*.test.[jt]s'],
  transform: { ...preset.transform, '\\.(wav|mp3)$': '<rootDir>/__tests__/helpers/asset-path-transform.js' },
};
