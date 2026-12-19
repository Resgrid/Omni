// node --test scripts/ci/__tests__ — every Jest project in jest.config.js keeps <rootDir> out of its glob and regex options.
// Jest turns `\` into `/` in those patterns except before `.` and other special characters, so in a Windows checkout with a
// path segment that starts with a dot (G:\Resgrid\Omni\.claude\worktrees\<name>) `<rootDir>/__tests__/**` loses the
// separator before `.claude`, matches nothing, and the project's tests are skipped without an error. Limit a project with
// `roots: ['<rootDir>/...']` (a path, resolved safely) and write testMatch as `**/...`. Jest matches ignore patterns against
// the whole path, so one that names a source folder carries the package path (`/packages/voice/src/hooks/`, not
// `/src/hooks/`): a checkout under some other `src/hooks/` folder would otherwise ignore every test in the project.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';

import { z } from 'zod';

import { repoRoot } from '../lib.mjs';

const require = createRequire(import.meta.url);

const PATTERN_OPTIONS = ['testMatch', 'testRegex', 'testPathIgnorePatterns', 'transformIgnorePatterns', 'modulePathIgnorePatterns', 'coveragePathIgnorePatterns', 'watchPathIgnorePatterns', 'unmockedModulePathPatterns'];

// Regexes Jest matches against a project's own files (transformIgnorePatterns targets node_modules instead).
const PATH_IGNORE_OPTIONS = ['testPathIgnorePatterns', 'modulePathIgnorePatterns', 'coveragePathIgnorePatterns', 'watchPathIgnorePatterns'];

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

// A `projects` entry resolves against the rootDir of the config that lists it.
const configFile = (entry, rootDir) => {
  const target = path.resolve(rootDir, entry.replace('<rootDir>', '.'));

  if (!fs.statSync(target).isDirectory()) return target;

  const file = ['jest.config.js', 'jest.config.cjs'].map((name) => path.join(target, name)).find((candidate) => fs.existsSync(candidate));

  assert.ok(file, `${entry} has no jest.config.js`);

  return file;
};

// Project configs as Jest sees them: the file and the rootDir its patterns resolve against.
const projectsOf = (config, file) => {
  const rootDir = config.rootDir ?? path.dirname(file);

  if (!config.projects) return [{ config, file, rootDir }];

  return config.projects.flatMap((entry) => {
    const projectFile = configFile(entry, rootDir);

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

  it('scopes ignore patterns that name a source folder to the project’s own path', () => {
    const unscoped = projects.flatMap((project) => {
      const own = `/${path.relative(repoRoot, project.rootDir).split(path.sep).join('/')}/`;

      return PATH_IGNORE_OPTIONS.flatMap((option) =>
        [project.config[option] ?? []]
          .flat()
          .filter((pattern) => pattern.includes('/src/') && !pattern.includes(own))
          .map((pattern) => `${label(project)} ${option}: ${pattern}`)
      );
    });

    assert.deepEqual(unscoped, [], 'Start the pattern with the package path (`/packages/voice/src/hooks/`), so a checkout path cannot match it.');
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
