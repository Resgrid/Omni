// node --test scripts/ci/__tests__ — scripts/ci/metro-manifest-cache.mjs (the dev client's manifest and bundle, answered from a copy).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { after, before, describe, it } from 'node:test';

import { bundleCacheKey, createManifestCacheProxy, manifestCacheKey } from '../metro-manifest-cache.mjs';

const listen = (server) =>
  new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });

const request = (port, { method = 'GET', path = '/', headers = {} } = {}) =>
  new Promise((resolve, reject) => {
    const outgoing = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });

    outgoing.on('error', reject);
    outgoing.end();
  });

const manifestHeaders = { 'expo-platform': 'ios', accept: 'application/expo+json,application/json', forwarded: 'host="localhost:8081";proto=http' };

describe('manifestCacheKey', () => {
  it('keys the dev launchers’ manifest requests by method, platform, accept and forwarded authority', () => {
    const get = manifestCacheKey({ method: 'GET', url: '/', headers: manifestHeaders });
    assert.ok(get);
    assert.notEqual(get, manifestCacheKey({ method: 'HEAD', url: '/', headers: manifestHeaders }));
    assert.notEqual(get, manifestCacheKey({ method: 'GET', url: '/', headers: { ...manifestHeaders, 'expo-platform': 'android' } }));
    assert.notEqual(get, manifestCacheKey({ method: 'GET', url: '/', headers: { ...manifestHeaders, forwarded: undefined } }));
    assert.equal(get, manifestCacheKey({ method: 'GET', url: '/?ignored=1', headers: manifestHeaders }));
  });

  it('passes over everything that is not a manifest request', () => {
    assert.equal(manifestCacheKey({ method: 'GET', url: '/', headers: {} }), null);
    assert.equal(manifestCacheKey({ method: 'POST', url: '/', headers: manifestHeaders }), null);
    assert.equal(manifestCacheKey({ method: 'GET', url: '/apps/omni/index.ts.bundle?platform=ios', headers: manifestHeaders }), null);
    assert.equal(manifestCacheKey({ method: 'GET', url: '/status', headers: manifestHeaders }), null);
  });
});

// The query the manifest gives and the one the iOS app sent for it (from a CI simulator log): only the encoding differs.
const manifestBundleUrl = '/apps/omni/index.ts.bundle?platform=ios&dev=true&transform.routerRoot=.%2Fvariants%2Fic%2Fapp';
const appBundleUrl = '/apps/omni/index.ts.bundle?platform=ios&dev=true&transform.routerRoot=./variants/ic/app';

describe('bundleCacheKey', () => {
  it('matches the app’s bundle URL to the manifest’s and tells other bundles apart', () => {
    const key = bundleCacheKey({ method: 'GET', url: manifestBundleUrl });
    assert.ok(key);
    assert.equal(key, bundleCacheKey({ method: 'GET', url: appBundleUrl }));
    assert.notEqual(key, bundleCacheKey({ method: 'GET', url: appBundleUrl.replace('/ic/', '/unit/') }));
    assert.notEqual(key, bundleCacheKey({ method: 'GET', url: appBundleUrl.replace('platform=ios', 'platform=android') }));
  });

  it('passes over everything that is not a bundle download', () => {
    assert.equal(bundleCacheKey({ method: 'HEAD', url: appBundleUrl }), null);
    assert.equal(bundleCacheKey({ method: 'GET', url: '/apps/omni/index.ts.map?platform=ios' }), null);
    assert.equal(bundleCacheKey({ method: 'GET', url: '/status' }), null);
  });
});

// The copies are kept per Accept header, so a client whose header start-metro.sh does not send misses them: Metro then
// hashes the project while the app starts, and on a loaded runner the app gives up first.
describe('the manifests start-metro.sh requests up front', () => {
  const read = (file) => fs.readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
  const script = read('scripts/ci/start-metro.sh');

  const clients = [
    ['the iOS dev launcher', 'node_modules/expo-dev-launcher/ios/Manifest/EXDevLauncherManifestParser.m', /setValue:@"([^"]+)" forHTTPHeaderField:@"accept"/],
    ['the Android dev launcher', 'node_modules/expo-dev-launcher/android/src/debug/java/expo/modules/devlauncher/launcher/manifest/DevLauncherManifestParser.kt', /"accept" to "([^"]+)"/],
    ['expo-updates on iOS', 'node_modules/expo-updates/ios/EXUpdates/AppLoader/FileDownloader.swift', /setValue\("(multipart[^"]+)", forHTTPHeaderField: "Accept"\)/],
    ['expo-updates on Android', 'node_modules/expo-updates/android/src/main/java/expo/modules/updates/loader/FileDownloader.kt', /header\("Accept", "(multipart[^"]+)"\)/],
  ];

  for (const [client, file, pattern] of clients) {
    it(`include the one ${client} asks for`, () => {
      const accept = pattern.exec(read(file))?.[1];
      assert.ok(accept, `${file} no longer sets its Accept header the way this test reads it`);
      const assignment = script.split('\n').find((line) => line.endsWith(`_accept='accept: ${accept}'`));
      assert.ok(assignment, `start-metro.sh does not send "accept: ${accept}"`);
      const variable = assignment.slice(0, assignment.indexOf('='));
      assert.ok(script.includes(`-H "$${variable}" "http://localhost:$port/"`), `start-metro.sh never requests a manifest with ${variable}`);
    });
  }
});

