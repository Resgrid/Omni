#!/usr/bin/env bash
# Starts Metro for APP_VARIANT in the background (dev-client e2e in nightly.yml and app-platforms.yml) and waits until it
# serves, then requests the manifest and the platform bundle once so the first app launch waits for neither. Fails when
# Metro reports a bundle build error.
#
# Metro listens on :8082 behind scripts/ci/metro-manifest-cache.mjs on :8081, which the apps and flows use. Every
# manifest request makes Expo CLI hash the project for the fingerprint runtime version, which on a loaded runner takes
# longer than the 10 seconds the iOS dev launcher waits; the proxy answers the dev launchers from the copy requested here.
# It keeps the bundle requested here too: Metro prepares it again for every request, and an app gives up after 60 seconds.
#
# Usage: bash scripts/ci/start-metro.sh <android|ios> [log-file]
set -euo pipefail
platform="${1:?platform (android|ios) required}"
log="${2:-${RUNNER_TEMP:-/tmp}/metro.log}"
: "${APP_VARIANT:?APP_VARIANT is required}"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
port=8081
metro_port=8082

cd "$repo/apps/omni"
CI=1 EXPO_NO_DOTENV=1 nohup npx expo start --dev-client --port "$metro_port" > "$log" 2>&1 &
echo "Metro PID $! (log: $log)"
nohup node "$repo/scripts/ci/metro-manifest-cache.mjs" --port "$port" --target "$metro_port" >> "$log" 2>&1 &
echo "Manifest and bundle cache PID $! on :$port"

for _ in $(seq 1 120); do
  if curl -sf "http://localhost:$port/status" | grep -q 'packager-status:running'; then break; fi
  sleep 2
done
curl -sf "http://localhost:$port/status" | grep -q 'packager-status:running' || { echo "::error::Metro did not start"; tail -n 50 "$log"; exit 1; }

# The headers both dev launchers send (expo-dev-launcher's manifest parsers): the copy is kept per method and per these
# values, and Forwarded makes Metro answer with URLs relative to the address the app used. iOS asks with HEAD first.
# Then expo-updates, which loads the app for the launcher, asks again with its own Accept (its manifest is multipart).
# That copy is needed too: without it Metro hashes the project while the app starts, and the app gives up after 60 s.
launcher_accept='accept: application/expo+json,application/json'
updates_accept='accept: multipart/mixed,application/expo+json,application/json'
manifest_headers=(-H "expo-platform: ${platform}" -H "forwarded: host=\"localhost:${port}\";proto=http" -H "x-forwarded-host: localhost:${port}" -H 'x-forwarded-proto: http')
started=$SECONDS
manifest="$(curl -sf --max-time 300 "${manifest_headers[@]}" -H "$launcher_accept" "http://localhost:$port/" || true)"
if [ -n "$manifest" ]; then echo "Manifest built in $((SECONDS - started)) s (a dev client waits 10 s; it now gets this copy)."; fi
curl -sf --max-time 300 -o /dev/null -I "${manifest_headers[@]}" -H "$launcher_accept" "http://localhost:$port/" || echo "::warning::Metro did not answer the manifest HEAD request; the app will ask Metro itself."
curl -sf --max-time 300 -o /dev/null "${manifest_headers[@]}" -H "$updates_accept" "http://localhost:$port/" || echo "::warning::Metro did not answer the expo-updates manifest request; the app will ask Metro itself."

# Pre-warm exactly the bundle the dev client loads: the manifest's launchAsset URL, relative to the server root (the
# monorepo root: apps/omni/index.ts.bundle). Its query (Hermes transform, the variant's router root) keys Metro's cache,
# so a hand-built URL either 404s (/index.bundle resolves at the repo root) or warms a different bundle. The proxy keeps
# this answer and gives it to the app, so ask for the whole bundle (no `accept: multipart/mixed`, which is not kept).
# An answer that is not JSON says why on stderr (the CI log) and leaves the URL empty: the warning below follows.
bundle_url="$(printf '%s' "$manifest" | PORT="$port" node -e 'const input = require("node:fs").readFileSync(0, "utf8"); try { const url = JSON.parse(input).launchAsset?.url; if (url) process.stdout.write(new URL(url, `http://localhost:${process.env.PORT}/`).href); } catch (error) { if (input) console.error(`Metro manifest is not JSON: ${error.message}`); }')"
if [ -z "$bundle_url" ]; then
  echo "::warning::Metro returned no ${platform} manifest; the app will build its bundle on first open."
  exit 0
fi

body="$(mktemp)"
status="$(curl -s -o "$body" -w '%{http_code}' --max-time 900 "$bundle_url" || true)"
case "$status" in
  200) echo "Bundle pre-warmed: ${bundle_url%%\?*}" ;;
  000) echo "::warning::Bundle pre-warm timed out or lost its connection; the app will build its bundle on first open." ;;
  *)
    # Metro answers a build error (unresolved import, syntax error) with its JSON error: the app would get the same.
    echo "::error::Metro could not build the ${platform} bundle (HTTP ${status})."
    head -c 4000 "$body"
    echo
    exit 1
    ;;
esac
