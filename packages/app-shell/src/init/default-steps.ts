import type { ApiCachePolicy } from '@resgrid/api';
import {
  clientHeaders,
  enforceAppAccess,
  expoDeviceLabels,
  FeatureFlagKeys,
  featureFlagsStore,
  getActiveDepartmentId,
  getBaseApiUrl,
  getFeatureFlagStatus,
  initAuth,
  isAccessTokenExpired,
  isFeatureEnabled,
  loadSessionGates,
  onStepUpVerified,
  registerSharedSessionRealtimeControls,
  registerSignOutHook,
  requestStepUp,
  stepUpRequirementOf,
  useAuthStore,
} from '@resgrid/auth';
import { getActiveVariant, type VariantManifest } from '@resgrid/config';
import { analyticsService, getAppVersionInfo, getEnv, initSentry, logger, setSentryUser } from '@resgrid/core';
import { configureData, refreshDataWorkingSet } from '@resgrid/data';
import { getCurrentLanguage, initI18n, isSupportedLanguage, LEGACY_LANGUAGE_STORAGE_KEY, loadLanguage } from '@resgrid/i18n';
import { configureLocation, getLocationTransmissionStatus, getRecentLocation, type LocationSettings } from '@resgrid/location';
import {
  configureNotifications,
  ensureLocalNotificationsCancelled,
  getPushRegistrationStatus,
  NATIVE_PUSH_PENDING_SIGN_OUTS_KEY,
  NATIVE_PUSH_REGISTRATION_KEY,
  NATIVE_PUSH_STALE_REGISTRATIONS_KEY,
  pushNotificationService,
  type WebPushFirebaseConfig,
} from '@resgrid/notifications';
import { apiCacheTtlFromManifest, CONTRACT_KEYS, defaultResetRegistry, initOffline, type OfflineRuntime, readLegacyString, type ResetReason, WipeIncompleteError, wipeScopeCompletely } from '@resgrid/offline';
import { configureRealtime, teardownRealtime, useRealtimeStore } from '@resgrid/realtime';
import { configureVoice, initializeVoice, registerVoiceResets } from '@resgrid/voice';
import * as WebBrowser from 'expo-web-browser';

import { registerNavigationWithSentry } from '../deep-links/navigation';
import { translateShell } from '../i18n';
import { resolveNotificationRoute } from '../routes/notification-routes';
import { loadActiveSession, resetActiveSession, useActiveSessionStore } from '../runtime/active-session';
import { createApiCacheBridge } from '../runtime/api-cache-bridge';
import { getOrCreateDeviceUuid, isThemeMode, readStoredBoolean } from '../runtime/preferences';
import { getShellRuntime, requireApiContext, requireOfflineRuntime, setShellRuntime } from '../runtime/runtime-holder';
import { getActiveUnitId, getNotificationsSession, getSessionScope, getSessionUserId, isSessionSignedIn } from '../runtime/session';
import type { AppShellConfig } from '../runtime/shell-config';
import { getShellState, resetShellSessionState, setShellState } from '../runtime/shell-state';
import { registerAppUpdateSteps } from '../updates/update-steps';
import type { AppInit, InitStep } from './create-app-init';
import { endConfigRecovery, loadDepartmentConfig, recoverDepartmentConfig, resetDepartmentConfigForTests, scheduleConfigRecovery, watchForegroundForConfig } from './department-config';
import { createCallKeepSetupConfig, createVoiceForegroundService, isCallKitRestrictedRegion } from './voice-session';

/**
 * The longest startup waits for the chosen language's strings (a web chunk on a slow network). The load carries on
 * after it and the strings apply when they land; English shows meanwhile rather than a held loading screen.
 */
export const LANGUAGE_LOAD_BUDGET_MS = 4_000;

/** Push setup (listeners, launch tap replay, channels) gets this long; it is optional and never holds up the app. */
export const PUSH_INIT_TIMEOUT_MS = 10_000;

/** The language load started by `startup.i18n`, awaited (within its budget) once storage says which language is wanted. */
let pendingLanguageLoad: Promise<boolean> | null = null;

const settleWithin = async (task: Promise<unknown>, budgetMs: number): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    await Promise.race([task.catch(() => undefined), new Promise<void>((resolve) => (timer = setTimeout(resolve, budgetMs)))]);
  } finally {
    clearTimeout(timer);
  }
};

