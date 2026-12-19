// Keeps the Rust CSS addons that Metro's transform workers load mapped for as long as the Metro process runs.
//
// Expo's Metro config runs transforms in worker threads (`transformer.unstable_workerThreads`, an Expo default), and those
// threads load @tailwindcss/oxide (through @tailwindcss/postcss) and lightningcss (Expo's CSS transform, Tailwind's
// optimizer, react-native-css). Both are Rust addons that start a rayon thread pool, and the pool threads outlive the worker
// thread that started them. When Metro stops, Node tears each worker down and closes the addons it loaded; on Windows that
// is FreeLibrary, so once the last worker has gone the DLL is unmapped while its pool threads still run. The next time one
// of them wakes it executes unmapped memory and the whole process dies with 0xC0000005: `expo export` stops mid-output,
// before "Exported:", in roughly one web export in ten. (Caught with a debugger: the faulting thread was started by
// tailwindcss-oxide.win32-x64-msvc.node and ran its code about 100 ms after Node had unloaded it.)
//
// Loading the same files in Metro's own thread holds one more reference to each library, so tearing down a worker never
// unmaps it. This is harmless where the platform never unloads them.
const path = require('path');

/**
 * Each addon, with the chain of packages that loads it inside a transform worker. The addon is resolved from the last
 * package in the chain, as that package resolves it, so the file loaded here is the very file the workers load.
 */
const TRANSFORM_WORKER_ADDONS = [
  { addon: '@tailwindcss/oxide', via: ['@tailwindcss/postcss'] },
  { addon: 'lightningcss', via: ['expo', '@expo/metro-config'] },
  { addon: 'lightningcss', via: ['@tailwindcss/postcss', '@tailwindcss/node'] },
  { addon: 'lightningcss', via: ['react-native-css'] },
];

/**
 * Resolves `request` as the package at the end of `via` would, starting from `fromDir`; null when a package in the chain is
 * not installed. Any other resolution error (a package that stops exporting its CommonJS entry, a malformed package.json)
 * throws, so a broken chain stops Metro instead of silently leaving an addon unpinned.
 */
function resolveThrough(fromDir, via, request, resolve = require.resolve) {
  let dir = fromDir;

  for (const name of via) {
    try {
      dir = path.dirname(resolve(name, { paths: [dir] }));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'MODULE_NOT_FOUND') return null;

      throw error;
    }
  }

  return resolve(request, { paths: [dir] });
}

/**
 * Loads every transform-worker addon in this (Metro's) thread and returns the files it loaded. An addon whose consumer is
 * not installed is skipped (no worker loads it either); an addon that is missing or fails to load throws, as the worker
 * would.
 */
function pinTransformWorkerAddons(projectRoot, { addons = TRANSFORM_WORKER_ADDONS, resolve = require.resolve, load = require } = {}) {
  const pinned = new Set();

  for (const { addon, via } of addons) {
    const file = resolveThrough(projectRoot, via, addon, resolve);

    if (file !== null && !pinned.has(file)) {
      load(file);
      pinned.add(file);
    }
  }

  return [...pinned];
}

module.exports = { TRANSFORM_WORKER_ADDONS, pinTransformWorkerAddons, resolveThrough };
