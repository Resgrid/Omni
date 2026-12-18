// node --test scripts/ci/__tests__ — every Jest project in jest.config.js keeps <rootDir> out of its glob and regex options.
// Jest turns `\` into `/` in those patterns except before `.` and other special characters, so in a Windows checkout with a
// path segment that starts with a dot (G:\Resgrid\Omni\.claude\worktrees\<name>) `<rootDir>/__tests__/**` loses the
// separator before `.claude`, matches nothing, and the project's tests are skipped without an error. Limit a project with
// `roots: ['<rootDir>/...']` (a path, resolved safely) and write testMatch as `**/...`; ignore patterns as `/src/x/`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';

import { z } from 'zod';

import { repoRoot } from '../lib.mjs';

const require = createRequire(import.meta.url);

const PATTERN_OPTIONS = ['testMatch', 'testRegex', 'testPathIgnorePatterns', 'transformIgnorePatterns', 'modulePathIgnorePatterns', 'coveragePathIgnorePatterns', 'watchPathIgnorePatterns', 'unmockedModulePathPatterns'];

const patternsSchema = z.union([z.string(), z.array(z.string())]).optional();

// The options this test reads; projects are paths (the root config lists each project's file or folder).
const configSchema = z.object({
  displayName: z.string().optional(),
  rootDir: z.string().optional(),
  roots: z.array(z.string()).optional(),
  projects: z.array(z.string()).optional(),
  ...Object.fromEntries(PATTERN_OPTIONS.map((option) => [option, patternsSchema])),
});

const loadConfig = (file) => configSchema.parse(require(file));

const configFile = (entry) => {
  const target = path.resolve(repoRoot, entry.replace('<rootDir>', '.'));

  if (!fs.statSync(target).isDirectory()) return target;

  const file = ['jest.config.js', 'jest.config.cjs'].map((name) => path.join(target, name)).find((candidate) => fs.existsSync(candidate));

  assert.ok(file, `${entry} has no jest.config.js`);

  return file;
};

// Project configs as Jest sees them: the file and the rootDir its patterns resolve against.
const projectsOf = (config, file) => {
  if (!config.projects) return [{ config, file, rootDir: config.rootDir ?? path.dirname(file) }];

  return config.projects.flatMap((entry) => {
    const projectFile = configFile(entry);

    return projectsOf(loadConfig(projectFile), projectFile);
  });
};

const rootConfig = path.join(repoRoot, 'jest.config.js');
const projects = projectsOf(loadConfig(rootConfig), rootConfig);
const label = ({ config, file }) => `${config.displayName ?? 'project'} (${path.relative(repoRoot, file)})`;

describe('Jest project patterns', () => {
  it('finds every project the root config lists', () => {
    assert.ok(projects.length >= 20, `only ${projects.length} projects`);
  });

  it('keeps <rootDir> out of testMatch and the regex options', () => {
    const offenders = projects.flatMap((project) =>
      PATTERN_OPTIONS.flatMap((option) =>
        [project.config[option] ?? []]
          .flat()
          .filter((pattern) => pattern.includes('<rootDir>'))
          .map((pattern) => `${label(project)} ${option}: ${pattern}`)
      )
    );

    assert.deepEqual(offenders, [], 'Use roots for the directory and a `**/` testMatch, or a regex without <rootDir>.');
  });

  it('points every roots entry at a directory that exists', () => {
    const missing = projects.flatMap((project) =>
      (project.config.roots ?? [])
        .map((root) => path.resolve(project.rootDir, root.replace('<rootDir>', '.')))
        .filter((root) => !fs.existsSync(root))
        .map((root) => `${label(project)}: ${root}`)
    );

    assert.deepEqual(missing, []);
  });
});