/** Legacy device-preference keys (Responder `lib/storage`), read as MMKV booleans. */
export const REALTIME_GEOLOCATION_KEY = 'REALTIME_GEOLOCATION_ENABLED';
export const BACKGROUND_GEOLOCATION_KEY = 'BACKGROUND_GEOLOCATION_ENABLED';

const webPushConfigFromDepartment = (): WebPushFirebaseConfig | null => {
  const config = getShellState().departmentConfig;

  if (!config?.WebPushApiKey || !config.WebPushProjectId || !config.WebPushMessagingSenderId || !config.WebPushAppId || !config.WebPushVapidKey) {
    return null;
  }

  return {
    apiKey: config.WebPushApiKey,
    authDomain: config.WebPushAuthDomain,
    projectId: config.WebPushProjectId,
    messagingSenderId: config.WebPushMessagingSenderId,
    appId: config.WebPushAppId,
    vapidKey: config.WebPushVapidKey,
  };
};

/** Endpoints cached for at least this long hold reference data (statuses, priorities, types); shorter ones hold live data. */
const LONG_CACHE_MIN_DEFAULT_TTL_MS = 15 * 60 * 1000;

/**
 * Per-variant cache TTL policy: Unit and IC keep reference data far longer than the others. Live data (active calls,
 * weather alerts, map pins) keeps its endpoint's own TTL in every app, or a screen would show hours-old calls as current.
 */
export const cachePolicyFor = (manifest: Pick<VariantManifest, 'offline'>): ApiCachePolicy => {
  const variantTtl = apiCacheTtlFromManifest(manifest.offline);

  return { ttlMs: (_path, defaultTtl) => (manifest.offline.cacheTtl === 'long' && defaultTtl >= LONG_CACHE_MIN_DEFAULT_TTL_MS ? Math.max(defaultTtl, variantTtl) : defaultTtl) };
};

// ---------------------------------------------------------------------------------------------------------------
// Startup phase

/**
 * Reconnect sequence (plan §8.4): refresh auth → pull deltas → drain the outbox → resume realtime. Then push: a
 * registration that waited for the network (or for a previous session's push sign-out, which it runs first) tries
 * again now, not only at the next return to the foreground.
 */
async function runReconnect(runtime: OfflineRuntime): Promise<void> {
  try {
    await runtime.sync.onReconnect();
  } catch (error) {
    logger.warn({ message: 'Reconnect sequence failed', context: { error } });
  }

  if (!isSessionSignedIn()) {
    return;
  }

  try {
    await pushNotificationService.registerForPushNotifications({ requestPermission: false });
  } catch (error) {
    logger.warn({ message: 'Push registration after reconnect failed', context: { error } });
  }
}

function wireOfflineStatus(runtime: OfflineRuntime): void {
  const update = (): void => {
    const online = runtime.connectivity?.isOnline() ?? true;
    const { counts } = runtime.outbox.getSnapshot();
    // A write waiting for confirmation can only be confirmed online, so offline it is not yet the user's to act on.
    const changesNeedingAttention = counts.dead + (online ? counts.awaitingConfirmation : 0);
    setShellState({ isOffline: !online, unsentChanges: counts.unsent, changesNeedingAttention });
  };

  update();
  runtime.outbox.subscribe(update);
  let wasOffline = !(runtime.connectivity?.isOnline() ?? true);
  runtime.connectivity?.subscribe((online) => {
    update();

    if (online && wasOffline && isSessionSignedIn()) {
      void runReconnect(runtime);
    }

    wasOffline = !online;
  });
}

/** The signed-in user (opaque id only) for error reporting and analytics; null on sign-out. */
const setTelemetryUser = (userId: string | null): void => {
  setSentryUser(userId);
  analyticsService.identifyUser(userId);
};

/** A position older than this is not sent as where the device is. */
const DEVICE_LOCATION_MAX_AGE_MS = 2 * 60_000;

/** While the watcher runs, it reports after 10 m of movement: a parked unit's last fix stays its position for longer. */
const WATCHED_LOCATION_MAX_AGE_MS = 15 * 60_000;

/** The device's own position for the member's statuses, notes, check-ins and route stops; null when it is not known. */
const deviceLocation = (): ReturnType<typeof getRecentLocation> => getRecentLocation({ maxAgeMs: getLocationTransmissionStatus().watcherActive ? WATCHED_LOCATION_MAX_AGE_MS : DEVICE_LOCATION_MAX_AGE_MS });

