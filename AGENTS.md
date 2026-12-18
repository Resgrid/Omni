# Resgrid Omni — Agent Guide

Canonical instructions for every coding agent in this repository (Claude Code reads it through `CLAUDE.md`; Codex, OpenCode, Cursor and others read it directly). Keep it short and true; detail lives in `docs/` and `.claude/skills/`.

## What this repo is

Resgrid Omni is **one Expo (prebuild/CNG) React Native codebase that builds the five Resgrid client apps** — Responder, Unit, IC, Dispatch, BigBoard — each for **iOS, Android, web (Docker) and Electron (Windows, macOS, Linux)**. It replaces five forked repos (`../Responder`, `../Unit`, `../IC`, `../Dispatch`, `../BigBoard`) whose common code drifted.

- **Status (2026-11-02): Phases 0–5 code complete (all five apps' modules, routes and tests; the MapLibre follow-ons checked against Core's committed RG-T152 work); device verification, store releases and the open items are tracked in `docs/implementation-status.md`. Owner decisions are recorded in plan §15.** The plan is `docs/architecture/omni-plan.md`. Read the relevant section before building anything; when code and plan disagree, the code wins and the plan gets updated in the same change.
- Related plans (in `../int-Coordination/docs/architecture`): `maplibre-mapping-routing-navigation-plan.md` (maps, offline maps, Unit navigation), `offline-first-architecture.md`, `mobile-feature-exposure.md` (which app gets which module), `identifier-allocation-registry.md` (server ids, settings, migrations).

## Stack

Expo SDK 58 · React Native 0.88 (New Architecture, Hermes) · React 19.3 · TypeScript (strict) · expo-router 58 · zustand + react-native-mmkv · axios · gluestack-ui v5 + NativeWind 5 RC + Tailwind 4 (CSS config) · lucide-react-native · react-hook-form + zod · i18next (10 languages) · @microsoft/signalr · Novu + expo-notifications + notifee · LiveKit · MapLibre (`@maplibre/maplibre-react-native`, `maplibre-gl`) · Sentry · Countly · Jest 30 + jest-expo + @testing-library/react-native 14 · Electron 45 · pnpm workspaces.

## Layout (target — see plan §5.1)

```
apps/omni/                 the one Expo project; variants/<v>/{variant.json, variant.ts, app/, assets/}
apps/desktop/              Electron shell (packages each variant's web export)
packages/<name>/           @resgrid/{config,core,models,api,offline,auth,data,realtime,notifications,
                           location,voice,maps,navigation,i18n,ui,app-shell,features,config-plugins}
tooling/                   eslint-config, tsconfig, jest-preset
docs/                      architecture/, build/, subsystems/
```

**Layering (enforced by dependency-cruiser):** `config, models` → `core, i18n` → `api, offline` → `auth, realtime, notifications, location, voice, maps` → `data` → `ui` (depends only on core/i18n/config) → `features, navigation` → `app-shell` → `apps/*`. Import only downward. `api` never imports stores or UI (auth/token is injected). Stores in `data` never import components, routes, hooks, features, i18n or React Native UI APIs (`Alert`, `Linking`).

## How the five apps differ

