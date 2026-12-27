// One crash before the first screen, with no successful launch of that build yet, makes expo-updates treat the build's own
// bundle as unlaunchable. It then starts every time as an "emergency launch", which waits for the update server first and
// never records the success that would end it: two phones running Unit were stuck that way for weeks, until another build is
// installed. patches/expo-updates@58.0.21.patch clears the mark on an emergency launch. pnpm drops a patch only with its
// version, so an Expo upgrade that leaves the patch behind fails here.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const appRequire = createRequire(path.join(__dirname, '..', 'package.json'));
const packageRoot = path.dirname(appRequire.resolve('expo-updates/package.json'));
const read = (...segments: string[]): string => fs.readFileSync(path.join(packageRoot, ...segments), 'utf8');

const ANDROID = ['android', 'src', 'main', 'java', 'expo', 'modules', 'updates'];

describe('expo-updates emergency launch', () => {
  it('gives the embedded bundle another normal start on Android', () => {
    const emergencyLaunch = read(...ANDROID, 'procedures', 'StartupProcedure.kt').match(/override fun onFailure\(e: Exception\) \{[\s\S]*?\n {6}\}/)?.[0];

    expect(emergencyLaunch).toContain('NoDatabaseLauncher(');
    expect(emergencyLaunch).toContain('clearFailedLaunchOfEmbeddedUpdate()');
    expect(read(...ANDROID, 'db', 'dao', 'UpdateDao.kt')).toContain('UPDATE updates SET failed_launch_count = 0 WHERE id = :id;');
  });

  it('gives the embedded bundle another normal start on iOS', () => {
    const emergencyLaunch = read('ios', 'EXUpdates', 'Procedures', 'StartupProcedure.swift').match(/private func emergencyLaunch\([\s\S]*?\n {2}\}/)?.[0];

    expect(emergencyLaunch).toContain('AppLauncherNoDatabase()');
    expect(emergencyLaunch).toContain('clearFailedLaunchOfEmbeddedUpdate()');
    expect(read('ios', 'EXUpdates', 'Database', 'UpdatesDatabase.swift')).toContain('UPDATE updates SET failed_launch_count = 0 WHERE id = ?1;');
  });
});
