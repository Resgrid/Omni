// Jest preset for packages and screens that render React Native components (jest-expo).
const path = require('path');
const expoPreset = require('jest-expo/jest-preset');
const { moduleNameMapper, repoRoot } = require('./module-map');

module.exports = {
  preset: 'jest-expo',
  // react-native-mmkv 4 loads its Nitro native module on import, so packages that reach @resgrid/offline's native
  // backend use the offline package's in-memory fake (packages with their own mapping keep it).
  moduleNameMapper: { '^react-native-mmkv$': path.join(repoRoot, 'packages/offline/src/__tests__/fakes/mmkv.ts'), ...moduleNameMapper },
  // Packages resolved through their `react-native` export condition can ship `.mjs` (lucide-react-native 1.x);
  // jest-expo only transforms .js/.ts, so run .mjs through the same Babel setup. Jest merges this with the preset's map.
  transform: { '\\.mjs$': expoPreset.transform['\\.[jt]sx?$'] },
  setupFilesAfterEnv: [path.join(__dirname, 'setup-react-native.js')],
  testMatch: ['**/__tests__/**/*.test.[jt]s?(x)', '**/*.test.[jt]s?(x)'],
  // sanitize-html 2.19 (CommonJS) requires htmlparser2 12, which is ESM-only, as are its dom*/entities dependencies; Jest
  // cannot require() ES modules on Node 22, so they go through Babel like the React Native packages.
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@sentry/react-native|native-base|react-native-svg|@gluestack-ui|nativewind|react-native-css|lucide-react-native|@shopify/flash-list|@livekit|livekit-client|@notifee|@novu|@legendapp|zustand|htmlparser2|domhandler|domutils|domelementtype|dom-serializer|entities))',
  ],
  clearMocks: true,
};
