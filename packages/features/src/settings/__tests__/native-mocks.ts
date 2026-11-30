// Stand-ins for the packages whose native modules have no Jest implementation (voice: BLE/LiveKit; notifications: notifee),
// plus a realtime store and location transmitter the location section can drive.
import type { ExactAlarmAccessView, PushRegistrationStatus } from '@resgrid/notifications';
import { create } from 'zustand';

export const mockVoiceStore = create(() => ({
  availableDevices: [] as { id: string; name: string | null; isConnected: boolean }[],
  isScanning: false,
  bluetoothState: 'poweredOn',
  preferredDevice: null as { id: string; name: string } | null,
  connectedDevice: null as { id: string } | null,
  availableAudioDevices: [
    { id: 'default-mic', name: 'Default Microphone', type: 'microphone', isAvailable: true },
    { id: 'default-speaker', name: 'Default Speaker', type: 'speaker', isAvailable: true },
  ],
  selectedAudioDevices: { microphone: null as unknown, speaker: null as unknown },
  mediaButtonPTTSettings: { enabled: true },
  setSelectedMicrophone: jest.fn(),
  setSelectedSpeaker: jest.fn(),
}));

/** The platform-narrowed voice capabilities the voice section reads; tests flip `headsetButtonPtt` (web has none). */
export const mockVoiceCapabilities = { headsetButtonPtt: true };

export const mockSetHeadsetButtonPttEnabled = jest.fn((enabled: boolean) => mockVoiceStore.setState({ mediaButtonPTTSettings: { enabled } }));

export const mockBluetoothService = {
  startScanning: jest.fn(async () => undefined),
  connectToDevice: jest.fn(async () => undefined),
  connectToSystemAudio: jest.fn(async () => undefined),
  setPreferredDevice: jest.fn(),
};

export const voiceModule = () => ({
  useBluetoothAudioStore: mockVoiceStore,
  getBluetoothAudioService: () => mockBluetoothService,
  SYSTEM_AUDIO_DEVICE: { id: 'system-audio', name: 'System Audio' },
  getVoiceCapabilities: () => mockVoiceCapabilities,
  setHeadsetButtonPttEnabled: mockSetHeadsetButtonPttEnabled,
  BluetoothState: { Unknown: 'unknown', PoweredOff: 'poweredOff', PoweredOn: 'poweredOn', Unauthorized: 'unauthorized' },
});

export const mockSoundService = { play: jest.fn(async () => undefined) };

/** Exact-alarm access the notifications section reads (Android); tests set `access`. */
export const mockExactAlarms: ExactAlarmAccessView = { access: 'notNeeded', request: jest.fn(async () => undefined) };

export interface MockPushStatusHolder {
  current: PushRegistrationStatus;
}

/** The push status the notifications section shows; tests replace `current`. */
export const mockPushStatus: MockPushStatusHolder = {
  current: { permission: null, registeredAt: null, tokenSuffix: null, blocked: null, serverStatus: null, checkedAt: null },
};

export const mockPushService = {
  resetRegistration: jest.fn(),
  registerForPushNotifications: jest.fn(async (_options?: { requestPermission?: boolean }): Promise<string | null> => null),
};

export const notificationsModule = () => ({
  notificationSoundService: mockSoundService,
  usePushRegistrationStatus: () => mockPushStatus.current,
  pushNotificationService: mockPushService,
  // The real gate: the active manifest has the unit status console.
  hasStatusTimerNotifications: () => jest.requireActual<{ getActiveVariant: () => { modules: readonly string[] } }>('@resgrid/config').getActiveVariant().modules.includes('unit-status'),
  useExactAlarmAccess: (enabled: boolean) => (enabled ? mockExactAlarms : { access: 'notNeeded', request: mockExactAlarms.request }),
});

export const mockRealtimeStore = create(() => ({
  hubs: { eventing: { status: 'connected', joined: true, joinedAt: 1 }, geolocation: { status: 'disconnected', joined: false, joinedAt: 0 }, chat: { status: 'disconnected', joined: false, joinedAt: 0 } },
  connectGeolocationHub: jest.fn(async () => undefined),
  disconnectGeolocationHub: jest.fn(async () => undefined),
}));

export const realtimeModule = () => ({ useRealtimeStore: mockRealtimeStore });

export const mockTransmitter = { requestBackgroundTracking: jest.fn() };

/** `hasTransmitter: false` stands for location not configured yet: the section asks the OS through `runLocationPermissionFlow`. */
export const mockLocationState = { hasTransmitter: true };

export const mockRunLocationPermissionFlow = jest.fn();

/** The background rationale as keys, so tests can tell the person and unit disclosures apart. */
const mockRationale = (step: string, options: { target?: string } = {}) => ({
  title: `location.permission_${step}_title`,
  message: step === 'background' ? `location.permission_background_disclosure_${options.target === 'unit' ? 'unit' : 'person'}` : `location.permission_${step}_message`,
  confirmLabel: 'location.permission_continue',
  cancelLabel: 'location.permission_not_now',
});

export const locationModule = () => ({
  getLocationTransmitter: () => (mockLocationState.hasTransmitter ? mockTransmitter : null),
  getRecentLocation: () => null,
  getLocationPermissionRationale: mockRationale,
  runLocationPermissionFlow: mockRunLocationPermissionFlow,
});
