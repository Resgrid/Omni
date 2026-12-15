/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories run before imports, so they require their stand-ins. */
import './test-setup';

import { ApiError } from '@resgrid/api';
import { getBaseApiUrl } from '@resgrid/auth';
import { createMemoryKvBackend, DurableKv, scopeKey } from '@resgrid/offline';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { fakeAuthStore, resetFakeAuth } from '../../auth-ui/__tests__/auth-fake';
import { isAllowedReleaseUrl, StartupReleaseNotes, WhatsNewSection } from '../sections/whats-new-section';

const mockGetReleaseNotes = jest.fn();
const mockGetReleaseNote = jest.fn();
const mockGetWhatsNewReleases = jest.fn();
const mockMarkReleaseNotesRead = jest.fn();

let mockAppVersion = '2026.12.2';

jest.mock('@resgrid/auth', () => ({
  ...require('../../auth-ui/__tests__/auth-fake').buildAuthMock(jest.requireActual('@resgrid/auth')),
  clientHeaders: () => ({ 'X-Resgrid-Client': 'responder' }),
}));

jest.mock('@resgrid/core', () => ({
  ...jest.requireActual('@resgrid/core'),
  getAppVersionInfo: () => ({ version: mockAppVersion, buildNumber: 12 }),
  getNativeAppVersion: () => mockAppVersion,
  getAppUpdatesState: () => ({ current: null, status: 'idle', lastCheckAt: null, enabled: false }),
  isElectron: () => false,
  checkForAppUpdate: jest.fn(async () => ({})),
}));

const TEST_SESSION = { server: 'https://api.resgrid.com', departmentId: 42, userId: 'u1' };

jest.mock('@resgrid/data', () => ({
  getDataApiContext: () => ({}),
  getDataSessionScope: () => TEST_SESSION,
}));

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  getReleaseNotes: (...args: unknown[]) => mockGetReleaseNotes(...args),
  getReleaseNote: (...args: unknown[]) => mockGetReleaseNote(...args),
  getWhatsNewReleases: (...args: unknown[]) => mockGetWhatsNewReleases(...args),
  markReleaseNotesRead: (...args: unknown[]) => mockMarkReleaseNotesRead(...args),
}));

