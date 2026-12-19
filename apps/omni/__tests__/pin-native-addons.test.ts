// The Metro config loads the Rust CSS addons its transform worker threads use (metro/pin-native-addons.js), so Node never
// unloads them under their own thread pools when Metro stops (the 0xC0000005 crash at the end of `expo export`).
import fs from 'node:fs';
import path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { TRANSFORM_WORKER_ADDONS, pinTransformWorkerAddons, resolveThrough } = require('../metro/pin-native-addons');

const omniRoot = path.resolve(__dirname, '..');

type Resolve = (request: string, options: { paths: string[] }) => string;

/** A resolver over a fake tree: `${dir}|${request}` → resolved file. */
const fakeResolve =
  (tree: Record<string, string>): Resolve =>
  (request, { paths }) => {
    const hit = tree[`${paths[0]}|${request}`];

    if (hit === undefined) throw Object.assign(new Error(`Cannot find module '${request}'`), { code: 'MODULE_NOT_FOUND' });

    return hit;
  };

describe('resolveThrough', () => {
  it('resolves each addon from the installed package that loads it', () => {
    for (const { addon, via } of TRANSFORM_WORKER_ADDONS) {
      const file = resolveThrough(omniRoot, via, addon);
      expect(file).not.toBeNull();
      expect(file.split(path.sep).join('/')).toContain(`/node_modules/${addon}/`);
    }
  });

  it('returns null when a package in the chain is not installed, and throws when only the addon is missing', () => {
    const resolve = fakeResolve({ '/app|consumer': '/app/node_modules/consumer/index.js' });

    expect(resolveThrough('/app', ['missing'], 'addon', resolve)).toBeNull();
    expect(() => resolveThrough('/app', ['consumer'], 'addon', resolve)).toThrow("Cannot find module 'addon'");
  });

  it('throws when a package in the chain is installed but cannot be resolved', () => {
    const resolve: Resolve = () => {
      throw Object.assign(new Error('Package subpath \'.\' is not defined by "exports"'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' });
    };

    expect(() => resolveThrough('/app', ['esm-only'], 'addon', resolve)).toThrow('is not defined by "exports"');
  });
});

describe('pinTransformWorkerAddons', () => {
  const tree = {
    '/app|a': '/app/node_modules/a/index.js',
    '/app/node_modules/a|addon': '/app/node_modules/addon/index.js',
    '/app|b': '/app/node_modules/b/index.js',
    '/app/node_modules/b|addon': '/app/node_modules/addon/index.js',
    '/app|c': '/app/node_modules/c/index.js',
    '/app/node_modules/c|other': '/app/node_modules/other/index.js',
  };

  it('loads every addon file once, in Metro’s thread, and skips consumers that are not installed', () => {
    const load = jest.fn();

    const addons = [
      { addon: 'addon', via: ['a'] },
      { addon: 'addon', via: ['b'] },
      { addon: 'other', via: ['c'] },
      { addon: 'addon', via: ['not-installed'] },
    ];

    expect(pinTransformWorkerAddons('/app', { addons, resolve: fakeResolve(tree), load })).toEqual(['/app/node_modules/addon/index.js', '/app/node_modules/other/index.js']);
    expect(load.mock.calls).toEqual([['/app/node_modules/addon/index.js'], ['/app/node_modules/other/index.js']]);
  });

  it('fails like the transform worker would when an installed consumer’s addon cannot load', () => {
    const load = jest.fn(() => {
      throw new Error('The specified module could not be found.');
    });

    expect(() => pinTransformWorkerAddons('/app', { addons: [{ addon: 'addon', via: ['a'] }], resolve: fakeResolve(tree), load })).toThrow('could not be found');
  });

  it('pins @tailwindcss/oxide and lightningcss for this app', () => {
    const load = jest.fn();
    const pinned: string[] = pinTransformWorkerAddons(omniRoot, { load }).map((file: string) => file.split(path.sep).join('/'));

    expect(pinned.some((file) => file.includes('/node_modules/@tailwindcss/oxide/'))).toBe(true);
    expect(pinned.some((file) => file.includes('/node_modules/lightningcss/'))).toBe(true);
    expect(load).toHaveBeenCalledTimes(pinned.length);
  });
});

describe('metro.config.js', () => {
  it('pins the transform-worker addons in the Metro process', () => {
    const source = fs.readFileSync(path.join(omniRoot, 'metro.config.js'), 'utf8');

    expect(source).toContain("require('./metro/pin-native-addons')");
    expect(source).toMatch(/^pinTransformWorkerAddons\(projectRoot\);$/m);
  });
});
