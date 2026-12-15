# CI secrets, variables and environments

Reference for the GitHub Actions workflows in `.github/workflows` (omni-plan §6.6, decision D14). Values never live in the repository. Build secrets (Firebase files, `gradle.properties`) are decoded to `$RUNNER_TEMP` and deleted in an `always()` step. Native signing credentials are not GitHub secrets at all: they stay on EAS. Store credentials are not here either, and neither is an App Store Connect API key for the mobile apps: GitHub Actions never reaches App Store Connect or the Play Console (see "Store uploads").

## What to configure

The checklist for the current workflows. Secret names are identical in every variant environment; the values are that app's own. The sections after this one explain each name.

### Outside GitHub

- [ ] Each app's EAS project holds its signing credentials (`pnpm credentials:android <v>`, `pnpm credentials:ios <v>`; see "Managing credentials"): the Android upload keystore, and the iOS distribution certificate and App Store provisioning profile, plus the `CheckInTimerWidget` extension profile for Responder and Unit. The keystore SHA-1 must match Play Console → App integrity → Upload key certificate. Check Unit first: legacy Unit signed its Android builds with a local keystore.
- [ ] Each EAS project has the update channels `production`, `staging` and `internal` (D18).

### GitHub settings

- [ ] Environments `responder`, `unit`, `ic`, `dispatch`, `bigboard`. Optionally restrict them to `master`, `hotfix` and `*-v*` tags (see the Environments table for the hotfix pull-request dry run).
- [ ] `ci-ok` is a required status check on `master`, with up-to-date branches or the merge queue.
- [x] Branch ruleset **Hotfix** on `refs/heads/hotfix` (created 2026-11-11, like **Master**): require a pull request with one approval, require the status checks `ci-ok` and `hotfix-ok` (GitHub Actions; not enforced when the branch is created), block deletion and force pushes. `hotfix-ok` fails when the pull request changes native code, so such a pull request cannot be merged.
- [ ] A `hotfix` branch, cut from the commit the store builds were made from (their `<variant>-v*` release tag, for example `git push origin 'unit-v8.40^{commit}:refs/heads/hotfix'`).

### Each variant environment

Required. Without these a release fails, or the app ships with the defaults (production US West API, empty keys, no Android push):

