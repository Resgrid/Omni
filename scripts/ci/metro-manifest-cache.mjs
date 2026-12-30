#!/usr/bin/env node
// Development-client e2e only (start-metro.sh): a pass-through proxy in front of Metro that answers the dev client's
// manifest and bundle requests from a copy. Expo CLI builds every manifest afresh, and part of that is the runtime version: with
// `runtimeVersion: { policy: 'fingerprint' }` each request spawns `expo-updates runtimeversion:resolve`, which hashes
// the whole project. On a loaded CI machine that takes longer than the 10 seconds the iOS dev launcher waits for a
// manifest (EXDevLauncherDefaultRequestTimeout), so every launch fails with "The request timed out". Metro never
// reloads in CI (CI=1), so the manifest cannot change while the proxy runs; start-metro.sh requests it once up front.
//
// The same goes for the JavaScript bundle. Metro prepares all of it again for every request, also when nothing changed:
// that took 17 and 33 seconds on a loaded runner, and an iOS app that receives nothing for 60 seconds gives up and stays
// on its splash screen. The bundle start-metro.sh requests up front is kept, and the app's request is answered from it.
//
// Copied are GET and HEAD of `/` with an `expo-platform` header (the dev launchers' manifest requests) and bundles
// requested whole. An app asks for its bundle with `Accept: multipart/mixed` (build progress, then the bundle): it gets
// the copy when there is one, which React Native reads as a normal download, and Metro's own stream when there is none.
// Every other request (assets, logs, symbolication) and every WebSocket upgrade (HMR, the dev-tools socket) goes
// through unchanged, Host header included, so Metro builds the same URLs it would without the proxy.
//
// Usage: node scripts/ci/metro-manifest-cache.mjs --port 8081 --target 8082
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseArgs, requireArg } from './lib.mjs';

// Hop-by-hop headers describe one connection, not the response, so a stored copy must not carry them.
const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade']);

const headerValue = (value) => (Array.isArray(value) ? value.join(',') : (value ?? ''));

/** The copy a manifest request is answered from, or null for any other request. */
export function manifestCacheKey(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const platform = headerValue(request.headers['expo-platform']);

  if (!platform) return null;
  const { pathname } = new URL(request.url ?? '/', 'http://localhost');

  if (pathname !== '/') return null;

  // Accept picks the response format and Forwarded the URLs in it (relative when the client named its authority).
  return [request.method, platform, headerValue(request.headers.accept), headerValue(request.headers.forwarded)].join('\n');
}

/** The copy a bundle request is answered from, or null for any other request. */
export function bundleCacheKey(request) {
  if (request.method !== 'GET') return null;
  const { pathname, searchParams } = new URL(request.url ?? '/', 'http://localhost');

  if (!pathname.endsWith('.bundle')) return null;

  // Compared decoded and sorted: the manifest writes the router root as `.%2Fvariants`, the app asks for `./variants`.
  searchParams.sort();

  return [request.method, pathname, searchParams.toString()].join('\n');
}

const wantsProgress = (request) => headerValue(request.headers.accept).includes('multipart/mixed');

function storableHeaders(headers, bodyLength, method) {
  const kept = Object.fromEntries(Object.entries(headers).filter(([name]) => !HOP_BY_HOP.has(name.toLowerCase())));

  // A HEAD answer keeps the length the GET body would have.
  return method === 'HEAD' ? kept : { ...kept, 'content-length': String(bodyLength) };
}

/** Sends `request` to Metro and resolves with the whole answer. */
function fetchWhole(target, request) {
  return new Promise((resolve, reject) => {
    const upstream = http.request({ host: target.host, port: target.port, method: request.method, path: request.url, headers: request.headers }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const body = Buffer.concat(chunks);
        resolve({ statusCode: response.statusCode ?? 502, headers: storableHeaders(response.headers, body.length, request.method), body });
      });
      response.on('error', reject);
    });

    upstream.on('error', reject);
    upstream.end();
  });
}

function streamThrough(target, request, response) {
  const upstream = http.request({ host: target.host, port: target.port, method: request.method, path: request.url, headers: request.headers }, (answer) => {
    response.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.pipe(response);
  });

  upstream.on('error', (error) => {
    if (response.headersSent) {
      response.destroy(error);

      return;
    }

    response.writeHead(502, { 'content-type': 'text/plain' });
    response.end(`Metro is not reachable: ${error.message}`);
  });
  request.pipe(upstream);
}

function tunnelUpgrade(target, request, socket, head) {
  const upstream = net.connect(target.port, target.host, () => {
    const lines = [`${request.method} ${request.url} HTTP/${request.httpVersion}`];

    for (let i = 0; i < request.rawHeaders.length; i += 2) lines.push(`${request.rawHeaders[i]}: ${request.rawHeaders[i + 1]}`);
    upstream.write(`${lines.join('\r\n')}\r\n\r\n`);

    if (head.length > 0) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });

  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
}

/**
 * A server that proxies to Metro at `target` ({ host, port }) and keeps the first successful answer to each kind of
 * manifest request and each bundle requested whole. Concurrent requests for an answer not yet stored share one request
 * to Metro.
 */
export function createManifestCacheProxy(target) {
  const copies = new Map();
  const pending = new Map();

  const copyOf = (key, request) => {
    const stored = copies.get(key);

    if (stored) return Promise.resolve(stored);
    const inFlight = pending.get(key);

    if (inFlight) return inFlight;

    const answer = fetchWhole(target, request)
      .then((result) => {
        // An error answer (a config Metro could not read, a build error) is not kept: it is asked for again next time.
        if (result.statusCode === 200) copies.set(key, result);

        return result;
      })
      .finally(() => pending.delete(key));

    pending.set(key, answer);

    return answer;
  };

  const server = http.createServer((request, response) => {
    const bundleKey = bundleCacheKey(request);
    const key = bundleKey ?? manifestCacheKey(request);

    if (!key || (bundleKey && wantsProgress(request) && !copies.has(bundleKey))) {
      streamThrough(target, request, response);

      return;
    }

    // These requests have no body; drain them so the connection can be reused.
    request.resume();
    copyOf(key, request).then(
      (result) => {
        response.writeHead(result.statusCode, result.headers);
        response.end(request.method === 'HEAD' ? undefined : result.body);
      },
      (error) => {
        response.writeHead(502, { 'content-type': 'text/plain' });
        response.end(`Metro is not reachable: ${error.message}`);
      }
    );
  });

  server.on('upgrade', (request, socket, head) => tunnelUpgrade(target, request, socket, head));

  return { server, copies };
}

function main() {
  const args = parseArgs();
  const port = Number(requireArg(args, 'port'));
  const targetPort = Number(requireArg(args, 'target'));

  if (!Number.isInteger(port) || !Number.isInteger(targetPort) || port === targetPort) throw new Error(`--port and --target must be two different port numbers (${port}, ${targetPort})`);
  const { server } = createManifestCacheProxy({ host: 'localhost', port: targetPort });
  server.listen(port, () => console.log(`Manifest and bundle cache on :${port} in front of Metro on :${targetPort}`));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