Never fork code per app. In order of preference: **capability** (`useCapability()` from the variant manifest) → **form factor** (`useFormFactor()`) → **platform file at a leaf** (`.web.tsx` only for renderers/platform APIs) → **variant-only screen** (only each app's home and signature modules). Per-app facts live only in `apps/omni/variants/<v>/variant.json` (read at build time by `@resgrid/config-plugins` and at runtime through `variant.ts`, validated by the zod schema in `@resgrid/config`). Use the `omni-variants` skill for any change that applies to some apps but not others.

**One fix, every app.** A fix, addition, update or removal made for one app is made for all five, in the lowest shared layer that owns it — never in a variant folder, a route file or one app's translation namespace. Logic, storage, API, device and platform behaviour, validation, errors and offline handling are always shared; only the UX an app is built around may differ (Responder centres on the member, Unit on the unit, IC on command, Dispatch on the desk, BigBoard on the wall), and only through the manifest, `nav.ts`, the home and signature-module screens, form factor and listed wording overrides. Before finishing any change:

- Fix the pattern, not the instance: search `packages/` and `apps/omni/` for the same code shape; when it recurs, fix the primitive or helper (`@resgrid/ui`, a `data` store, a `features/<module>/lib` function), remove the per-screen workarounds and add a test or source rule that keeps it fixed.
- Check every app that routes the module (`grep -rl "@resgrid/features/<module>" apps/omni/variants/*/app`) and the sibling screens other apps use for the same job; say in the summary which apps the change affects.
- Strings live in `common`. An app namespace may share a key with `common` only as a deliberate override listed with its reason in `packages/i18n/review/variant-overrides.json`.
- Files that several `apps/omni/variants/<v>/` folders have stay identical apart from the app id; change all five or move the code into a package.

Tests enforce the last two and the horizontal `ScrollView` rule. Details, layer table and checklist: `omni-shared-first` skill.

**Never change without a migration and an upgrade test:** bundle ids/packages (Responder's `wtdt.resgrid.andriod` typo is permanent), EAS project ids, URL and SSO schemes, associated domains, App Group, **MMKV ids and persisted store names** (encryption keys are per device, plan D8), Electron appIds/protocols, Docker image names, legacy runtime env names, Novu subscriber formats, push `Source`, client ids.

## Conventions

- TypeScript strict; no `any`; `import type` for types; `@resgrid/*` package imports (no deep relative paths across packages).
- Conditional rendering with ternaries, not `&&`.
- Files and folders kebab-case; components PascalCase; hooks `use-*.ts` exporting `useX`; stores `use-x-store` style hooks. v4 models mirror Core names (PascalCase fields) exactly.
- Every user-visible string through `t()`; all 10 language files in key parity (`resgrid-i18n` skill). Department-renameable words via `useTerm()`.
- UI from `@resgrid/ui` (gluestack primitives) and NativeWind classes; lucide icons used directly (named imports from `lucide-react-native` only — `apps/omni/babel/lucide-icon-imports.js` turns them into one module per icon). No React Native `Modal` (use `NativeModal`/overlay primitives). No new UI libraries without a plan change.
- Web/Electron-safe styling: merge style arrays with `StyleSheet.flatten()`, never pass `style` to lucide icons (wrap in a `View`), avoid `gap` in `StyleSheet` styles.
- Data: zustand stores → `@resgrid/api` endpoint functions → cached endpoints; persisted stores for anything needed offline. No React Query. Writes in an app's offline scope go through the outbox (`omni-offline-first` skill); local SQLite data always has a retention rule.
- Notifications use the modern sound set only (no classic sounds, no toggle).
- Dates: UTC on the wire; parse `*Utc` fields with the shared parser (some arrive without "Z"); department-local only for display/wall-clock input.
- Status logic by **BaseType**, never by status id or text.
- Never call map/routing/geocoding providers from the app; go through the Resgrid server (`resgrid-maps` skill).
- Prettier: single quotes, es5 trailing commas, printWidth 220. ESLint must pass with zero warnings in touched files.
- Anti-slop (Oxlint rules in `.oxlintrc.json`): code you write or change adds no finding. `pnpm lint:anti-slop` fails when a file has more findings than `tooling/oxlint/anti-slop-baseline.json` records; it runs in the pre-commit hook, `check-all`, CI, and in Claude Code after every edit (`.claude/settings.json`). Fix the code, not the check: parse unknown input at the I/O boundary (zod) and pass named domain types, put a `// SAFETY: <checked invariant>` comment before a type assertion you cannot avoid, and run `pnpm exec oxlint --fix <file>` for `require-readable-spacing`. Older findings in code you touch may stay. After removing findings, run `pnpm lint:anti-slop --prune` and keep the lowered baseline in the change. Never raise the baseline, run `--rebaseline`, turn a rule off or add an ignore to pass (owner only). A repo-wide failure in a file you did not touch is another session's work in progress: report it, don't fix it.
- No experimental or beta platform features (owner decision, SDK 58 upgrade): no `experiments.*` in the app config, no `EXPO_UNSTABLE_*` flags, no `unstable_*`/`experimental_*` APIs or options. Sole exception: EAS `extra.eas.build.experimental.ios.appExtensions`, the only way EAS gives the Live Activity widget its credentials. NativeWind stays on the 5.0 RC until 5.0 ships.

## Security and privacy

- Never log or send to Sentry/analytics: passwords, tokens, login responses, usernames, protected (ADP) values. Sanitize errors.
- Server HTML only through `HtmlRenderer` + `sanitizeHtmlContent()`; `sanitize-html` stays pinned at an exact version (`2.18.1`; its htmlparser2 12 chain is ESM-only, so the React Native Jest preset transforms it). No `originWhitelist={['*']}`, no iframe `allow-same-origin` for server HTML.
- Log out only when the token endpoint rejects a refresh (400/401); never on network errors or 5xx.
- Server URLs: https only (http only to localhost in development).
- Gate UI on the rights DTO, module access endpoints and feature flags (unknown flags = disabled). Details: `resgrid-auth-security` skill.

## Testing

- Every module ships with Jest tests; CI runs Jest, type-check, lint, anti-slop, translation parity, dependency rules, API contract tests and per-variant route contract tests on every PR. `pnpm check-all` runs all of it locally (`--quick` skips the web exports and Playwright).
- **Run `pnpm check-all` (the full run, about 4 minutes) after any work that changes files, and fix what fails before you finish**, so the PR's CI passes. In Claude Code a Stop hook (`scripts/ci/check-all-hook.mjs`) runs it when your turn changed the checkout and hands any failure back to you; a complete passing run is recorded, so the hook skips a checkout you already checked. Other agents run it themselves.
- `jest.mock()` factories may only reference variables prefixed `mock`. Mocks of the auth store need `getState()`. Keep route files (`variants/*/app/**`) free of tests and logic — test the screens in `@resgrid/features`.
- RNTL 14: `render`, `renderHook`, `fireEvent`, `act`, `rerender` and `unmount` are async — always `await` them (`react-native-testing` skill, v14 reference).
- After dependency bumps, suspect stale `node_modules`/Metro cache first.
- Variant-affecting changes: review the `expo config` snapshot diff for every variant.

## Resgrid essentials (details in skills)

- Core v4 API: `/api/v4/{Controller}/{Action}`, PascalCase JSON, envelope with string `Status` — **`not_found` comes back as HTTP 200**. All server changes are additive (old store builds stay in the field). Wire typos stay (`GetMayLayers`, `GetAllCallPriorites`, `ImgagesCount`). → `resgrid-v4-api`
- SignalR events are id-only pings: refetch bypassing caches; re-invoke hub `Connect` methods after every reconnect. Push codes: first letter drives priority — anything starting with `C` is a critical call alert. → `resgrid-realtime-push`
- Domain vocabulary (departments, units, statuses, calls, incident command, records, shifts…) → `resgrid-domain`.
- `router.push` before the root layout mounts is silently dropped — use `routerPushWithRetry`. Android keyboard mode stays `resize`; a text field must never sit under the soft keyboard — scrolling forms and notes use `KeyboardAwareScrollView`, chat composers `BottomAnchoredKeyboardView`, and `CustomBottomSheet`/`Modal` handle it themselves (`docs/subsystems/keyboard.md`).

## Skills (`.claude/skills/`, mirrored to `.agents/skills/` by `node scripts/sync-agent-skills.mjs`)

Resgrid/Omni: `omni-shared-first`, `omni-variants`, `omni-offline-first`, `omni-porting-from-legacy`, `omni-platform-builds`, `resgrid-domain`, `resgrid-v4-api`, `resgrid-realtime-push`, `resgrid-auth-security`, `resgrid-i18n`, `resgrid-maps`.
Third-party (vetted; provenance in each `SOURCE.md`): `expo-upgrade`, `eas-app-stores`, `eas-update`, `expo-router`, `expo-module`, `expo-animation`, `react-native-best-practices`, `react-native-testing`, `nativewind-preview-to-rc`, `install-anti-slop` (installs and updates the vendored Oxlint rules in `tooling/oxlint/anti-slop`; using them is the anti-slop bullet under Conventions).

Precedence when guidance conflicts: this file and the Omni/Resgrid skills win over third-party skills. Specifically — UI is gluestack + NativeWind (not `@expo/ui` or native-UI-first advice); networking is axios + zustand stores (ignore "avoid axios"); upgrades use `expo-upgrade` (CNG — there are no committed native folders); expo-router guidance written for iOS must also work on web and Electron; never publish an EAS update or submit to a store without the owner asking (EAS updates are for emergency fixes only and CI publishes them only from the `hotfix` branch, `ota.yml`).

## Working in this repo

- **Source control:** agents may commit to local branches (message `RO-Txxx Summary`; leave the ticket number out if none was given). **Never push** — the owner reviews every change before it is pushed. Never rewrite or revert commits or files you did not make.
- Several agent sessions may run at once in the same checkout: touch only the files your task needs.
- Legacy repos are frozen to critical fixes once Omni Phase 1 starts; a critical fix in a legacy repo is mirrored in Omni the same day (`omni-porting-from-legacy` skill).
- Server work belongs in `../Core` (agents never commit there either) and is coordinated through `../int-Coordination` plans and the identifier registry.
- Prefer generic, configurable behaviour over customer-specific code.