- [ ] `EXPO_TOKEN`: robot token with access to the app's EAS project. Builds download the signing credentials with it.
- [ ] `BASE_API_URL`, `LOGGING_KEY`, `APP_KEY`
- [ ] `SENTRY_DSN` (the app's own Sentry project), `COUNTLY_APP_KEY`, `COUNTLY_SERVER_URL`
- [ ] `IOS_APPLE_TEAM_ID`
- [ ] `GOOGLE_SERVICES_JSON_BASE64`

Optional. Without these the step is skipped or uses defaults:

- [ ] `GRADLE_PROPERTIES`: recommended. Copy the legacy value (Gradle memory settings).
- [ ] `GOOGLE_SERVICE_INFO_PLIST_BASE64`: the legacy apps shipped no iOS Firebase file.
- [ ] `SENTRY_AUTH_TOKEN`: source-map upload.
- [ ] `FIREBASE_SERVICE_ACCOUNT_JSON_BASE64` (or `FIREBASE_TOKEN`) and `FIREBASE_ANDROID_APP_ID`: send the APK to Firebase App Distribution testers. `pnpm setup:app-distribution` sets both for every app: it creates a service account `omni-app-distribution` with only the Firebase App Distribution Admin role in each app's Firebase project (`scripts/setup-app-distribution.mjs`, try `--dry-run` first).
- [ ] `RESGRID_RELEASE_NOTES_URL` repository variable and `RESGRID_RELEASE_PRODUCER_TOKEN` environment secret for private build receipts.
- [ ] `ELECTRON_FEED_ACCESS_KEY_ID`, `ELECTRON_FEED_SECRET_ACCESS_KEY`: Electron update feed (with the `ELECTRON_*` variables).
- [ ] Desktop signing:
  - Windows: `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD`, or Azure Trusted Signing with `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` and the variables `AZURE_TRUSTED_SIGNING_ENDPOINT`, `AZURE_TRUSTED_SIGNING_ACCOUNT`, `AZURE_TRUSTED_SIGNING_PROFILE` and `WIN_PUBLISHER_NAME`.
  - macOS: `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, and for notarization `APPLE_NOTARY_KEY_BASE64`, `APPLE_NOTARY_KEY_ID`, `APPLE_NOTARY_ISSUER_ID`.

### Organisation or repository level (optional)

- [ ] `DOCKER_USERNAME`, `DOCKER_PASSWORD`: Docker Hub. Without them images go to GHCR only.
- [ ] Variables:
  - Electron update feed: `ELECTRON_UPDATE_BASE_URL`, `ELECTRON_FEED_BUCKET`, `ELECTRON_FEED_ENDPOINT`, `ELECTRON_FEED_REGION`
  - `DESKTOP_REQUIRE_SIGNING`
  - `FIREBASE_TESTER_GROUPS`

### No longer used

No workflow reads these; delete them if they were created. Delete the `store-responder` … `store-bigboard` environments too, with everything in them:

- `ANDROID_KEYSTORE_BASE64`
- `CREDENTIALS_JSON_BASE64`
- `IOS_DIST_CERT_P12_BASE64`
- `IOS_DIST_CERT_PASSWORD`
- `IOS_ADHOC_PROFILE_BASE64`
- `IOS_ADHOC_WIDGET_PROFILE_BASE64`
- `FIREBASE_IOS_APP_ID`
- App Store Connect API key for the mobile builds: `IOS_P8_BASE64`, `IOS_ASC_KEY_ID`, `IOS_ASC_ISSUER_ID`
- Store publishing: `ASC_APP_ID`, `PLAY_SERVICE_ACCOUNT_JSON_BASE64`, `FACTORY_TOKEN`, `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET`, and the variables `FACTORY_URL`, `IOS_RELEASE_TYPE`, `PLAY_ROLLOUT_FRACTION`, `PLAY_TRACK`

There is no MMKV key secret: each device generates its own storage keys (plan D8).

## Environments

| Environment                                       | Used by                                                                                                               | Protection                                     |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `responder`, `unit`, `ic`, `dispatch`, `bigboard` | `release.yml` (fingerprint, web, android, ios, docker, electron, release), `ota.yml`, `nightly.yml` (dev builds) | Optional: restrict to `master`, `hotfix` and `*-v*` tags (`ota.yml` runs on `hotfix`). The hotfix pull-request dry run reads the environment without a deployment (`deployment: false`), but GitHub checks a pull-request run against `refs/pull/<n>/merge`, so a branch-restricted environment refuses it; allowing that ref lets any same-repository pull request's workflow read the environment's secrets |

Every variant environment uses the **same secret names**. Each job runs in `environment: <variant>`, so `secrets.EXPO_TOKEN` resolves to that app's token. Never add per-app prefixes in workflows. Repository- or organisation-level secrets (for example Docker Hub) apply wherever an environment does not override them.

## Variant environment secrets (`<variant>`)

### Build and client configuration

Every job that resolves a runtime version reads them. `IOS_APPLE_TEAM_ID` (`ios.appleTeamId`) and the two Firebase files are part of the **fingerprint**, so change them deliberately: a change forces native builds on the next release. The client values (`BASE_API_URL`, `LOGGING_KEY`, `APP_KEY`, `SENTRY_DSN`, `COUNTLY_*`) go into `extra.env`, which the fingerprint leaves out (see "Fingerprint inputs" below).

| Secret                                  | Purpose                                                                                       | Notes                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `EXPO_TOKEN`                            | EAS CLI auth (build, update, project lookup)                                                  | Robot token of the Expo account that owns the variant's EAS project    |
| `BASE_API_URL`                          | Resgrid API host baked into native and web builds                                             | https only. Docker overrides it at runtime                             |
| `LOGGING_KEY`                           | Client logging key                                                                            |                                                                        |
| `APP_KEY`                               | Client app key                                                                                |                                                                        |
| `SENTRY_DSN`                            | The variant's **own** Sentry project DSN                                                      | Legacy Dispatch and BigBoard reported to `unit`. Do not copy that over |
| `COUNTLY_APP_KEY`, `COUNTLY_SERVER_URL` | Analytics                                                                                     |                                                                        |
| `IOS_APPLE_TEAM_ID`                     | Apple team id (`ios.appleTeamId`, Live Activities)                                            |                                                                        |
| `GOOGLE_SERVICES_JSON_BASE64`           | Android `google-services.json`, base64                                                        | Decoded to `$RUNNER_TEMP/firebase`, passed as `GOOGLE_SERVICES_FILE`   |
| `GOOGLE_SERVICE_INFO_PLIST_BASE64`      | iOS `GoogleService-Info.plist`, base64                                                        | Passed as `IOS_GOOGLE_SERVICES_FILE`                                   |
| `SENTRY_AUTH_TOKEN`                     | Native source-map upload during builds, and `sentry-expo-upload-sourcemaps` after hotfix updates | Optional                                                               |

### Native signing: stored on EAS, nothing in GitHub

Every native build signs with the credentials stored on the variant's EAS project, as legacy Responder, IC, Dispatch and BigBoard did. No eas.json profile sets `credentialsSource`, and `eas build --local` downloads the Android upload keystore or the iOS distribution certificate and provisioning profiles with `EXPO_TOKEN`. There is no keystore, `credentials.json`, `.p12` or `.mobileprovision` secret. eas-cli cannot export stored credentials without prompting, so every artifact is its own EAS build: the Android job builds the AAB and then the sideload APK, and the iOS job builds only the App Store IPA (TestFlight, then the App Store). An ad-hoc IPA is a local build on a Mac: `pnpm ios:adhoc <variant>` (`scripts/build-ios-adhoc.mjs`).

CI holds no App Store Connect key. Where a variant's EAS project stores one, `eas build` uses it to register a new App ID (such as the Live Activity widget's) and sync its capabilities; App Store Connect rejects the capability requests of eas-cli before 27.3.0, which is why the workflows pin 27.3.0 or later. Without one, iOS builds use the stored certificate and profiles as they are and cannot repair them. When one expires or needs a capability the build cannot add, the iOS build stops with a credentials error: renew it on a Mac with `pnpm credentials:ios <v> --setup` (signed in to Apple there), then re-run the job.

That sync covers the extension only. With `--non-interactive`, eas-cli signs in with the stored key while it sets up the app target's provisioning profile, after it has already passed the app's own App ID, so CI never switches a capability on for the app itself (the log has no "Syncing capabilities" under the app target). The app keeps a profile that lacks the capability, and the archive fails with "Provisioning Profile … does not support the App Groups capability" (Unit's first build with Live Activities, release run 41770578534).

An API key can switch App Groups on for an App ID but cannot assign a group to it (the log says "Skipping capability identifier syncing"), so the profile it makes holds no group and the archive fails with "Provisioning profile … doesn't support the group.… App Group". Every App Group the build signs with is registered on the Apple team and assigned, once, to both the app's App ID and the widget's (`<bundle id>.CheckInTimerWidget`): store builds use `identity.ios.appGroup` (Responder `group.com.wavetech.resgrid.shared`, Unit `group.com.resgrid.unit.shared`), staging and development `group.<bundle id>`. Either run `pnpm credentials:ios <v> --setup` and sign in with an Apple ID when eas-cli asks (not an App Store Connect key: unset `EXPO_ASC_*`). That session switches the capabilities on for both App IDs, creates and assigns the group, and regenerates the profiles. Or do the same by hand in the developer portal: saving an App ID invalidates its profiles, and the next build regenerates them with the group. Then re-run the iOS job.

#### Managing credentials

One command per native emit opens `eas credentials` for an app, with the eas-cli version CI pins and the app's EAS project (`scripts/eas-credentials.mjs`). Each one prints the app's identity and the build profile to choose when eas-cli asks for one: every app's profiles share one `eas.json`, and that choice decides which app the credentials belong to.

| Command | Emit | Profile (production) |
|---|---|---|
| `pnpm credentials:android <v>` | Google Play AAB and sideload APK (one upload keystore) | `<v>-production` |
| `pnpm credentials:ios <v>` | App Store IPA (App Store provisioning, plus `CheckInTimerWidget` for Responder and Unit) | `<v>-production` |
| `pnpm credentials:ios-adhoc <v>` | Ad-hoc IPA (`pnpm ios:adhoc`; ad hoc provisioning for registered devices) | `<v>-internal` |

- Without options it opens eas-cli's interactive manager (view, add, replace, remove, download). `--setup` runs `eas credentials:configure-build` for exactly that profile instead: it keeps valid credentials and creates what is missing or expired, the step an interactive `eas build` runs.
- Production and internal builds share an app's bundle id and package. Staging and development builds have their own (`<id>.staging`, `<id>.development`) and so their own credentials: add `--env staging` or `--env development` (development iOS builds are ad hoc: `credentials:ios-adhoc`).
- Several apps run one after another: `pnpm credentials:ios responder unit --setup`.
- When eas-cli offers to generate a keystore for an app already on Google Play, upload that app's existing upload keystore instead.

| Secret              | Purpose                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| `GRADLE_PROPERTIES` | Contents of `~/.gradle/gradle.properties` (JVM args and the like). CI appends `org.gradle.workers.max=2` |

### Release distribution

| Secret                                                           | Purpose                                                                                                        |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `FIREBASE_SERVICE_ACCOUNT_JSON_BASE64`                           | Service account for Firebase App Distribution. Preferred over `FIREBASE_TOKEN` (deprecated CLI token)          |
| `FIREBASE_TOKEN`                                                 | Fallback CLI token                                                                                             |
| `FIREBASE_ANDROID_APP_ID`                                        | Firebase app id that receives the APK. iOS testers use TestFlight                                              |
| `RESGRID_RELEASE_PRODUCER_TOKEN` | Scoped CI receipt credential. `RESGRID_RELEASE_NOTES_URL` is the author API intake URL. |
| `DOCKER_USERNAME`, `DOCKER_PASSWORD`                             | Docker Hub push to `resgridllc/<variant>`. Without them CI pushes to GHCR only. Usually an organisation secret |
| `ELECTRON_FEED_ACCESS_KEY_ID`, `ELECTRON_FEED_SECRET_ACCESS_KEY` | Credentials for the S3-compatible bucket that hosts the Electron update feed                                   |

### Desktop signing (electron jobs)

| Secret                                                                     | Purpose                                                                                                                                                 |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`                                     | Windows Authenticode PFX (base64 or https URL) and its password. Ignored when Azure Trusted Signing is configured                                       |
| `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`                | Entra app for Azure Trusted Signing (with the `AZURE_TRUSTED_SIGNING_*` variables)                                                                      |
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`                                     | Developer ID Application certificate (`.p12`, base64) and password. When it is missing, macOS builds are unsigned (`CSC_IDENTITY_AUTO_DISCOVERY=false`) |
| `APPLE_NOTARY_KEY_BASE64`, `APPLE_NOTARY_KEY_ID`, `APPLE_NOTARY_ISSUER_ID` | App Store Connect API key used for notarization (`APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` for electron-builder)                          |

## Store uploads

GitHub Actions never writes to the App Store or Google Play and holds no store credentials (owner decision, omni-plan §15 #20). `release.yml` attaches the store packages (`<Prefix>-<version>-android.aab`, `-ios-appstore.ipa`, each with its CycloneDX SBOM `<package>.cdx.json`, and `SHA256SUMS`) to the app's GitHub release; the Software Factory (`int-RASF`) records each release as a version, and TestFlight and Google Play uploads are done by hand from there. The only distribution CI does itself is the sideload APK to Firebase App Distribution testers and the Electron update feed.

## Variables (repository or environment)

| Variable                                                                                                                 | Default                 | Purpose                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------ | ----------------------- | ----------------------------------------------------------------------------------------- |
| `ELECTRON_UPDATE_BASE_URL`                                                                                               | unset (auto-update off) | Feed root baked into desktop builds. apps/desktop appends `/updates/<variant>/<channel>/` |
| `ELECTRON_FEED_BUCKET`                                                                                                   | unset (upload skipped)  | Bucket that serves `ELECTRON_UPDATE_BASE_URL`. Files go to `updates/<variant>/<channel>/` |
| `ELECTRON_FEED_ENDPOINT`                                                                                                 | AWS                     | S3-compatible endpoint URL (R2, Spaces, MinIO …)                                          |
| `ELECTRON_FEED_REGION`                                                                                                   | `auto`                  | Region for the AWS CLI                                                                    |
| `DESKTOP_REQUIRE_SIGNING`                                                                                                | unset                   | Set to `1` to fail desktop builds that would ship unsigned                                |
| `AZURE_TRUSTED_SIGNING_ENDPOINT`, `AZURE_TRUSTED_SIGNING_ACCOUNT`, `AZURE_TRUSTED_SIGNING_PROFILE`, `WIN_PUBLISHER_NAME` | unset                   | Azure Trusted Signing for Windows (see `apps/desktop/packaging/builder-config.js`)        |
| `FIREBASE_TESTER_GROUPS`                                                                                                 | `testers`               | App Distribution groups                                                                   |

`GITHUB_TOKEN` is used as provided: read releases (fingerprint lookup), create releases (`contents: write` on the release job only) and push to GHCR (`packages: write` on the docker job only). **Never replace it with a PAT on the release step.** Tags created with `GITHUB_TOKEN` do not re-trigger `release.yml`. Tags created with a PAT would start a production release.

## How the pipeline uses them

- **Versions** come only from the `plan` job (`scripts/release-plan.mjs`, `RELEASE_RUN_NUMBER` = `release.yml` run number).
- **Native every run:** every `release.yml` run builds native binaries and publishes no EAS update (owner decision 2026-11-10, plan §15 #23). The `fingerprint` job resolves `expo-updates runtimeversion:resolve` for each platform with the variant's build environment and records it in the release's `fingerprints.json`; its summary says whether the runtime changed since the newest `<variant>-v*` release of the same channel. A platform built without a fingerprint (the job failed) is recorded with none, which the hotfix guard never matches.
- **eas.json profiles:** `scripts/ci/eas-profile.mjs release` picks `<v>-production` (AAB and App Store IPA) and `<v>-production-apk` on the production channel, `<v>-<channel>-store` and `<v>-<channel>-apk` on `internal` and `staging`, because the channel is baked into the binary. `scripts/generate-eas-json.mjs` emits all of them; a missing one is derived from the production profile (channel and `APP_ENV` replaced) in the runner checkout. It runs in **every** fingerprint-resolving job, because eas.json is a fingerprint source.
- **ota.yml** (EAS updates, critical and emergency fixes only) publishes on a push to `hotfix` (every variant, channel `production`; merging a pull request into `hotfix` is such a push) or a dispatch from `hotfix`; any other branch is refused. A pull request into `hotfix` from a branch of this repository publishes nothing and runs three jobs instead. `native` ("no native changes") resolves every variant's Android and iOS fingerprint in the pull request and in the hotfix branch (checked out and installed under `$RUNNER_TEMP`, outside the workspace, because autolinking searches every `node_modules` above a project), with the same environment and no secrets, and fails when any differs; its summary lists what changed (native packages added, removed or upgraded, native files and config plugins, app config keys). `check` then runs the guard below and a native `expo export` of every variant without the Expo token. `hotfix-ok` passes only when both did; it is the status check the `hotfix` ruleset requires. For each variant it finds the newest release on the channel whose `fingerprints.json` records binaries with the bundle's runtime and reuses that release's run number; with none, the variant is refused. Newer releases on the channel with another runtime are listed in the summary: they will not receive the update.

## Fingerprint inputs

The expo config embeds `version` / `buildNumber` (from `RELEASE_RUN_NUMBER`) and `extra.env`, which change on every run without changing native code. `apps/omni/fingerprint.config.js` skips them (`sourceSkips: ['ExpoConfigVersions', 'ExpoConfigExtraSection']`), so the fingerprint only moves when native inputs change and hotfix updates can apply. Without that file every release would get a new runtime and `ota.yml` would refuse every hotfix. Anything new that must force a native build belongs outside `extra`.

The config must never name the checkout path: `eas build --local` resolves the runtime again in its own build directory and fails on any difference, and the iOS binaries (macOS) must match the runtime the fingerprint and OTA jobs resolve (Ubuntu). Our config plugins are therefore referenced as `@resgrid/config-plugins/plugins/<file>`, never as absolute paths; `apps/omni/__tests__/app-config.test.ts` guards it.
