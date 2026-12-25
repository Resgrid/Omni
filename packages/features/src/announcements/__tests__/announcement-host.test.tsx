import '../../calendar/__tests__/test-setup';

import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant, type VariantManifest } from '@resgrid/config';
import { useAnnouncementsStore } from '@resgrid/data';
import type { ActiveAnnouncementResultData } from '@resgrid/models';
import { announcePushReceived, clearAlertSuppressorsForTests, resetPushReceivedListenersForTests, usePushNotificationModalStore } from '@resgrid/notifications';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { usePathname } from 'expo-router';
import React from 'react';
import { Platform } from 'react-native';

import bigboard from '../../../../../apps/omni/variants/bigboard/variant.json';
import dispatch from '../../../../../apps/omni/variants/dispatch/variant.json';
import ic from '../../../../../apps/omni/variants/ic/variant.json';
import responder from '../../../../../apps/omni/variants/responder/variant.json';
import unit from '../../../../../apps/omni/variants/unit/variant.json';
import { AnnouncementHost } from '..';
import { ANNOUNCEMENTS_REFRESH_MS } from '../hooks/use-announcements';

jest.mock('expo-audio', () => ({ createAudioPlayer: jest.fn(), setAudioModeAsync: jest.fn(async () => undefined) }));

// The real push codes, suppressors, listeners and modal store; the package's index also loads native push modules.
jest.mock('@resgrid/notifications', () => ({
  ...jest.requireActual('@resgrid/notifications/alert-suppression'),
  ...jest.requireActual('@resgrid/notifications/event-codes'),
  ...jest.requireActual('@resgrid/notifications/push-modal-store'),
  ...jest.requireActual('@resgrid/notifications/push-received'),
}));

const item = (AnnouncementId: string, extra: Partial<ActiveAnnouncementResultData> = {}): ActiveAnnouncementResultData => ({
  AnnouncementId,
  Revision: 1,
  Title: `Title ${AnnouncementId}`,
  Body: 'Line one\n<b>Line two</b>',
  StartsOn: '2026-10-31T10:00:00Z',
  EndsOn: null,
  ...extra,
});

const fetchActive = jest.fn(async () => undefined);

const close = jest.fn(async ({ AnnouncementId, Revision }: Pick<ActiveAnnouncementResultData, 'AnnouncementId' | 'Revision'>, _options: { acknowledge: boolean }) => {
  useAnnouncementsStore.setState((state) => ({ closed: { ...state.closed, [AnnouncementId]: Revision } }));
});

const show = async (manifest: VariantManifest, ...announcements: ActiveAnnouncementResultData[]) => {
  setActiveVariant(manifest);
  useAnnouncementsStore.setState({ announcements, closed: {}, fetchActive, close });
  await render(<AnnouncementHost />);
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.mocked(usePathname).mockReturnValue('/');
});

afterEach(() => {
  jest.useRealTimers();
  resetActiveVariantForTests();
  clearAlertSuppressorsForTests();
  resetPushReceivedListenersForTests();
});

