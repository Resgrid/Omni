// node --test scripts/ci/__tests__/run-maestro.test.mjs — apps/omni/e2e/maestro/run-maestro.mjs iOS driver crash recovery.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { classifyIosDriverFailure, collectAttemptLogs, matchingMaestroXcodebuildPids } from '../../../apps/omni/e2e/maestro/run-maestro.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const runnerScript = path.join(repoRoot, 'apps', 'omni', 'e2e', 'maestro', 'run-maestro.mjs');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'run-maestro-test-'));
}

function writeExecutable(filePath, content) {
  fs.writeFileSync(filePath, content, { mode: 0o755 });
}

function runRunnerWithStubs({ platform = 'ios', device = 'SIM-UDID-1234', maestroScript, extraEnv = {}, preRun }) {
  const tmp = makeTempDir();
  const binDir = path.join(tmp, 'bin');
  const homeDir = path.join(tmp, 'home');
  const outputDir = path.join(tmp, 'output');
  const logFile = path.join(tmp, 'calls.log');

  fs.mkdirSync(binDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });

  writeExecutable(path.join(binDir, 'maestro'), maestroScript);
  writeExecutable(
    path.join(binDir, 'xcrun'),
    `#!/usr/bin/env bash
echo "xcrun $*" >> "${logFile}"
exit 0
`
  );
  writeExecutable(
    path.join(binDir, 'ps'),
    `#!/usr/bin/env bash
echo "ps $*" >> "${logFile}"
exit 0
`
  );

  if (preRun) preRun({ tmp, homeDir, outputDir, logFile });

  const args = [runnerScript, '--variant', 'ic', '--platform', platform, '--app-env', 'development', '--output', outputDir];

  if (device) args.push('--device', device);

  const result = spawnSync(process.execPath, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      HOME: homeDir,
      PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ''}`,
      TEST_CALLS_LOG: logFile,
      TEST_OUTPUT_DIR: outputDir,
      TEST_HOME_DIR: homeDir,
      ...extraEnv,
    },
  });

  const calls = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean) : [];

  return { result, calls, tmp, homeDir, outputDir };
}

describe('classifyIosDriverFailure', () => {
  it('recognizes Maestro #3538 DeviceUnreachableException and testHttpServer failure', () => {
    const reason = classifyIosDriverFailure({
      consoleOutput: '[Failed] IC — launch and home (3m 40s)\n1/1 Flow Failed\n',
      junitXml:
        '<failure>maestro.DeviceUnreachableException: Device became unreachable during deviceInfo\nCaused by: maestro.utils.network.XCUITestServerError$Unreachable: Transport unreachable while processing deviceInfo</failure>',
      maestroLogs: ['03:13:37.283 [ INFO] xcuitest.crash.IOSCrashFileFinder.findCrashFile: Crash detection: crashFile=none, totalForBundle=0, bundleId=${APP_ID}'],
      xctestLogs: [
        "<unknown>:0: error: -[maestro_driver_iosUITests.maestro_driver_iosUITests testHttpServer] : Failed to resolve query: Failed to resolve remote element AX element pid: 22582 (Underlying Error: Error kAXErrorInvalidUIElement getting snapshot)\nTest Case '-[maestro_driver_iosUITests.maestro_driver_iosUITests testHttpServer]' failed (195.260 seconds).",
      ],
    });

    assert.ok(reason);
    assert.match(reason, /unreachable|testHttpServer/i);
  });

  it('recognizes IOSDriverTimeoutException when the XCTest driver fails to start in time', () => {
    const reason = classifyIosDriverFailure({
      consoleOutput:
        'iOS driver not ready in time, consider increasing timeout by configuring MAESTRO_DRIVER_STARTUP_TIMEOUT env variable\nxcuitest.installer.LocalXCTestInstaller$IOSDriverTimeoutException: iOS driver not ready in time',
      junitXml: '',
      maestroLogs: [],
      xctestLogs: [],
    });

    assert.ok(reason);
    assert.match(reason, /start in time/i);
  });

  it('recognizes XCTPerformOnMainRunLoop snapshot timeouts when no flow assertion failed', () => {
    const reason = classifyIosDriverFailure({
      consoleOutput: '[Failed] Responder — launch and home (3m 27s)',
      junitXml: '<failure>Unknown error</failure>',
      maestroLogs: [
        '23:39:11.248 [ERROR] xcuitest.XCTestDriverClient.handleExceptions: Request for viewHierarchy failed, because of unknown reason, body: {"code":"internal","errorMessage":"XCTPerformOnMainRunLoop work timed out after 60.0s"}\n23:39:29.405 [ INFO] xcuitest.crash.IOSCrashFileFinder.findCrashFile: Crash detection: crashFile=none, totalForBundle=0, bundleId=${APP_ID}',
      ],
      xctestLogs: [],
    });

    assert.ok(reason);
    assert.match(reason, /snapshot timed out/i);
  });

  it('does not retry normal flow assertion failures', () => {
    const reason = classifyIosDriverFailure({
      consoleOutput: '[Failed] IC — launch and home (2m 10s)',
      junitXml: '<failure>Assertion is false: "Resgrid IC" is visible</failure>',
      maestroLogs: ['Crash detection: crashFile=none, totalForBundle=0, bundleId=com.resgrid.command.development'],
      xctestLogs: ['Ignoring failure to get hierarchy for remote element in process 1234 (Error getting main window kAXErrorInvalidUIElement)'],
    });

    assert.equal(reason, null);
  });

  it('does not retry XCTPerformOnMainRunLoop when junit reports a flow assertion failure', () => {
    const reason = classifyIosDriverFailure({
      consoleOutput: '[Failed] IC — launch and home (2m 10s)',
      junitXml: '<failure>Element not found: Id matching regex: home-placeholder|shell-gate</failure>',
      maestroLogs: ['XCTPerformOnMainRunLoop work timed out after 60.0s'],
      xctestLogs: [],
    });

    assert.equal(reason, null);
  });

  it('never retries when Maestro detected a crash of the app under test', () => {
    const reason = classifyIosDriverFailure({
      consoleOutput: '[Failed] IC — launch and home (1m 05s)',
      junitXml: '<failure>maestro.DeviceUnreachableException: Device became unreachable during deviceInfo</failure>',
      maestroLogs: ['Crash detection: crashFile=/Users/runner/Library/Logs/DiagnosticReports/ResgridIC-2026-12-13.ips, totalForBundle=1, bundleId=com.resgrid.command.development'],
      xctestLogs: ["Test Case '-[maestro_driver_iosUITests.maestro_driver_iosUITests testHttpServer]' failed"],
    });

    assert.equal(reason, null);
  });
});

describe('matchingMaestroXcodebuildPids', () => {
  it('matches only xcodebuild processes for maestro-driver-ios on the target simulator', () => {
    const psOutput = [
      '  100 /usr/bin/xcodebuild -workspace ResgridIC.xcworkspace -scheme ResgridIC',
      '15603 xcodebuild test-without-building -xctestrun /var/folders/T/SIM-A/maestro-driver-ios-config.xctestrun -destination id=SIM-A',
      '15604 xcodebuild test-without-building -xctestrun /var/folders/T/SIM-B/maestro-driver-ios-config.xctestrun -destination id=SIM-B',
      '15605 /bin/bash -c maestro-driver-ios SIM-A',
    ].join('\n');

    assert.deepEqual(matchingMaestroXcodebuildPids(psOutput, 'SIM-A'), [15603]);
    assert.deepEqual(matchingMaestroXcodebuildPids(psOutput, ''), [15603, 15604]);
  });
});

describe('collectAttemptLogs', () => {
  it('reads only new run directories and ignores stale logs and huge device-simulator.log files', () => {
    const tmp = makeTempDir();
    const outputDir = path.join(tmp, 'output');
    const testsDir = path.join(tmp, 'tests');

    try {
      const oldOut = path.join(outputDir, '2026-12-12_010000');
      const oldTest = path.join(testsDir, '2026-12-12_010000');
      fs.mkdirSync(oldOut, { recursive: true });
      fs.mkdirSync(oldTest, { recursive: true });
      fs.writeFileSync(path.join(oldOut, 'xctest_runner_old.log'), 'DeviceUnreachableException');
      fs.writeFileSync(path.join(oldTest, 'maestro.log'), 'DeviceUnreachableException');

      const snapshot = {
        outputEntries: new Set(fs.readdirSync(outputDir)),
        testsEntries: new Set(fs.readdirSync(testsDir)),
        junitStamp: null,
      };

      const newOut = path.join(outputDir, '2026-12-13_030745');
      const newFlowLogs = path.join(newOut, 'IC — launch and home', 'logs');
      const newTest = path.join(testsDir, '2026-12-13_030745');
      fs.mkdirSync(newFlowLogs, { recursive: true });
      fs.mkdirSync(newTest, { recursive: true });
      fs.writeFileSync(path.join(outputDir, 'junit.xml'), '<failure>Assertion is false</failure>');
      fs.writeFileSync(path.join(newOut, 'xctest_runner_new.log'), 'fresh xctest log');
      fs.writeFileSync(path.join(newFlowLogs, 'device-simulator.log'), 'DeviceUnreachableException should never be read from simulator log');
      fs.writeFileSync(path.join(newTest, 'maestro.log'), 'fresh maestro log');

      const logs = collectAttemptLogs(outputDir, testsDir, snapshot);

      assert.equal(logs.junitXml, '<failure>Assertion is false</failure>');
      assert.deepEqual(logs.xctestLogs, ['fresh xctest log']);
      assert.deepEqual(logs.maestroLogs, ['fresh maestro log']);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('run-maestro.mjs iOS driver retry', { skip: process.platform === 'win32' }, () => {
  it('resets the iOS driver, archives attempt-1 junit, and retries once after Maestro #3538', () => {
    const { result, calls, tmp, outputDir } = runRunnerWithStubs({
      maestroScript: `#!/usr/bin/env bash
