#!/usr/bin/env node
// Runs the Maestro flows of one variant (apps/omni/e2e/maestro/<variant>/) against an installed build.
// The app id always comes from the variant manifest — never hard-coded in flows (the legacy repos shipped a stale
// `com.obytes.development`): iOS bundle id or Android package, with the `.<APP_ENV>` suffix that app.config adds
// outside production/internal (dev-client and simulator builds are `.development`).
//
// Usage:
//   node apps/omni/e2e/maestro/run-maestro.mjs --variant unit --platform android [--app-env development]
//        [--dev-client-url http://localhost:8081] [--device emulator-5554] [--output apps/omni/e2e/maestro-output/unit]
//        [--flows <flow file or folder>] [--dry-run] [-- <extra maestro test args>]
// --flows runs other flows than the variant's folder (the QA regression run passes the flows it generated).
// With --dev-client-url the flows open the Metro bundle through the dev-client deep link (exp+<slug>://…).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const omniRoot = path.resolve(here, '..', '..');
const VARIANTS = ['responder', 'unit', 'ic', 'dispatch', 'bigboard'];
const STORE_ENVS = ['production', 'internal'];
const IOS_RUNNER_BUNDLE_ID = 'dev.mobile.maestro-driver-iosUITests.xctrunner';
const MAX_LOG_BYTES = 5 * 1024 * 1024;
const MAX_CONSOLE_CHARS = 512 * 1024;

function fail(message) {
  console.error(`run-maestro: ${message}`);
  process.exit(2);
}