describe('AnnouncementHost', () => {
  it.each([
    ['Responder', parseVariantManifest(responder)],
    ['Unit', parseVariantManifest(unit)],
    ['IC', parseVariantManifest(ic)],
    ['Dispatch', parseVariantManifest(dispatch)],
  ])('%s: stays until the member taps, then shows the next one', async (_name, manifest) => {
    await show(manifest, item('1'), item('2'));
    expect(screen.getByTestId('announcement-title')).toHaveTextContent('Title 1');
    // Plain text: markup is shown as typed.
    expect(screen.getByTestId('announcement-body')).toHaveTextContent(/<b>Line two<\/b>/);
    await act(async () => jest.advanceTimersByTime(600_000));
    expect(close).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('announcement-continue'));
    expect(close).toHaveBeenCalledWith({ AnnouncementId: '1', Revision: 1 }, { acknowledge: true });
    expect(screen.getByTestId('announcement-title')).toHaveTextContent('Title 2');

    await fireEvent.press(screen.getByTestId('announcement-continue'));
    expect(screen.queryByTestId('announcement-screen')).toBeNull();
  });

  it('BigBoard: each closes itself after 60 seconds without counting as read; a tap counts', async () => {
    await show(parseVariantManifest(bigboard), item('1'), item('2'));
    await act(async () => jest.advanceTimersByTime(59_000));
    expect(close).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTime(1_000));
    expect(close).toHaveBeenLastCalledWith({ AnnouncementId: '1', Revision: 1 }, { acknowledge: false });
    expect(screen.getByTestId('announcement-title')).toHaveTextContent('Title 2');

    await fireEvent.press(screen.getByTestId('announcement-continue'));
    expect(close).toHaveBeenLastCalledWith({ AnnouncementId: '2', Revision: 1 }, { acknowledge: true });
    await act(async () => jest.advanceTimersByTime(120_000));
    expect(close).toHaveBeenCalledTimes(2);
  });

  it.each(['/call/1234', '/call/1234/edit', '/call/new', '/navigate', '/approve-sign-in'])('never covers %s, and comes back after it', async (urgent) => {
    jest.mocked(usePathname).mockReturnValue(urgent);
    await show(parseVariantManifest(responder), item('1'));
    expect(screen.queryByTestId('announcement-screen')).toBeNull();

    for (const path of ['/calls', '/home', '/']) {
      jest.mocked(usePathname).mockReturnValue(path);
      await screen.rerender(<AnnouncementHost />);
      expect(screen.getByTestId('announcement-screen')).toBeTruthy();
    }
  });

  it('is drawn in the app window, never in a window of its own that could cover a push', async () => {
    await show(parseVariantManifest(responder), item('1'));
    expect(JSON.stringify(screen.toJSON())).not.toContain('"Modal"');
  });

  it('on web reads them again when the tab comes back into view', async () => {
    const onChange = new Set<() => void>();
    const page = { visibilityState: 'hidden', addEventListener: (_type: string, listener: () => void) => onChange.add(listener), removeEventListener: (_type: string, listener: () => void) => onChange.delete(listener) };
    const platform = jest.replaceProperty(Platform, 'OS', 'web');
    Object.defineProperty(globalThis, 'document', { configurable: true, value: page });

    try {
      await show(parseVariantManifest(responder));
      onChange.forEach((listener) => listener());
      expect(fetchActive).toHaveBeenCalledTimes(1);

      page.visibilityState = 'visible';
      onChange.forEach((listener) => listener());
      expect(fetchActive).toHaveBeenCalledTimes(2);

      await screen.unmount();
      expect(onChange.size).toBe(0);
    } finally {
      Reflect.deleteProperty(globalThis, 'document');
      platform.restore();
    }
  });

  it("reads them at the start, every five minutes and on an announcement's push, which raises no modal of its own", async () => {
    await show(parseVariantManifest(responder));
    expect(fetchActive).toHaveBeenCalledTimes(1);
    await act(async () => jest.advanceTimersByTime(ANNOUNCEMENTS_REFRESH_MS));
    expect(fetchActive).toHaveBeenCalledTimes(2);

    announcePushReceived({ eventCode: 'C1234' });
    expect(fetchActive).toHaveBeenCalledTimes(2);
    announcePushReceived({ eventCode: 'NDA:41' });
    expect(fetchActive).toHaveBeenCalledTimes(3);

    await act(async () => usePushNotificationModalStore.getState().showNotificationModal({ eventCode: 'NDA:41', title: 'Title' }));
    expect(usePushNotificationModalStore.getState().isOpen).toBe(false);
    await act(async () => usePushNotificationModalStore.getState().showNotificationModal({ eventCode: 'C1234', title: 'Fire' }));
    expect(usePushNotificationModalStore.getState().isOpen).toBe(true);
  });
});