count_file="$(dirname "$TEST_CALLS_LOG")/count"
n=0
if [ -f "$count_file" ]; then n="$(cat "$count_file")"; fi
n=$((n + 1))
echo "$n" > "$count_file"
echo "maestro attempt=$n" >> "$TEST_CALLS_LOG"
mkdir -p "$TEST_HOME_DIR/.maestro/tests/run-$n" "$TEST_OUTPUT_DIR/run-$n"
if [ "$n" -eq 1 ]; then
  cat > "$TEST_OUTPUT_DIR/junit.xml" <<'EOF'
<failure>maestro.DeviceUnreachableException: Device became unreachable during deviceInfo</failure>
EOF
  echo "Crash detection: crashFile=none, totalForBundle=0, bundleId=com.resgrid.command.development" > "$TEST_HOME_DIR/.maestro/tests/run-$n/maestro.log"
  exit 1
fi
echo "<testsuites><testsuite tests=\\"1\\" failures=\\"0\\"/></testsuites>" > "$TEST_OUTPUT_DIR/junit.xml"
exit 0
`,
    });

    try {
      assert.equal(result.status, 0, result.stderr || result.stdout);
      assert.equal(calls.filter((line) => line.startsWith('maestro attempt=')).length, 2);
      assert.ok(calls.some((line) => line === 'xcrun simctl terminate SIM-UDID-1234 dev.mobile.maestro-driver-iosUITests.xctrunner'));
      assert.ok(calls.some((line) => line === 'xcrun simctl bootstatus SIM-UDID-1234 -b'));
      assert.ok(fs.existsSync(path.join(outputDir, 'junit-attempt-1.xml')));
      assert.match(fs.readFileSync(path.join(outputDir, 'junit.xml'), 'utf8'), /failures="0"/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('retries when junit only says Unknown error but xctest_runner log shows testHttpServer failed', () => {
    const { result, calls, tmp } = runRunnerWithStubs({
      maestroScript: `#!/usr/bin/env bash