describe('createManifestCacheProxy', () => {
  const seen = [];
  const upgraded = [];
  let manifestStatus = 200;
  let metro;
  let proxy;
  let proxyPort;

  before(async () => {
    metro = http.createServer((incoming, response) => {
      seen.push({ method: incoming.method, url: incoming.url, host: incoming.headers.host });

      if (incoming.url === '/' && incoming.headers['expo-platform']) {
        const body = JSON.stringify({ id: `manifest-${seen.length}`, launchAsset: { url: 'apps/omni/index.ts.bundle?platform=ios' } });
        response.writeHead(manifestStatus, { 'content-type': 'application/expo+json', 'content-length': Buffer.byteLength(body) });
        response.end(incoming.method === 'HEAD' ? undefined : body);

        return;
      }

      response.writeHead(200, { 'content-type': 'application/javascript' });
      response.write('chunk-1;');
      response.end('chunk-2;');
    });
    metro.on('upgrade', (incoming, socket) => {
      upgraded.push(socket);
      socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
      socket.on('data', (data) => socket.write(`echo:${data.toString('utf8')}`));
    });
    const metroPort = await listen(metro);

    ({ server: proxy } = createManifestCacheProxy({ host: '127.0.0.1', port: metroPort }));
    proxyPort = await listen(proxy);
  });

  // Keep-alive connections (the proxy's agent reuses its sockets to Metro) and tunnelled sockets would hold the run open.
  after(() => {
    for (const socket of upgraded) socket.destroy();
    proxy.closeAllConnections();
    metro.closeAllConnections();
    proxy.close();
    metro.close();
  });

  it('asks Metro for each kind of manifest once and answers again from the copy', async () => {
    seen.length = 0;
    const first = await request(proxyPort, { headers: manifestHeaders });
    const second = await request(proxyPort, { headers: manifestHeaders });
    assert.equal(first.status, 200);
    assert.equal(second.body, first.body);
    assert.equal(JSON.parse(second.body).launchAsset.url, 'apps/omni/index.ts.bundle?platform=ios');

    const head = await request(proxyPort, { method: 'HEAD', headers: manifestHeaders });
    await request(proxyPort, { method: 'HEAD', headers: manifestHeaders });
    assert.equal(head.status, 200);
    assert.equal(head.headers['content-type'], 'application/expo+json');
    assert.equal(head.body, '');

    assert.deepEqual(
      seen.map((entry) => entry.method),
      ['GET', 'HEAD']
    );
  });

  it('shares one Metro request between manifest requests that arrive together', async () => {
    seen.length = 0;
    const android = { ...manifestHeaders, 'expo-platform': 'android' };
    const answers = await Promise.all([request(proxyPort, { headers: android }), request(proxyPort, { headers: android }), request(proxyPort, { headers: android })]);
    assert.deepEqual(new Set(answers.map((answer) => answer.body)).size, 1);
    assert.equal(seen.length, 1);
  });

  it('does not keep an error answer', async () => {
    seen.length = 0;
    manifestStatus = 500;
    const headers = { ...manifestHeaders, 'expo-platform': 'web' };
    assert.equal((await request(proxyPort, { headers })).status, 500);
    manifestStatus = 200;
    assert.equal((await request(proxyPort, { headers })).status, 200);
    assert.equal(seen.length, 2);
  });

  it('answers the app’s bundle request from the bundle requested whole before', async () => {
    seen.length = 0;
    const warmed = await request(proxyPort, { path: manifestBundleUrl });
    const app = await request(proxyPort, { path: appBundleUrl, headers: { accept: 'multipart/mixed' } });
    assert.equal(warmed.body, 'chunk-1;chunk-2;');
    assert.equal(app.status, 200);
    assert.equal(app.body, warmed.body);
    assert.equal(app.headers['content-type'], 'application/javascript');
    assert.equal(app.headers['content-length'], String(app.body.length));
    assert.equal(seen.length, 1);
  });

  it('streams a bundle it has no copy of to the app, and does not keep that stream', async () => {
    seen.length = 0;
    const headers = { accept: 'multipart/mixed' };
    const path = '/apps/omni/lazy.bundle?platform=ios';
    assert.equal((await request(proxyPort, { path, headers })).body, 'chunk-1;chunk-2;');
    await request(proxyPort, { path, headers });
    assert.equal(seen.length, 2);
  });

  it('streams every other request through with its Host header', async () => {
    seen.length = 0;
    const asset = await request(proxyPort, { path: '/assets/logo.png?platform=ios', headers: { ...manifestHeaders, host: 'localhost:8081' } });
    await request(proxyPort, { path: '/assets/logo.png?platform=ios', headers: { host: 'localhost:8081' } });
    assert.equal(asset.body, 'chunk-1;chunk-2;');
    assert.equal(seen.length, 2);
    assert.equal(seen[0].host, 'localhost:8081');
  });

  it('tunnels WebSocket upgrades to Metro', async () => {
    const reply = await new Promise((resolve, reject) => {
      const socket = net.connect(proxyPort, '127.0.0.1', () => {
        socket.write('GET /hot HTTP/1.1\r\nHost: localhost:8081\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
      });

      let received = '';
      socket.on('data', (data) => {
        received += data.toString('utf8');

        if (received.includes('\r\n\r\n') && !received.includes('echo:')) socket.write('ping');

        if (received.includes('echo:ping')) {
          socket.end();
          resolve(received);
        }
      });
      socket.on('error', reject);
    });

    assert.match(reply, /^HTTP\/1\.1 101/);
    assert.match(reply, /echo:ping$/);
  });
});