/** Sign-in changes, and the unit the device is on: a unit's position is only sent once one is selected. */
const subscribeTrackedSession = (listener: () => void): (() => void) => {
  const stopAuth = useAuthStore.subscribe(listener);

  const stopUnit = useActiveSessionStore.subscribe((state, previous) => {
    if (state.activeUnitId !== previous.activeUnitId) listener();
  });

  return () => {
    stopAuth();
    stopUnit();
  };
};

let registrationDisposers: (() => void)[] | null = null;

/**
 * The notifications teardown removes data: the ended session's scheduled local notifications. Each cancel only logs its
 * failure, so the teardown checks what is still scheduled and fails when one is left: the wipe then stays pending.
 *
 * A forced sign-out (the server refused to refresh the session) of a device this run had registered leaves a
 * notification saying so, after the teardown dismissed the delivered ones: it can happen with the phone in a pocket,
 * and the member would otherwise not know the app is signed out. A wipe a killed sign-out left, run at the next launch,
 * finds nothing registered and shows none.
 */
async function clearNotificationsForWipe(reason: ResetReason): Promise<void> {
  const signedOutNotice = reason === 'auth-rejected' && getPushRegistrationStatus().registeredAt !== null;

  await pushNotificationService.clearLocalState();

  if (signedOutNotice) {
    const appName = getActiveVariant().identity.name;

    await pushNotificationService.showSignedOutNotice({ title: translateShell('shell.signed_out_notice_title', { appName }), body: translateShell('shell.signed_out_notice_body', { appName }) });
  }

  await ensureLocalNotificationsCancelled();
}

/** Wipe/teardown hooks: run on every sign-out, department switch and server switch (the offline wiper drives them). */
function registerTeardowns(): void {
  if (registrationDisposers) {
    return;
  }

  registrationDisposers = [
    // Sockets are torn down while the outgoing tokens are still valid (teardowns run first in the wipe).
    defaultResetRegistry.registerTeardown('realtime', () => teardownRealtime()),
    registerVoiceResets(defaultResetRegistry),
    // Takes this device's push token off the server AS the ending session, before any server switch writes the new URL
    // (switchServer signs out first, then changes the server).
    registerSignOutHook(({ accessToken }) => pushNotificationService.unregisterAtSignOut(accessToken)),
    defaultResetRegistry.registerTeardown('notifications', clearNotificationsForWipe, { removesData: true }),
    defaultResetRegistry.registerStoreReset('app-shell.session', () => {
      endConfigRecovery();
      resetShellSessionState();
    }),
    defaultResetRegistry.registerStoreReset('app-shell.active-session', () => resetActiveSession()),
  ];
  registerSharedSessionRealtimeControls({ stop: () => useRealtimeStore.getState().disconnectAll(), resume: () => useRealtimeStore.getState().connectAll() });
}