describe('Release notes (Settings & Startup)', () => {
  beforeEach(() => {
    resetFakeAuth();
    fakeAuthStore.setState({ status: 'signedIn', accessToken: 'tok', userId: 'u1' });
    mockAppVersion = '2026.12.2';
    mockGetReleaseNotes.mockReset();
    mockGetReleaseNote.mockReset();
    mockGetWhatsNewReleases.mockReset();
    mockMarkReleaseNotesRead.mockReset();
    mockMarkReleaseNotesRead.mockResolvedValue({ Data: null });
  });

  it('validates allowed external release destinations and rejects untrusted hosts', () => {
    expect(isAllowedReleaseUrl('https://apps.apple.com/us/app/resgrid-responder/id123')).toBe(true);
    expect(isAllowedReleaseUrl('https://play.google.com/store/apps/details?id=wtdt.resgrid.andriod')).toBe(true);
    expect(isAllowedReleaseUrl('https://github.com/Resgrid/Omni/releases/tag/responder-v2026.12.2')).toBe(true);
    expect(isAllowedReleaseUrl('https://docs.resgrid.com/apps/responder')).toBe(true);
    expect(isAllowedReleaseUrl('https://evil.example/phish')).toBe(false);
    expect(isAllowedReleaseUrl('https://github.com/other/repo/releases/tag/v1')).toBe(false);
    expect(isAllowedReleaseUrl('http://docs.resgrid.com/insecure')).toBe(false);
  });

  it('allows links and media from the server the app talks to now (a self-hosted one), not the build’s default only', async () => {
    jest.mocked(getBaseApiUrl).mockReturnValue('https://rg.example.org/api/v4');

    try {
      mockGetWhatsNewReleases.mockResolvedValueOnce({ Data: { Generation: 7, Releases: [], NextBeforeVersion: null, UpdateAvailable: null } });
      const release = { Version: '2026.12.2', Title: 'December update', Variant: 'responder', Unread: false, SummaryHtml: '<p>Summary</p>' };
      mockGetReleaseNotes.mockResolvedValueOnce({ Data: { Generation: 7, NextBeforeVersion: null, UpdateAvailable: null, Releases: [{ ...release, Items: [] }] } });
      mockGetReleaseNote.mockResolvedValueOnce({
        Data: {
          Generation: 7,
          NextBeforeVersion: null,
          UpdateAvailable: null,
          Releases: [
            {
              ...release,
              Items: [{ Key: 'i1', Category: 'New', Title: 'Faster sync', BodyHtml: '<p>Done</p>', DocsUrl: 'https://rg.example.org/docs/sync', LessonUrl: 'https://evil.example/lesson' }],
            },
          ],
        },
      });

      await render(<WhatsNewSection />);
      await waitFor(() => expect(screen.getByTestId('settings-whats-new-row')).toBeTruthy());
      await act(async () => {
        fireEvent.press(screen.getByTestId('settings-whats-new-row'));
      });
      await waitFor(() => expect(screen.getByText('December update')).toBeTruthy());
      await act(async () => {
        fireEvent.press(screen.getByText('December update'));
      });

      await waitFor(() => expect(screen.getByText('release_notes.open_docs')).toBeTruthy());
      expect(screen.queryByText('release_notes.open_lesson')).toBeNull();
      expect(isAllowedReleaseUrl('https://rg.example.org/docs/sync')).toBe(false);
    } finally {
      jest.mocked(getBaseApiUrl).mockReturnValue('https://api.resgrid.com/api/v4');
    }
  });

  it('hides the What’s New section when an older server returns 404', async () => {
    mockGetWhatsNewReleases.mockRejectedValueOnce(new ApiError({ kind: 'http', status: 404, message: 'Not found' }));
    await render(<WhatsNewSection />);
    await waitFor(() => {
      expect(screen.queryByTestId('settings-whats-new-row')).toBeNull();
    });
  });

  it('shows update banner and marks a release read when opened', async () => {
    mockGetWhatsNewReleases.mockResolvedValueOnce({
      Data: {
        Generation: 7,
        Releases: [],
        NextBeforeVersion: null,
        UpdateAvailable: { Version: '2026.12.5', Security: true, Delivery: 'native', Destination: 'https://apps.apple.com/us/app/resgrid/id1' },
      },
    });
    mockGetReleaseNotes.mockResolvedValueOnce({
      Data: {
        Generation: 7,
        NextBeforeVersion: null,
        UpdateAvailable: null,
        Releases: [{ Version: '2026.12.2', Title: 'December update', Variant: 'responder', Unread: true, SummaryHtml: '<p>Summary</p>', Items: [] }],
      },
    });
    mockGetReleaseNote.mockResolvedValueOnce({
      Data: {
        Generation: 7,
        NextBeforeVersion: null,
        UpdateAvailable: null,
        Releases: [
          {
            Version: '2026.12.2',
            Title: 'December update',
            Variant: 'responder',
            Unread: true,
            SummaryHtml: '<p>Summary</p>',
            Items: [{ Key: 'i1', Category: 'New', Title: 'Faster sync', BodyHtml: '<p>Done</p>' }],
          },
        ],
      },
    });

    await render(<WhatsNewSection />);
    await waitFor(() => {
      expect(screen.getByTestId('settings-whats-new-update-row')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(screen.getByTestId('settings-whats-new-row'));
    });
    await waitFor(() => {
      expect(screen.getByText('December update')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(screen.getByText('December update'));
    });
    await waitFor(() => {
      expect(mockMarkReleaseNotesRead).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ version: '2026.12.2', generation: 7 }), expect.anything());
    });
  });

  it('records baseline silently on first install and shows What’s New once after upgrade', async () => {
    const kv = new DurableKv(createMemoryKvBackend('startup-notes'));
    const { unmount } = await render(<StartupReleaseNotes storage={kv} />);
    const prefix = `release-notes:seen:${scopeKey(TEST_SESSION)}:responder:`;
    await waitFor(() => {
      expect(kv.getString(`${prefix}ios`) || kv.getString(`${prefix}android`) || kv.getString(`${prefix}web`)).toBe('2026.12.2');
    });
    expect(mockGetWhatsNewReleases).not.toHaveBeenCalled();
    await unmount();

    // Simulate upgrade to 2026.12.4
    mockAppVersion = '2026.12.4';
    mockGetWhatsNewReleases.mockResolvedValueOnce({
      Data: {
        Generation: 9,
        NextBeforeVersion: null,
        UpdateAvailable: null,
        Releases: [{ Version: '2026.12.4', Title: 'Upgrade notes', Variant: 'responder', Unread: true, SummaryHtml: '<p>New</p>', Items: [] }],
      },
    });
    mockGetReleaseNote.mockResolvedValueOnce({
      Data: {
        Generation: 9,
        NextBeforeVersion: null,
        UpdateAvailable: null,
        Releases: [{ Version: '2026.12.4', Title: 'Upgrade notes', Variant: 'responder', Unread: true, SummaryHtml: '<p>New</p>', Items: [] }],
      },
    });

    await render(<StartupReleaseNotes storage={kv} />);
    await waitFor(() => {
      expect(screen.getByTestId('startup-release-notes-sheet')).toBeTruthy();
      expect(mockMarkReleaseNotesRead).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ version: '2026.12.4', generation: 9 }), expect.anything());
    });
  });
});
