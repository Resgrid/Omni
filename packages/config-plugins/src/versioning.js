// Version numbers derived from Omni's release.yml run number (omni-plan D13, Appendix B).
// Mirror of packages/config/src/versioning.ts — a shared test asserts both agree.

/**
 * @param {{ versioning: { major: number, buildNumberBase: number, tagPrefix: string } }} manifest
 * @param {number} runNumber
 */
function computeVariantVersion(manifest, runNumber) {
  if (!Number.isInteger(runNumber) || runNumber < 0) {
    throw new Error(`Invalid release run number: ${runNumber}`);
  }

  const { major, buildNumberBase, tagPrefix } = manifest.versioning;
  const version = `${major}.${runNumber}`;

  return {
    version,
    buildNumber: buildNumberBase + runNumber,
    electronVersion: `${major}.${runNumber}.0`,
    tag: `${tagPrefix}${version}`,
  };
}

/** Local builds have no release run; they report run 0 (e.g. `8.0`). */
function runNumberFromEnv(env = process.env) {
  const raw = env.RELEASE_RUN_NUMBER;

  if (raw === undefined || raw === '') return 0;
  const n = Number(raw);

  if (!Number.isInteger(n) || n < 0) throw new Error(`RELEASE_RUN_NUMBER must be a non-negative integer, got "${raw}".`);

  return n;
}

/** Calendar versions are reserved per Omni variant in BackOffice. */
function calendarVersion(manifest, release, attempt = 0) {
  const match = /^(20\d\d)\.(1[0-2]|[1-9])\.([1-9]\d?)$/.exec(release);

  if (!match || !Number.isInteger(attempt) || attempt < 0 || attempt > 99) {
    throw new Error('Use a reserved YYYY.M.N release version and an attempt from 0 through 99.');
  }

  const [, year, month, sequence] = match.map(Number);
  const buildNumber = (year * 10000 + month * 100 + sequence) * 100 + attempt;

  return { version: release, buildNumber, electronVersion: release, tag: manifest.versioning.tagPrefix + release };
}

function versionFromEnv(manifest, run, env = process.env) {
  return env.RELEASE_VERSION ? calendarVersion(manifest, env.RELEASE_VERSION, Number(env.RELEASE_BUILD_ATTEMPT ?? '0')) : computeVariantVersion(manifest, run);
}

module.exports = { computeVariantVersion, runNumberFromEnv, calendarVersion, versionFromEnv };
