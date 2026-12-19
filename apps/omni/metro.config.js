// Metro for the one Omni Expo project (omni-plan §6.2). Expo auto-configures workspace resolution
// (SDK 52+); this file adds the per-variant cache, web stubs for native-only modules, NativeWind and the dev server's
// proxy to Resgrid servers (metro/dev-api-proxy.js).
const path = require('path');
const { FileStore } = require('metro-cache');
const { getSentryExpoConfig } = require('@sentry/react-native/metro');
const { withNativewind } = require('nativewind/metro');

const { withDevApiProxy } = require('./metro/dev-api-proxy');
const { syncMapLibreWorker } = require('./metro/maplibre-worker');
const { pinTransformWorkerAddons } = require('./metro/pin-native-addons');

const projectRoot = __dirname;
const variant = process.env.APP_VARIANT || 'unit';

// The transform workers are threads in this process, and Node unloads a native addon when the last thread using it ends,
// while the addon's own thread pool still runs; holding a reference here keeps @tailwindcss/oxide and lightningcss
// mapped (metro/pin-native-addons.js: the 0xC0000005 crash at the end of `expo export`).
pinTransformWorkerAddons(projectRoot);

const config = getSentryExpoConfig(projectRoot, { isCSSEnabled: true });

// The expo-router root and EXPO_PUBLIC_* values are inlined at transform time, so each variant keeps
// its own transform cache; switching APP_VARIANT can never serve another app's bundle.
config.cacheStores = [new FileStore({ root: path.join(projectRoot, '.metro-cache', variant) })];

// zustand's ESM build uses import.meta.env, which Metro's web output does not support.
const zustandCjsRoot = path.dirname(require.resolve('zustand/package.json'));
const zustandSubpathMap = {
  zustand: 'index.js',
  'zustand/vanilla': 'vanilla.js',
  'zustand/traditional': 'traditional.js',
  'zustand/middleware': 'middleware.js',
  'zustand/shallow': 'shallow.js',
  'zustand/context': 'context.js',
  'zustand/middleware/immer': 'middleware/immer.js',
};

const webModuleStubs = {
  'react-native-ble-manager': path.resolve(projectRoot, 'stubs/react-native-ble-manager.web.ts'),
  '@livekit/react-native': path.resolve(projectRoot, 'stubs/livekit-react-native.web.ts'),
  '@livekit/react-native-webrtc': path.resolve(projectRoot, 'stubs/livekit-react-native-webrtc.web.ts'),
  'countly-sdk-react-native-bridge': path.resolve(projectRoot, 'stubs/countly-sdk.web.ts'),
  'countly-sdk-react-native-bridge/CountlyConfig': path.resolve(projectRoot, 'stubs/countly-config.web.ts'),
};

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web') {
    if (Object.prototype.hasOwnProperty.call(zustandSubpathMap, moduleName)) {
      return { type: 'sourceFile', filePath: path.join(zustandCjsRoot, zustandSubpathMap[moduleName]) };
    }
    if (Object.prototype.hasOwnProperty.call(webModuleStubs, moduleName)) {
      return { type: 'sourceFile', filePath: webModuleStubs[moduleName] };
    }
  }
  return defaultResolveRequest ? defaultResolveRequest(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
};

// expo-sqlite's web build loads a WebAssembly module (durable storage on web, omni-plan §8.2).
config.resolver.assetExts = [...config.resolver.assetExts, 'wasm'];

// The Electron shell is a separate package and must never be bundled into the app.
config.resolver.blockList = [/apps[\\/]desktop[\\/].*/];

// maplibre-gl's web worker is a separate module Metro does not bundle: copy it into public/ before expo start serves, or
// expo export copies, that folder (map-worker.web.ts points maplibre-gl at it).
syncMapLibreWorker(projectRoot);

// Web development builds reach Resgrid servers through the dev server, which no server's CORS allowlist has to name.
module.exports = withDevApiProxy(withNativewind(config, { inlineRem: 16 }));
