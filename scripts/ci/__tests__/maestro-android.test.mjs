import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { repoRoot } from '../lib.mjs';

const script = path.join(repoRoot, 'scripts', 'ci', 'maestro-android.sh');

/** `node` stands in for run-maestro.mjs: run N takes the Nth outcome. "offline" is in Maestro's own log only, as in CI. */
const FAKE_NODE = `#!/bin/bash
n=$(($(cat "$FAKE_DIR/runs" 2> /dev/null || echo 0) + 1))
echo "$n" > "$FAKE_DIR/runs"
outcome="$(echo "$FAKE_OUTCOMES" | cut -d, -f"$n")"
[ "$outcome" = pass ] && exit 0
sleep 1.1
mkdir -p "$HOME/.maestro/tests/$n"
if [ "$outcome" = offline ]; then echo 'Command failed (host:transport:emulator-5554): device offline'; else echo 'Assertion is false'; fi > "$HOME/.maestro/tests/$n/maestro.log"
echo '1/1 Flow Failed'
exit 1
`;

const FAKE_ADB = `#!/bin/bash
echo "$*" >> "$FAKE_DIR/adb"
[ "$*" = 'shell getprop sys.boot_completed' ] && echo 1
exit 0
`;

const FAKE_TIMEOUT = `#!/bin/bash
shift
exec "$@"
`;

describe('maestro-android.sh', { skip: process.platform === 'win32' }, () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maestro-android-'));
    fs.mkdirSync(path.join(dir, 'bin'));

    for (const [name, body] of Object.entries({ node: FAKE_NODE, adb: FAKE_ADB, timeout: FAKE_TIMEOUT })) fs.writeFileSync(path.join(dir, 'bin', name), body, { mode: 0o755 });
  });

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const run = (outcomes) => {
    const env = { ...process.env, PATH: `${path.join(dir, 'bin')}:${process.env.PATH}`, HOME: dir, FAKE_DIR: dir, FAKE_OUTCOMES: outcomes, APP_VARIANT: 'unit', APK_PATH: 'unit.apk' };
    const { status, stdout } = spawnSync('bash', [script], { env, encoding: 'utf8' });
    const adb = fs.readFileSync(path.join(dir, 'adb'), 'utf8').split('\n');

    return { status, stdout, runs: Number(fs.readFileSync(path.join(dir, 'runs'), 'utf8')), restarts: adb.filter((line) => line === 'kill-server').length };
  };

  it('runs the flows once when they pass', () => {
    const { status, runs, restarts } = run('pass');

    assert.deepEqual({ status, runs, restarts }, { status: 0, runs: 1, restarts: 0 });
  });

  it('reconnects adb and runs them again each time the emulator goes offline', () => {
    const { status, runs, restarts } = run('offline,offline,pass');

    assert.deepEqual({ status, runs, restarts }, { status: 0, runs: 3, restarts: 2 });
  });

  it('gives up after three runs and says it was the emulator', () => {
    const { status, stdout, runs } = run('offline,offline,offline');

    assert.deepEqual({ status, runs }, { status: 1, runs: 3 });
    assert.match(stdout, /::error::The emulator went offline/);
  });

  it('lets a failure of the app stand, also after an earlier drop', () => {
    assert.equal(run('fail').runs, 1);
    fs.rmSync(path.join(dir, 'runs'));

    const { status, runs } = run('offline,fail,pass');

    assert.deepEqual({ status, runs }, { status: 1, runs: 2 });
  });
});