function readSmallFile(filePath) {
  try {
    const stat = fs.statSync(filePath);

    if (!stat.isFile() || stat.size > MAX_LOG_BYTES) return '';

    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

function readDirNames(dirPath) {
  try {
    return new Set(fs.readdirSync(dirPath));
  } catch {
    return new Set();
  }
}

function readFileStamp(filePath) {
  try {
    const stat = fs.statSync(filePath);

    return `${stat.mtimeMs}:${stat.size}`;
  } catch {
    return null;
  }
}

/**
 * Classifies a failed iOS Maestro run as a transient XCUITest driver failure that is safe to retry once.
 * Returns a short reason when Maestro's own iOS driver died or timed out, or null for any app/test failure.
 *
 * Covers:
 * - mobile-dev-inc/Maestro#3538: SpringBoard status-bar AX snapshot hits kAXErrorInvalidUIElement (e.g. InputUI
 *   or DockFolderViewService dropping its scene mid-walk), unwinding testHttpServer and killing the driver HTTP server
 *   so subsequent CLI calls fail with DeviceUnreachableException / XCUITestServerError$Unreachable.
 * - Loaded macOS runners where xcodebuild fails to bring up the driver in time (IOSDriverTimeoutException) or
 *   SpringBoard's accessibility main-run-loop snapshot times out (XCTPerformOnMainRunLoop work timed out).
 */
export function classifyIosDriverFailure({ consoleOutput = '', junitXml = '', maestroLogs = [], xctestLogs = [] }) {
  const combined = [consoleOutput, junitXml, ...maestroLogs, ...xctestLogs].join('\n');

  // Never retry if Maestro reported a crash of the app under test.
  if (/Crash detection:[^\n]*crashFile=(?!none\b)\S+/i.test(combined) || /Crash detection:[^\n]*totalForBundle=[1-9]\d*/i.test(combined)) {
    return null;
  }

  if (/\bDeviceUnreachableException\b|XCUITestServerError\$Unreachable|Transport unreachable while processing/.test(combined)) {
    return 'iOS XCUITest driver became unreachable (Maestro #3538)';
  }

  if (/maestro_driver_iosUITests[^\n]*testHttpServer\]?'?\s*(?:failed|:)/.test(combined)) {
    return 'iOS XCUITest runner testHttpServer failed (Maestro #3538)';
  }

  if (/\bIOSDriverTimeoutException\b|iOS driver not ready in time/.test(combined)) {
    return 'iOS XCUITest driver did not start in time';
  }

  if (/XCTPerformOnMainRunLoop work timed out/.test(combined) && !/Assertion is false|Element not found/.test(junitXml)) {
    return 'iOS XCUITest view hierarchy snapshot timed out';
  }

  return null;
}

/** Extracts PIDs of orphaned xcodebuild processes running Maestro's iOS XCTest driver for the target simulator. */
export function matchingMaestroXcodebuildPids(psOutput, device) {
  const pids = [];

  for (const line of psOutput.split('\n')) {
    const match = /^\s*(\d+)\s+(.+)$/.exec(line);

    if (!match) continue;

    const pid = Number(match[1]);
    const command = match[2];

    if (pid === process.pid || !command.includes('xcodebuild') || !command.includes('maestro-driver-ios')) continue;

    if (device && !command.includes(device)) continue;

    pids.push(pid);
  }

  return pids;
}

/** Captures the directory state before a Maestro attempt so log inspection only reads files from this attempt. */
export function snapshotAttemptDirs(outputDir, maestroTestsDir) {
  return {
    outputEntries: readDirNames(outputDir),
    testsEntries: readDirNames(maestroTestsDir),
    junitStamp: readFileStamp(path.join(outputDir, 'junit.xml')),
  };
}

/** Reads junit.xml, XCTest runner logs and Maestro logs produced since `snapshot` (skipping huge simulator logs). */
export function collectAttemptLogs(outputDir, maestroTestsDir, snapshot) {
  const junitPath = path.join(outputDir, 'junit.xml');
  const junitStamp = readFileStamp(junitPath);
  const junitXml = junitStamp !== null && junitStamp !== snapshot.junitStamp ? readSmallFile(junitPath) : '';

  const xctestLogs = [];
  const maestroLogs = [];

  for (const entry of readDirNames(outputDir)) {
    if (snapshot.outputEntries.has(entry)) continue;

    const runPath = path.join(outputDir, entry);

    if (!fs.statSync(runPath, { throwIfNoEntry: false })?.isDirectory()) continue;

    let foundTopLevelXctest = false;

    for (const child of readDirNames(runPath)) {
      const childPath = path.join(runPath, child);

      if (/^xctest_runner_.*\.log$/.test(child)) {
        const text = readSmallFile(childPath);

        if (text) {
          xctestLogs.push(text);
          foundTopLevelXctest = true;
        }
      }
    }

    for (const child of readDirNames(runPath)) {
      const flowLogsDir = path.join(runPath, child, 'logs');

      if (!fs.statSync(flowLogsDir, { throwIfNoEntry: false })?.isDirectory()) continue;

      const flowMaestroLog = readSmallFile(path.join(flowLogsDir, 'maestro.log'));

      if (flowMaestroLog) maestroLogs.push(flowMaestroLog);

      if (!foundTopLevelXctest) {
        const deviceXctestLog = readSmallFile(path.join(flowLogsDir, 'device-xctest.log'));

        if (deviceXctestLog) xctestLogs.push(deviceXctestLog);
      }
    }
  }

  for (const entry of readDirNames(maestroTestsDir)) {
    if (snapshot.testsEntries.has(entry)) continue;

    const logText = readSmallFile(path.join(maestroTestsDir, entry, 'maestro.log'));

    if (logText) maestroLogs.push(logText);
  }

  return { junitXml, maestroLogs, xctestLogs };
}

function resetIosDriver(device) {
  const ps = spawnSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' });

  if (!ps.error && ps.stdout) {
    for (const pid of matchingMaestroXcodebuildPids(ps.stdout, device)) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // Process already exited.
      }
    }
  }

  if (!device) return;

  spawnSync('xcrun', ['simctl', 'terminate', device, IOS_RUNNER_BUNDLE_ID], { stdio: 'ignore' });
  spawnSync('xcrun', ['simctl', 'boot', device], { stdio: 'ignore' });
  spawnSync('xcrun', ['simctl', 'bootstatus', device, '-b'], { stdio: 'ignore', timeout: 120_000 });
}

function runMaestroCommand(args, cwd) {
  return new Promise((resolve) => {
    const win = process.platform === 'win32';
    const spawnArgs = win ? args.map((a) => (/\s/.test(a) ? `"${a}"` : a)) : args;
    const child = spawn('maestro', spawnArgs, { cwd, stdio: ['inherit', 'pipe', 'pipe'], shell: win });
    let consoleOutput = '';

    const record = (chunk, target) => {
      target.write(chunk);
      const text = chunk.toString('utf8');

      if (consoleOutput.length + text.length <= MAX_CONSOLE_CHARS) {
        consoleOutput += text;
      } else {
        consoleOutput = (consoleOutput + text).slice(-MAX_CONSOLE_CHARS);
      }
    };

    child.stdout?.on('data', (chunk) => record(chunk, process.stdout));
    child.stderr?.on('data', (chunk) => record(chunk, process.stderr));

    const forwardSignal = (signal) => {
      try {
        child.kill(signal);
      } catch {
        // Child already exited.
      }
    };

    process.on('SIGINT', forwardSignal);
    process.on('SIGTERM', forwardSignal);

    const cleanupSignals = () => {
      process.off('SIGINT', forwardSignal);
      process.off('SIGTERM', forwardSignal);
    };

    child.once('error', (error) => {
      cleanupSignals();
      resolve({ status: 1, error, consoleOutput });
    });

    child.once('close', (code) => {
      cleanupSignals();
      resolve({ status: code ?? 1, error: null, consoleOutput });
    });
  });
}