count_file="$(dirname "$TEST_CALLS_LOG")/count"
n=0
if [ -f "$count_file" ]; then n="$(cat "$count_file")"; fi
n=$((n + 1))
echo "$n" > "$count_file"
echo "maestro attempt=$n" >> "$TEST_CALLS_LOG"
mkdir -p "$TEST_OUTPUT_DIR/run-$n"
if [ "$n" -eq 1 ]; then
  echo "<failure>Unknown error</failure>" > "$TEST_OUTPUT_DIR/junit.xml"
  echo "Test Case '-[maestro_driver_iosUITests.maestro_driver_iosUITests testHttpServer]' failed (195.260 seconds)." > "$TEST_OUTPUT_DIR/run-$n/xctest_runner_1.log"
  exit 1
fi
exit 0
`,
    });

    try {
      assert.equal(result.status, 0, result.stderr || result.stdout);
      assert.equal(calls.filter((line) => line.startsWith('maestro attempt=')).length, 2);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('does not retry a normal iOS assertion failure even when stale driver logs exist', () => {
    const { result, calls, tmp } = runRunnerWithStubs({
      preRun: ({ homeDir }) => {
        const staleDir = path.join(homeDir, '.maestro', 'tests', '2026-12-01_000000');
        fs.mkdirSync(staleDir, { recursive: true });
        fs.writeFileSync(path.join(staleDir, 'maestro.log'), 'maestro.DeviceUnreachableException');
      },
      maestroScript: `#!/usr/bin/env bash
echo "maestro attempt" >> "$TEST_CALLS_LOG"
mkdir -p "$TEST_HOME_DIR/.maestro/tests/run-1"
echo "<failure>Assertion is false: \\"Resgrid IC\\" is visible</failure>" > "$TEST_OUTPUT_DIR/junit.xml"
echo "Crash detection: crashFile=none, totalForBundle=0" > "$TEST_HOME_DIR/.maestro/tests/run-1/maestro.log"
exit 1
`,
    });

    try {
      assert.equal(result.status, 1);
      assert.equal(calls.filter((line) => line === 'maestro attempt').length, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('stops after one retry when the iOS driver fails twice in a row', () => {
    const { result, calls, tmp } = runRunnerWithStubs({
      maestroScript: `#!/usr/bin/env bash
echo "maestro attempt" >> "$TEST_CALLS_LOG"
echo "IOSDriverTimeoutException: iOS driver not ready in time" >&2
exit 1
`,
    });

    try {
      assert.equal(result.status, 1);
      assert.equal(calls.filter((line) => line === 'maestro attempt').length, 2);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('does not run iOS driver retries on android', () => {
    const { result, calls, tmp } = runRunnerWithStubs({
      platform: 'android',
      device: 'emulator-5554',
      maestroScript: `#!/usr/bin/env bash
echo "maestro attempt" >> "$TEST_CALLS_LOG"
echo "maestro.DeviceUnreachableException" >&2
exit 1
`,
    });

    try {
      assert.equal(result.status, 1);
      assert.equal(calls.filter((line) => line === 'maestro attempt').length, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