export function createStartupSteps(config: AppShellConfig): InitStep[] {
  const manifest = config.variant;

  return [
    {
      id: 'startup.sentry',
      optional: true,
      run: () => {
        // configureAppShell already initialised Sentry before the first render; this is idempotent.
        initSentry();
        registerNavigationWithSentry();
      },
    },
    {
      id: 'startup.analytics',
      optional: true,
      // Countly (skipped without COUNTLY_APP_KEY / COUNTLY_SERVER_URL). Not awaited: analytics never holds up startup, and
      // views, the app-loaded mark and the user id that arrive first are sent once it is up.
      run: () => {
        void analyticsService.initializeWithEnv();
      },
    },
    {
      id: 'startup.i18n',
      run: () => {
        // configureAppShell already initialised translations before the first render (device language); this keeps the
        // step order explicit and idempotent. Only English is bundled: the device language's strings start loading now,
        // while storage opens, and startup.preferences waits for whichever language storage says is wanted.
        initI18n({ variantResources: config.i18nResources });
        pendingLanguageLoad = loadLanguage(getCurrentLanguage());
      },
    },
    {
      id: 'startup.offline',
      run: async () => {
        if (!getShellRuntime().offline) {
          // Every native instance is encrypted with a device key from SecureStore; the manifest's storage.carryOver
          // decides which legacy files survive the upgrade (plan D8).
          const runtime = await initOffline({
            manifest,
            getScope: getSessionScope,
            logger,
            storageManager: { signOut: () => useAuthStore.getState().logout(undefined, 'logout') },
          });

          setShellRuntime({ offline: runtime });
          wireOfflineStatus(runtime);
        }

        // A wipe a killed sign-out left must have removed everything before preferences, the session or any persisted
        // store is read. Until it has, startup stops here, and each retry of this step runs the wipe again.
        if (!(await requireOfflineRuntime().completePendingWipe())) {
          throw new WipeIncompleteError();
        }
      },
    },
    {
      id: 'startup.preferences',
      run: async () => {
        const main = requireOfflineRuntime().storage.main;
        const language = readLegacyString(main, LEGACY_LANGUAGE_STORAGE_KEY);

        if (language && isSupportedLanguage(language) && language !== getCurrentLanguage()) {
          initI18n({ language, variantResources: config.i18nResources });
          pendingLanguageLoad = loadLanguage(language);
        }

        // The first screens show in the member's language, but a slow or failed load never holds up startup.
        if (pendingLanguageLoad) await settleWithin(pendingLanguageLoad, LANGUAGE_LOAD_BUDGET_MS);

        const theme = readLegacyString(main, CONTRACT_KEYS.selectedTheme);
        setShellState({ themeMode: isThemeMode(theme) ? theme : 'system', onboardingRequired: readStoredBoolean(main, CONTRACT_KEYS.isFirstTime) !== false });
        loadActiveSession();
      },
    },
    {
      id: 'startup.auth',
      run: async () => {
        if (getShellRuntime().auth) {
          return;
        }

        const offline = requireOfflineRuntime();
        const env = getEnv();

        const auth = await initAuth({
          storage: offline.storage,
          defaultServerUrl: env.BASE_API_URL,
          services: { wipeScope: (reason) => wipeScopeCompletely(offline.wiper, reason), apiCache: offline.apiCache },
          logger,
          setTelemetryUser,
          isMobileApp: env.IS_MOBILE_APP,
          deviceLabels: () => {
            const base = expoDeviceLabels();

            return { ...base, appVersion: getAppVersionInfo()?.version ?? base.appVersion };
          },
          apiCache: createApiCacheBridge(offline.apiCache),
          cachePolicy: cachePolicyFor(manifest),
        });

        setShellRuntime({ auth });
      },
    },
    {
      id: 'startup.packages',
      run: async () => {
        const offline = requireOfflineRuntime();
        const auth = getShellRuntime().auth;

        if (!auth) {
          throw new Error('Auth is not initialized.');
        }

        const main = offline.storage.main;

        await configureData({
          manifest,
          api: auth.context,
          getSession: getSessionScope,
          outbox: offline.outbox,
          getLocation: deviceLocation,
          storage: main,
          sync: offline.sync,
          logger,
          // The department step-up (round 10 A5): held writes (acknowledgments) open the in-app sheet and wait for it.
          stepUp: { requirementOf: stepUpRequirementOf, request: requestStepUp, onVerified: onStepUpVerified },
          isFlagOff: (key) => getFeatureFlagStatus(featureFlagsStore.getState(), key) === 'disabled',
        });

        configureRealtime({
          getAccessToken: () => useAuthStore.getState().accessToken,
          refreshAccessToken: () => useAuthStore.getState().refreshAccessToken(),
          isAccessTokenExpired: () => isAccessTokenExpired(),
          getEventingUrl: () => getShellState().departmentConfig?.EventingUrl || null,
          getDepartmentId: () => getActiveDepartmentId(),
          connectivity: offline.connectivity,
          isRealtimeGeolocationEnabled: () => readStoredBoolean(main, REALTIME_GEOLOCATION_KEY) ?? null,
          isChatEnabled: () => isFeatureEnabled(FeatureFlagKeys.ChatSystem),
        });

        configureNotifications({
          getSession: getNotificationsSession,
          isSignedIn: isSessionSignedIn,
          getActiveUnitId,
          getApiContext: requireApiContext,
          getBaseApiUrl,
          getDeviceUuid: () => getOrCreateDeviceUuid(main),
          getRequestHeaders: () => clientHeaders(),
          getAccessToken: () => useAuthStore.getState().accessToken,
          storage: main,
          resolveRoute: (target) => resolveNotificationRoute(target),
          getWebPushConfig: webPushConfigFromDepartment,
        });

        const defaultLocationSettings = (): LocationSettings => ({
          realtimeGeolocation: readStoredBoolean(main, REALTIME_GEOLOCATION_KEY) ?? manifest.capabilities.location.geoHubDefault,
          backgroundGeolocation: readStoredBoolean(main, BACKGROUND_GEOLOCATION_KEY) ?? false,
        });

        configureLocation({
          manifest,
          getOutbox: () => offline.outbox,
          isSignedIn: isSessionSignedIn,
          getSession: () => {
            const userId = getSessionUserId();

            return userId ? { userId } : null;
          },
          getActiveUnitId,
          getSettings: config.options?.getLocationSettings ?? defaultLocationSettings,
          getServerConfig: () => getShellState().departmentConfig,
          subscribeSession: subscribeTrackedSession,
          getApiContext: requireApiContext,
          logger,
        });

        // The background session for voice channels and audio streams: the Android foreground service, connectivity (a drop
        // rejoins as soon as the network is back or changes) and no CallKit where the App Store forbids it.
        configureVoice({
          getApiContext: () => getShellRuntime().auth?.context ?? null,
          storage: main,
          sounds: config.options?.voiceSounds,
          foregroundService: createVoiceForegroundService(manifest),
          connectivity: offline.connectivity,
          restrictCallKit: isCallKitRestrictedRegion(),
        });

        registerTeardowns();
        offline.sync.setReconnectSequence({
          refreshAuth: async () => {
            if (useAuthStore.getState().refreshToken && !(await useAuthStore.getState().refreshAccessToken())) {
              throw new Error('Token refresh failed');
            }
          },
          pullDeltas: () => refreshDataWorkingSet(manifest),
          drainOutbox: () => offline.outbox.drain(),
          resumeRealtime: async () => {
            // A sign-in that lost the network before the config arrived has no EventingUrl to connect to yet.
            await recoverDepartmentConfig();
            await useRealtimeStore.getState().connectAll();
          },
        });
        watchForegroundForConfig();
      },
    },
    {
      id: 'startup.push',
      // Its own optional step with a short timeout: a push setup that fails or hangs (permissions, notifee, a browser
      // without push) leaves the app usable without notifications instead of failing startup and retrying it.
      optional: true,
      timeoutMs: PUSH_INIT_TIMEOUT_MS,
      // Wires listeners first, replays a launch tap (deep links wait for the router and the session), then channels.
      run: () => pushNotificationService.initialize(),
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// Session phase (signed in)

/**
 * The session's data pull (the working set), started by `session.working-set` and not awaited: the drain and the
 * shift-start hydration chain after it in the background, so realtime, voice and push arm at once and every screen
 * works from the persisted stores while the pull runs. Never rejects.
 */
let workingSetPull: Promise<void> = Promise.resolve();

/** Sends the session's queued writes in the background; a failure leaves them for the outbox's next trigger. */
async function drainInBackground(outbox: OfflineRuntime['outbox']): Promise<void> {
  try {
    await outbox.drain();
  } catch (error) {
    logger.warn({ message: 'Outbox drain after sign-in failed', context: { error } });
  }
}

export function createSessionSteps(config: AppShellConfig): InitStep[] {
  const manifest = config.variant;

  return [
    {
      id: 'session.gates',
      run: async () => {
        // Rights first, then flags + terminology + data protection (loadSessionGates); department config alongside.
        const [gates] = await Promise.all([loadSessionGates(), loadDepartmentConfig()]);

        if (gates.appAccess === 'denied') {
          await enforceAppAccess(() => setShellState({ accessDeniedNotice: true }));

          return 'stop';
        }

        // The app is usable without it; it is fetched again until it is there.
        scheduleConfigRecovery();

        return undefined;
      },
    },
    {
      id: 'session.outbox',
      optional: true,
      // The outbox counted its writes when storage opened, before this session existed (the department comes with the
      // rights the gates just loaded): count them again so the sync chip, the attention toast and Pending sync show this
      // user's queued, refused and unconfirmed changes from the start.
      run: async () => {
        await requireOfflineRuntime().outbox.refresh();
      },
    },
    {
      id: 'session.working-set',
      optional: true,
      // Started, not awaited: a pull of the whole working set takes seconds on a slow link, and nothing after it needs
      // its answers (screens read the persisted stores and refetch for themselves).
      run: () => {
        workingSetPull = (async () => {
          try {
            await refreshDataWorkingSet(manifest);
          } catch (error) {
            logger.warn({ message: 'Working set refresh failed', context: { error } });
          }
        })();
      },
    },
    {
      id: 'session.outbox-drain',
      optional: true,
      // Writes this user queued before the launch (or before signing out) reached the outbox's snapshot only with the
      // recount above, so none of its triggers is set to send them while the connection stays up. Sent after the working
      // set, as on a reconnect (plan §8.4), without holding up the shell; offline, the reconnect trigger sends them.
      run: () => {
        const offline = requireOfflineRuntime();

        if (offline.connectivity?.isOnline() ?? true) {
          void workingSetPull.then(() => drainInBackground(offline.outbox));
        }
      },
    },
    {
      id: 'session.realtime',
      optional: true,
      // Hubs connect together and independently (allSettled inside connectAll).
      run: () => useRealtimeStore.getState().connectAll(),
    },
    {
      id: 'session.hydration',
      optional: true,
      run: () => {
        const sync = requireOfflineRuntime().sync;

        // Shift-start hydration (map packs, bundles) reports its own progress; it never holds up the shell. After the
        // working set, whose fresh stores it then skips, rather than alongside it fetching the same lists twice.
        void workingSetPull.then(() => sync.hydrate()).catch((error: unknown) => logger.warn({ message: 'Hydration failed', context: { error } }));
      },
    },
    {
      id: 'session.voice',
      optional: true,
      enabled: () => manifest.capabilities.voice.ptt,
      // CallKeep is set up for every variant with voice.callKeep (the voice package skips it otherwise).
      run: () => initializeVoice({ callKeep: config.options?.callKeep ?? createCallKeepSetupConfig(manifest) }),
    },
    {
      id: 'session.push',
      optional: true,
      // Arms the registration hook (SessionServices): it registers now and again on resume or a unit/department change.
      run: () => setShellState({ pushRegistrationArmed: true }),
    },
  ];
}

let defaultStepsRegistered = false;

/** Registers the default steps once (configureAppShell). Per-variant steps are added with `registerInitStep`. */
export function registerDefaultInitSteps(startup: AppInit, session: AppInit, config: AppShellConfig): void {
  if (defaultStepsRegistered) {
    return;
  }

  defaultStepsRegistered = true;
  // Before startup.offline, whose first act can be a wipe a killed sign-out left: a push registration that sign-out has
  // not taken off yet (with the ended session's token) must outlive every wipe until the server confirms it is gone. The
  // registration slots too: the notifications teardown empties them, except an entry whose sign-out record storage
  // refused, which they then hold until the record is stored or the server confirms the removal.
  defaultResetRegistry.registerPreservedKeys([NATIVE_PUSH_PENDING_SIGN_OUTS_KEY, NATIVE_PUSH_REGISTRATION_KEY, NATIVE_PUSH_STALE_REGISTRATIONS_KEY]);
  createStartupSteps(config).forEach((step) => startup.register(step));
  createSessionSteps(config).forEach((step) => session.register(step));
  // A wipe a killed sign-out left runs as storage opens, before startup registers its device teardowns (push, local
  // notifications) and late caches (offline map packs); each caught up as it registered. Ready means startup registered
  // everything (variant steps included, wherever they sit) and nobody can sign in before it: the wipe is done.
  startup.subscribe((status) => {
    if (status.state === 'ready') {
      void getShellRuntime()
        .offline?.settlePendingWipe()
        .catch(() => logger.warn({ message: 'The pending wipe could not be settled; the next launch runs it again' }));
    }
  });
  // In-app OTA updates: the launch report and foreground checks after Sentry, a background check after the bootstrap.
  registerAppUpdateSteps(startup, session);

  try {
    // Completes a web SSO popup that loaded the app (expo-auth-session); a no-op everywhere else.
    WebBrowser.maybeCompleteAuthSession();
  } catch {
    // Not available on this platform.
  }
}

/** Test helper. Not for app code. */
export function resetDefaultStepsForTests(): void {
  defaultStepsRegistered = false;
  registrationDisposers?.forEach((dispose) => dispose());
  registrationDisposers = null;
  resetDepartmentConfigForTests();
}