async function main() {
  const argv = process.argv.slice(2);
  const sep = argv.indexOf('--');
  const own = sep >= 0 ? argv.slice(0, sep) : argv;
  const extra = sep >= 0 ? argv.slice(sep + 1) : [];

  const opt = (name, fallback) => {
    const i = own.indexOf(`--${name}`);

    return i >= 0 && own[i + 1] && !own[i + 1].startsWith('--') ? own[i + 1] : fallback;
  };

  const flag = (name) => own.includes(`--${name}`);

  const variant = opt('variant', process.env.APP_VARIANT);
  const platform = opt('platform', 'android');
  const appEnv = opt('app-env', 'development');
  const devClientUrl = opt('dev-client-url', '');
  const device = opt('device', '');
  const output = path.resolve(opt('output', path.join(omniRoot, 'e2e', 'maestro-output', variant ?? 'unknown')));

  if (!VARIANTS.includes(variant)) fail(`--variant must be one of ${VARIANTS.join(', ')}`);

  if (!['android', 'ios'].includes(platform)) fail('--platform must be android or ios');

  const manifest = JSON.parse(fs.readFileSync(path.join(omniRoot, 'variants', variant, 'variant.json'), 'utf8'));
  const baseId = platform === 'ios' ? manifest.identity.ios.bundleIdentifier : manifest.identity.android.package;
  const appId = STORE_ENVS.includes(appEnv) ? baseId : `${baseId}.${appEnv}`;

  // Keeps the dev client's own UI off the app under test: disableOnboarding=1 skips the developer-menu introduction sheet,
  // disableAutoLaunch=1 stops the menu opening at launch (Android opens it on a fresh install), disableFab=1 hides the
  // floating menu button, which sits over the header's top-right corner (onboarding Skip on a landscape tablet).
  const devClientLink = devClientUrl ? `exp+${manifest.identity.slug}://expo-development-client/?url=${encodeURIComponent(devClientUrl)}&disableOnboarding=1&disableAutoLaunch=1&disableFab=1` : 'none';
  const flowsDir = path.resolve(opt('flows', path.join(here, variant)));

  const env = { APP_ID: appId, APP_NAME: manifest.identity.name, APP_VARIANT: variant, DEV_CLIENT_URL: devClientUrl || 'none', DEV_CLIENT_LINK: devClientLink };

  const args = [
    'test',
    flowsDir,
    ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    '--format',
    'junit',
    '--output',
    path.join(output, 'junit.xml'),
    '--test-output-dir',
    output,
    ...(device ? ['--device', device] : []),
    ...extra,
  ];

  console.log(`Maestro: ${variant} on ${platform} (${appEnv}) → appId ${appId}`);
  // Sign-in values passed with -e stay out of the console and CI logs.
  console.log(`maestro ${args.map((a) => a.replace(/^((?:[A-Z_]*_)?(?:PASSWORD|TOTP|SECRET|TOKEN)=).+/, '$1***')).join(' ')}`);

  if (flag('dry-run')) process.exit(0);

  fs.mkdirSync(output, { recursive: true });
  const maestroTestsDir = path.join(os.homedir(), '.maestro', 'tests');
  const maxAttempts = platform === 'ios' ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const snapshot = snapshotAttemptDirs(output, maestroTestsDir);
    // --test-output-dir (Maestro 2) and the working directory (older releases) put screenshots next to the report.
    const result = await runMaestroCommand(args, output);

    if (result.error) fail(`could not start maestro (${result.error.message}). Install it: https://maestro.mobile.dev`);

    if (result.status === 0) process.exit(0);

    if (attempt >= maxAttempts) process.exit(result.status);

    const attemptLogs = collectAttemptLogs(output, maestroTestsDir, snapshot);
    const reason = classifyIosDriverFailure({ consoleOutput: result.consoleOutput, ...attemptLogs });

    if (!reason) process.exit(result.status);

    const prefix = process.env.GITHUB_ACTIONS === 'true' ? '::warning::' : 'run-maestro: ';
    console.warn(`${prefix}${reason}; resetting the iOS XCUITest driver and running the flows once more.`);

    // Preserve attempt 1's report for CI forensics so junit.xml always reflects the final attempt.
    const junitPath = path.join(output, 'junit.xml');

    if (attemptLogs.junitXml && fs.existsSync(junitPath)) {
      fs.renameSync(junitPath, path.join(output, `junit-attempt-${attempt}.xml`));
    }

    resetIosDriver(device);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((error) => {
    fail(error instanceof Error ? error.message : String(error));
  });
}
