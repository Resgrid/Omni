#!/usr/bin/env bash
# Maestro e2e inside reactivecircus/android-emulator-runner (app-platforms.yml, nightly.yml). The runner executes its
# `script` one line per shell, so the steps live here. Metro must already be serving on :8081 (the workflow starts it).
#
# Env: APP_VARIANT, APK_PATH, [APP_ENV=development], [MAESTRO_OUTPUT]
set -euo pipefail
: "${APP_VARIANT:?APP_VARIANT is required}"
: "${APK_PATH:?APK_PATH is required}"
out="${MAESTRO_OUTPUT:-apps/omni/e2e/maestro-output/${APP_VARIANT}-android}"

adb wait-for-device
timeout 300 bash -c 'until [ "$(adb shell getprop sys.boot_completed 2> /dev/null | tr -d "\r")" = "1" ]; do sleep 2; done'

# The apps hide the navigation bar (FocusAwareStatusBar); a fresh device answers that with a "Viewing full screen"
# notice over the app until someone taps Got it. Confirmed up front, as the local QA run does (e2e/qa-regression.ts).
adb shell settings put secure immersive_mode_confirmations confirmed
# A loaded runner makes the emulator's own processes miss deadlines, and their "isn't responding" dialog then covers
# whatever the flow checks. Hidden as test harnesses do: an app that crashes still fails the flow (it is gone). Android
# still shows some (the Pixel Launcher's), so the flows also tap Wait on any left (maestro/shared/await-screen.yaml).
adb shell settings put global hide_error_dialogs 1

# -g grants runtime permissions (notifications, location) so system dialogs do not cover the app.
adb install -r -g "$APK_PATH"
adb reverse tcp:8081 tcp:8081

run_flows() {
  node apps/omni/e2e/maestro/run-maestro.mjs --variant "$APP_VARIANT" --platform android --app-env "${APP_ENV:-development}" --dev-client-url http://localhost:8081 --output "$out"
}

log="$(mktemp)"
started="$(mktemp)"
trap 'rm -f "$log" "$started"' EXIT

# Whether adb lost the emulator during the last run. Maestro's console can print only "Unknown error"; its own log names
# it. Only logs written since that run started count, so an earlier drop never excuses a later failure of the app.
went_offline() {
  grep -q 'device offline' "$log" && return 0
  [ -d "$HOME/.maestro/tests" ] || return 1
  [ -n "$(find "$HOME/.maestro/tests" -type f -newer "$started" -exec grep -l 'device offline' {} +)" ]
}

# A new adb server and connection: one that dropped tends to drop again (both runs of one CI job did, seconds apart).
reconnect() {
  adb kill-server || true
  adb start-server
  timeout 120 adb wait-for-device
  adb reverse tcp:8081 tcp:8081
}

# adb sometimes loses the emulator mid-run ("device offline"), which says nothing about the app: run the flows again on
# the same device, three times in all. Any other failure stands.
attempts=3
for ((attempt = 1; attempt <= attempts; attempt++)); do
  touch "$started"
  if run_flows 2>&1 | tee "$log"; then
    exit 0
  fi
  if ! went_offline; then
    exit 1
  fi
  if ((attempt < attempts)); then
    echo "::warning::The emulator went offline during Maestro run ${attempt} of ${attempts}; reconnecting adb and running the flows again."
    reconnect
  fi
done

echo "::error::The emulator went offline during all ${attempts} Maestro runs: an emulator problem, not a failed check of the app. Re-run the job."
exit 1
