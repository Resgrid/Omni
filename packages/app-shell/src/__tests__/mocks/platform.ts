// Boundary mocks for the L3/L4 packages that wrap device services (push, SignalR, GPS, LiveKit) and the data stores.
// The shell only composes them; their own suites test the behaviour. Each export is a jest.fn tests can inspect.
import * as badgeCounts from '@resgrid/data/badge-counts/badge-counts-store';
import type { ReactNode } from 'react';
import { create } from 'zustand';

export interface MockParsedNotification {
  eventCode: string;
  title?: string;
  body?: string;
  target: { kind: string; id: string } | null;
}

export interface MockPushStatus {
  permission: 'granted' | 'denied' | 'undetermined' | 'provisional' | 'unsupported' | null;
  registeredAt: number | null;
  tokenSuffix: string | null;
  blocked: string | null;
  serverStatus: string | null;
  checkedAt: number | null;
}

export const MOCK_PUSH_STATUS_EMPTY: MockPushStatus = { permission: null, registeredAt: null, tokenSuffix: null, blocked: null, serverStatus: null, checkedAt: null };

export interface MockPushStatusHolder {
  current: MockPushStatus;
}

/** What the mocked push status answers; reset it in `beforeEach` when a test changes it. */
export const mockPushStatus: MockPushStatusHolder = { current: MOCK_PUSH_STATUS_EMPTY };

export const notifications = {
  usePushNotificationModalStore: create<{ isOpen: boolean; notification: MockParsedNotification | null; hideNotificationModal: () => void }>((set) => ({
    isOpen: false,
    notification: null,
    hideNotificationModal: () => set({ isOpen: false, notification: null }),
  })),
  navigateToNotificationTarget: jest.fn(async () => true),
  NotificationsInboxProvider: ({ children }: { children?: ReactNode }) => children ?? null,
  useNovuInboxConfig: jest.fn(() => ({ ready: false, subscriberId: '', applicationIdentifier: '', apiUrl: '', socketUrl: '' })),
  useInboxUnreadCount: jest.fn(() => 0),
  usePushNotifications: jest.fn(() => ({ pushToken: null })),
  useClearBadgeOnForeground: jest.fn(),
  configureNotifications: jest.fn(),
  ensureLocalNotificationsCancelled: jest.fn(async () => undefined),
  // The push status the alerts-off banner and the forced sign-out notice read; tests set it with `mockPushStatus`.
  getPushRegistrationStatus: jest.fn(() => mockPushStatus.current),
  usePushRegistrationStatus: jest.fn(() => mockPushStatus.current),
  NATIVE_PUSH_PENDING_SIGN_OUTS_KEY: 'nativePushPendingSignOuts',
  NATIVE_PUSH_REGISTRATION_KEY: 'nativePushRegistration',
  NATIVE_PUSH_STALE_REGISTRATIONS_KEY: 'nativePushStaleRegistrations',
  pushNotificationService: {
    initialize: jest.fn(async () => undefined),
    unregisterAtSignOut: jest.fn(async () => undefined),
    clearLocalState: jest.fn(async () => undefined),
    registerForPushNotifications: jest.fn(async () => null),
    showSignedOutNotice: jest.fn(async (_content: { title: string; body: string }) => undefined),
  },
};

export const realtime = {
  useRealtimeStore: create<{ outages: Record<string, { since: number; exhausted: boolean } | undefined>; connectAll: () => Promise<void>; disconnectAll: () => Promise<void> }>(() => ({
    outages: {},
    connectAll: jest.fn(async () => undefined),
    disconnectAll: jest.fn(async () => undefined),
  })),
  useRealtimeLifecycle: jest.fn(),
  onRealtimeEvent: jest.fn((_event: string, _handler: () => void) => () => undefined),
  configureRealtime: jest.fn(),
  teardownRealtime: jest.fn(async () => undefined),
};

export const voice = {
  configureVoice: jest.fn(),
  initializeVoice: jest.fn(async () => undefined),
  createNotifeeForegroundService: jest.fn(() => ({ start: jest.fn(async () => undefined), stop: jest.fn(async () => undefined) })),
  registerVoiceResets: jest.fn(() => () => undefined),
  // The slice of the LiveKit store the app-update restart guard reads.
  useLiveKitStore: create<{ isConnected: boolean; isConnecting: boolean }>(() => ({ isConnected: false, isConnecting: false })),
};

export const location = {
  configureLocation: jest.fn(),
  getRecentLocation: jest.fn((_options: { maxAgeMs: number }): { latitude: number; longitude: number } | null => null),
  getLocationTransmissionStatus: jest.fn(() => ({ watcherActive: false })),
  registerBackgroundLocationBootstrap: jest.fn(),
};

export const data = {
  configureData: jest.fn(async () => () => undefined),
  refreshDataWorkingSet: jest.fn(async () => undefined),
  defaultIdGenerator: jest.fn(() => 'device-uuid-1'),
  // The real badge counts store: the menu, tabs and bell render from it. Without a data API context it never sends.
  ...badgeCounts,
};
