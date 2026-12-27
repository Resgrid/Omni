// Android refuses a network callback once an app holds about 100 of them (ConnectivityManager.TooManyRequestsException).
// NetInfo registers one per JavaScript runtime and gave it back only in onCatalystInstanceDestroy, which React Native no
// longer calls. Each background location batch runs in its own runtime, so Unit 8.23 crashed while loading after about 100 of
// them. patches/@react-native-community__netinfo@12.0.1.patch cleans up in invalidate() and survives a refusal. pnpm drops a
// patch only with its version, so an upgrade that leaves the patch behind fails here.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const appRequire = createRequire(path.join(__dirname, '..', 'package.json'));
const androidSource = path.join(path.dirname(appRequire.resolve('@react-native-community/netinfo/package.json')), 'android', 'src');
const read = (sourceSet: string, file: string): string => fs.readFileSync(path.join(androidSource, sourceSet, 'com', 'reactnativecommunity', 'netinfo', file), 'utf8');

describe('NetInfo network callback on Android', () => {
  it('is given back when React Native destroys the runtime', () => {
    expect(read('newarch', 'NetInfoModule.java')).toMatch(/public void invalidate\(\) \{\s*implementation\.invalidate\(\);/);
    expect(read('main/java', 'NetInfoModuleImpl.java')).toMatch(/public void invalidate\(\) \{[^}]*mConnectivityReceiver\.unregister\(\);/);
  });

  it('does not crash the app when Android refuses it', () => {
    const register = read('main/java', 'NetworkCallbackConnectivityReceiver.java').match(/public void register\(\) \{[\s\S]*?\n {4}\}/)?.[0];

    expect(register).toContain('registerDefaultNetworkCallback(mNetworkCallback);');
    expect(register).toContain('catch (RuntimeException e)');
  });
});
