/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories run lazily, so they require modules inside. */
// Jest setup for the dashboard tests. Import it as the FIRST import of a test file: the mocks register before
// @resgrid/ui (gluestack, NativeWind) loads. Self-contained (mirrors status/__tests__/test-setup) because the dashboard
// also needs the drag grid's gesture detector and @resgrid/maps (MapLibre has no Jest renderer).
// RNTL registers its Jest matchers when it is imported (v14 has no extend-expect entry).
import '@testing-library/react-native';

import type { MapRoutingCapabilities } from '@resgrid/maps';

const mockGlobalWindow = globalThis as unknown as { window?: { screen?: object } };

if (mockGlobalWindow.window && !mockGlobalWindow.window.screen) {
  mockGlobalWindow.window.screen = {};
}

jest.mock('react-native-reanimated', () => require('../../../../../tooling/jest-preset/reanimated-mock'));

// Gestures never fire in Jest. The grid's detector renders its child: the root view it needs is the app's own
// (RootProviders), which these tests do not mount. Drag maths is covered by the pure grid tests and the store tests.
jest.mock('react-native-gesture-handler', () => ({
  ...jest.requireActual('react-native-gesture-handler'),
  GestureDetector: ({ children }: { children: unknown }) => children,
}));

jest.mock('@resgrid/maps', () => {
  const mockReact = require('react');
  const { Pressable, View, Text } = require('react-native');
  const context = { hasProvider: false, center: { latitude: 39.1, longitude: -119.7, zoomLevel: 9 }, style: { status: 'ready', isAvailable: true } };

  type MockLevel = { IndoorMapFloorId: string };

  // The camera's placement as JSON (`mock-camera`): what the widget asks the map to show and to stay within.
  // React 19 hands a function component its `ref` as a prop, so the widget's camera ref needs no forwardRef here.
  const MockCamera = ({ centerCoordinate, zoomLevel, bounds, maxBounds }: { centerCoordinate?: number[]; zoomLevel?: number; bounds?: object; maxBounds?: object }) =>
    mockReact.createElement(Text, { testID: 'mock-camera' }, JSON.stringify({ centerCoordinate: centerCoordinate ?? null, zoomLevel: zoomLevel ?? null, bounds: bounds ?? null, maxBounds: maxBounds ?? null }));

  // The widget's pin fit (`useFitBounds`): records each fit and reports it done.
  const mockFitPins = jest.fn(() => true);

  // The server's routing (`useMapRouting`); tests set `provider` to null for a server without directions.
  const routing: MapRoutingCapabilities = { provider: 'osrm', supportsTraffic: false, supportsIncidents: false, supportsVoice: false, navigationAvailable: false };

  return {
    __esModule: true,
    ...jest.requireActual('@resgrid/maps/lib/pixel-frame'),
    ...jest.requireActual('@resgrid/maps/lib/pin-ids'),
    ...jest.requireActual('@resgrid/maps/lib/poi'),
    computeBounds: jest.requireActual('@resgrid/maps/lib/camera').computeBounds,
    mockMapRouting: routing,
    useMapRouting: () => routing,
    // The drive as JSON (`mock-route-line-<id>`), and markers as plain views.
    RouteLine: ({ id, line }: { id: string; line: unknown }) => mockReact.createElement(Text, { testID: `mock-route-line-${id}` }, JSON.stringify(line)),
    MarkerView: ({ children, testID }: { children: unknown; testID?: string }) => mockReact.createElement(View, { testID }, children),
    isSafeMapUrl: jest.requireActual('@resgrid/maps/provider/url-safety').isSafeMapUrl,
    mockMapContext: context,
    useMapProviderContext: () => context,
    MapProvider: ({ children }: { children: unknown }) => mockReact.createElement(View, { testID: 'mock-map-provider' }, children),
    MapView: ({ children, testID }: { children: unknown; testID?: string }) => mockReact.createElement(View, { testID }, children),
    Camera: MockCamera,
    CustomMapRasterLayer: ({ layer, onRegionPress }: { layer: MockLevel; onRegionPress?: unknown }) =>
      mockReact.createElement(Text, { testID: `mock-custom-map-${layer.IndoorMapFloorId}` }, onRegionPress ? 'pressable' : 'static'),
    // A floor, with one pressable per room (`mock-zone-<id>`) when the widget takes taps.
    IndoorMapFloorLayer: ({ floor, showZoneLabels, onZonePress }: { floor: MockLevel & { Zones?: { IndoorMapZoneId: string }[] }; showZoneLabels?: boolean; onZonePress?: (id: string) => void }) =>
      mockReact.createElement(
        mockReact.Fragment,
        null,
        mockReact.createElement(Text, { testID: `mock-indoor-floor-${floor.IndoorMapFloorId}` }, showZoneLabels === false ? 'no-labels' : 'labels'),
        onZonePress
          ? (floor.Zones ?? []).map((zone) => mockReact.createElement(Pressable, { key: zone.IndoorMapZoneId, testID: `mock-zone-${zone.IndoorMapZoneId}`, onPress: () => onZonePress(zone.IndoorMapZoneId) }))
          : null
      ),
    MapPins: ({ pins }: { pins: { Id: string }[] }) => mockReact.createElement(Text, { testID: 'mock-map-pins' }, pins.map((pin) => pin.Id).join(',')),
    GeoJsonMapLayer: ({ id, showLabels }: { id: string; showLabels?: boolean }) => mockReact.createElement(Text, { testID: `mock-${id}` }, showLabels ? 'labels' : 'no-labels'),
    OfflineDepartmentLayers: ({ idPrefix }: { idPrefix?: string }) => mockReact.createElement(View, { testID: `mock-${idPrefix}` }),
    useMapCapabilities: () => ({ layers: true, customIndoor: false, navigationInApp: false }),
    mockFitPins,
    useFitBounds: () => mockFitPins,
  };
});

jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));

jest.mock('react-native-safe-area-context', () => {
  const mockReact = require('react');
  const mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };
  const mockFrame = { x: 0, y: 0, width: 375, height: 667 };

  return {
    SafeAreaView: ({ children, ...props }: { children?: unknown }) => mockReact.createElement(require('react-native').View, props, children),
    SafeAreaProvider: ({ children }: { children?: unknown }) => children,
    useSafeAreaInsets: jest.fn(() => mockInsets),
    useSafeAreaFrame: jest.fn(() => mockFrame),
    initialWindowMetrics: { insets: mockInsets, frame: mockFrame },
  };
});

jest.mock('nativewind', () => ({
  __esModule: true,
  styled: jest.fn((Component: unknown) => Component),
  vars: jest.fn((v: unknown) => v),
  useColorScheme: jest.fn(() => ({ colorScheme: 'light', setColorScheme: jest.fn(), toggleColorScheme: jest.fn() })),
}));

jest.mock('react-native-webview', () => {
  const mockReact = require('react');
  const { View } = require('react-native');
  const MockWebView = (props: Record<string, unknown>) => mockReact.createElement(View, { testID: 'native-webview', ...props });

  return { __esModule: true, default: MockWebView, WebView: MockWebView };
});

jest.mock('expo-image', () => {
  const mockReact = require('react');
  const { View } = require('react-native');

  return { Image: (props: Record<string, unknown>) => mockReact.createElement(View, { ...props, testID: props.testID ?? 'expo-image' }) };
});

jest.mock('@shopify/flash-list', () => {
  const { FlatList } = require('react-native');

  return { FlashList: FlatList };
});

jest.mock('expo-router', () => {
  const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: jest.fn(() => true) };

  return {
    useIsFocused: jest.fn(() => true),
    router: mockRouter,
    useRouter: () => mockRouter,
    useLocalSearchParams: jest.fn(() => ({})),
    useFocusEffect: jest.fn(),
  };
});

jest.mock('expo-navigation-bar', () => ({ setVisibilityAsync: jest.fn(() => Promise.resolve()) }));

jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => jest.fn()), fetch: jest.fn(() => Promise.resolve({ isConnected: true, isInternetReachable: true })) },
  useNetInfo: jest.fn(() => ({ isConnected: true, isInternetReachable: true })),
}));

// Translations: keys come back verbatim (interpolation values appended) so tests assert on keys, not English text.
jest.mock('@resgrid/i18n', () => {
  const mockT = (key: string, options?: Record<string, unknown>) => {
    if (options && typeof options.defaultValue === 'string' && !key.includes('.')) return options.defaultValue;
    const values = options ? Object.entries(options).filter(([name]) => name !== 'defaultValue') : [];

    return values.length > 0 ? `${key}:${values.map(([, value]) => String(value)).join(',')}` : key;
  };

  return {
    useTranslation: () => ({ t: mockT, i18n: { language: 'en', exists: () => true } }),
    translate: mockT,
  };
});
