import '../../calls/__tests__/test-setup';

import { useCallVideoFeedsStore } from '@resgrid/data';
import { CallVideoFeedFormat, type CallVideoFeedResultData } from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import React from 'react';

import { activateVariant, hidden } from '../../calls/__tests__/test-utils';
import { FRAMED_PLAYER_SANDBOX } from '../components/framed-player.web';
import { VideoFeedPlayer } from '../components/video-feed-player';
import { VideoFeedsTab } from '../components/video-feeds-tab';
import { detectFeedFormat, feedPlayback, isAcceptedFeedUrl } from '../lib/feed-format';
import { framedPlayer, framedPlayerPage } from '../lib/framed-player';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

jest.mock('expo-video', () => {
  const mockRN = jest.requireActual('react-native');

  return { useVideoPlayer: jest.fn(() => ({ play: jest.fn() })), VideoView: mockRN.View };
});

const feed = (overrides: Partial<CallVideoFeedResultData> = {}): CallVideoFeedResultData => ({
  CallVideoFeedId: 'f1',
  CallId: '10',
  Name: 'Drone 1',
  Url: 'https://cams.example.org/live.m3u8',
  FeedType: 0,
  FeedFormat: CallVideoFeedFormat.HLS,
  Description: 'North side',
  Status: 0,
  Latitude: null,
  Longitude: null,
  AddedByUserId: 'u1',
  AddedOnFormatted: '',
  AddedOnUtc: '2026-10-31T11:00:00Z',
  SortOrder: 0,
  FullName: 'Pat Smith',
  ...overrides,
});

const mockSaveFeed = jest.fn();
const mockDeleteFeed = jest.fn();
const lastToast = () => useToastStore.getState().toasts.at(-1);

beforeEach(() => {
  useToastStore.getState().clearToasts();
  mockSaveFeed.mockResolvedValue('f2');
  mockDeleteFeed.mockResolvedValue(true);
  useCallVideoFeedsStore.setState({
    feedsByCall: { '10': [feed()] },
    loading: {},
    errors: {},
    isSaving: false,
    fetchFeeds: jest.fn(async () => undefined),
    saveFeed: mockSaveFeed,
    editFeed: jest.fn(async () => true),
    deleteFeed: mockDeleteFeed,
  });
});

afterEach(() => useToastStore.getState().clearToasts());

describe('feed format utils', () => {
  it('detects formats and decides playback (http(s) only in web surfaces, RTSP copy-only)', () => {
    expect(detectFeedFormat('https://x/live.m3u8')).toBe(CallVideoFeedFormat.HLS);
    expect(detectFeedFormat('rtsp://cam/1')).toBe(CallVideoFeedFormat.RTSP);
    expect(detectFeedFormat('https://youtu.be/abc')).toBe(CallVideoFeedFormat.YouTubeLive);
    expect(detectFeedFormat('https://x/page')).toBeNull();
    expect(feedPlayback(CallVideoFeedFormat.RTSP, 'rtsp://cam/1')).toBe('copy-only');
    expect(feedPlayback(CallVideoFeedFormat.Embed, 'javascript:alert(1)')).toBe('unsupported');
    expect(feedPlayback(CallVideoFeedFormat.WebRTC, 'https://x')).toBe('unsupported');
    expect(isAcceptedFeedUrl('ftp://x')).toBe(false);
  });
});

describe('framedPlayer', () => {
  const PLAYER = 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?playsinline=1&rel=0';

  it.each([
    'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    'https://m.youtube.com/watch?app=desktop&v=aqz-KE-bpKQ&t=5s',
    'https://youtu.be/aqz-KE-bpKQ?si=abc',
    'https://www.youtube.com/live/aqz-KE-bpKQ',
    'http://youtube.com/embed/aqz-KE-bpKQ?autoplay=1',
    ' https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ ',
  ])('turns %s into the player', (link) => {
    expect(framedPlayer(link)).toEqual({ url: PLAYER, pageUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' });
  });

  it('keeps a channel live stream and an unlisted Vimeo key', () => {
    const channel = 'UCabcdefghijklmnopqrstuv';
    const live = `https://www.youtube-nocookie.com/embed/live_stream?channel=${channel}&playsinline=1&rel=0`;
    expect(framedPlayer(`https://www.youtube.com/embed/live_stream?channel=${channel}`)?.url).toBe(live);
    expect(framedPlayer(`https://www.youtube.com/channel/${channel}/live`)?.url).toBe(live);
    expect(framedPlayer('https://vimeo.com/76979871')?.url).toBe('https://player.vimeo.com/video/76979871');
    expect(framedPlayer('https://vimeo.com/76979871/abcdef1234')?.url).toBe('https://player.vimeo.com/video/76979871?h=abcdef1234');
    expect(framedPlayer('https://player.vimeo.com/video/76979871?h=abcdef1234')?.url).toBe('https://player.vimeo.com/video/76979871?h=abcdef1234');
  });

  it.each([
    'https://www.youtube.com.evil.test/embed/aqz-KE-bpKQ',
    'https://evil.test/?u=https://youtu.be/aqz-KE-bpKQ',
    'https://www.youtube.com/@agency/live',
    'https://www.youtube.com/embed/live_stream',
    'javascript:alert(1)',
    '',
    null,
  ])('leaves %s alone', (link) => {
    expect(framedPlayer(link)).toBeNull();
  });

  it('escapes what goes into the page, and gives web frames no more than they need', () => {
    expect(framedPlayerPage(PLAYER, '"><b>')).toContain('title="&quot;&gt;&lt;b&gt;"');
    expect(FRAMED_PLAYER_SANDBOX).toBe('allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox');
  });
});

describe('VideoFeedsTab', () => {
  it('view: everyone watches and copies; no add, edit or delete', async () => {
    activateVariant('responder');
    await render(<VideoFeedsTab callId="10" />);
    expect(screen.getByText('Drone 1')).toBeTruthy();
    expect(screen.queryByTestId('video-feeds-add')).toBeNull();
    expect(screen.queryByTestId('video-feed-edit-f1')).toBeNull();
    expect(screen.queryByTestId('video-feed-delete-f1')).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('video-feed-copy-f1')));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('https://cams.example.org/live.m3u8');
    expect(lastToast()?.message).toBe('video_feeds.url_copied');
  });

  it('manage (Dispatch): add with validation, and delete after confirmation', async () => {
    activateVariant('dispatch');
    await render(<VideoFeedsTab callId="10" />);
    await fireEvent.press(screen.getByTestId('video-feeds-add'));
    await act(async () => fireEvent.press(screen.getByTestId('video-feed-form-save', hidden)));
    expect(mockSaveFeed).not.toHaveBeenCalled();
    expect(screen.getByText('video_feeds.name_required', hidden)).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('video-feed-form-name', hidden), 'Traffic cam');
    await fireEvent.changeText(screen.getByTestId('video-feed-form-url', hidden), 'https://cams.example.org/stream.mpd');
    await act(async () => fireEvent.press(screen.getByTestId('video-feed-form-save', hidden)));
    expect(mockSaveFeed).toHaveBeenCalledWith(expect.objectContaining({ CallId: '10', Name: 'Traffic cam', Url: 'https://cams.example.org/stream.mpd', FeedFormat: CallVideoFeedFormat.DASH }));

    await fireEvent.press(screen.getByTestId('video-feed-delete-f1'));
    // The question opens once the form's sheet has gone.
    const confirm = await screen.findByTestId('video-feed-delete-confirm-button', hidden);
    await act(async () => fireEvent.press(confirm));
    expect(mockDeleteFeed).toHaveBeenCalledWith('f1', '10');
  });

  it('asks for a position it cannot read or that is incomplete, and sends a decimal comma as a point', async () => {
    activateVariant('dispatch');
    await render(<VideoFeedsTab callId="10" />);
    await fireEvent.press(screen.getByTestId('video-feeds-add'));
    await fireEvent.changeText(screen.getByTestId('video-feed-form-name', hidden), 'Traffic cam');
    await fireEvent.changeText(screen.getByTestId('video-feed-form-url', hidden), 'https://cams.example.org/stream.mpd');
    await fireEvent.changeText(screen.getByTestId('video-feed-form-latitude', hidden), '49,283');
    mockSaveFeed.mockClear();
    await act(async () => fireEvent.press(screen.getByTestId('video-feed-form-save', hidden)));
    expect(screen.getByTestId('video-feed-form-longitude-error', hidden)).toBeTruthy();
    expect(screen.queryByTestId('video-feed-form-latitude-error', hidden)).toBeNull();
    await fireEvent.changeText(screen.getByTestId('video-feed-form-longitude', hidden), '-223.1');
    await act(async () => fireEvent.press(screen.getByTestId('video-feed-form-save', hidden)));
    expect(mockSaveFeed).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('video-feed-form-longitude', hidden), '-123,1');
    await act(async () => fireEvent.press(screen.getByTestId('video-feed-form-save', hidden)));
    expect(mockSaveFeed).toHaveBeenCalledWith(expect.objectContaining({ Latitude: '49.283', Longitude: '-123.1' }));
  });

  it('shows a failed read as one, not as "no feeds"', async () => {
    useCallVideoFeedsStore.setState({ feedsByCall: {}, errors: { feeds: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<VideoFeedsTab callId="10" />);
    expect(screen.queryByText('video_feeds.no_feeds')).toBeNull();
    await fireEvent.press(screen.getByTestId('video-feeds-error-retry'));
    expect(useCallVideoFeedsStore.getState().fetchFeeds).toHaveBeenLastCalledWith('10', { bypassCache: true });
  });

  it('BigBoard (videoFeeds none) can still render the tab read-only when embedded, without manage actions', async () => {
    activateVariant('bigboard');
    await render(<VideoFeedsTab callId="10" />);
    expect(screen.queryByTestId('video-feeds-add')).toBeNull();
  });
});

describe('VideoFeedPlayer', () => {
  it('frames a YouTube link on a page that identifies the app, whatever format was chosen', async () => {
    for (const FeedFormat of [CallVideoFeedFormat.YouTubeLive, CallVideoFeedFormat.Embed, CallVideoFeedFormat.Other]) {
      activateVariant('dispatch');
      const { unmount } = await render(<VideoFeedPlayer feed={feed({ Url: 'https://youtu.be/aqz-KE-bpKQ', FeedFormat })} isOpen onClose={jest.fn()} onCopyUrl={jest.fn()} />);
      expect(screen.getByTestId('video-feed-framed', hidden)).toBeTruthy();
      expect(screen.getByTestId('webview-html', hidden).props.children).toContain('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ');
      await unmount();
    }
  });

  it('plays HLS in expo-video only where the variant links the video module, else in a page view', async () => {
    activateVariant('unit');
    const { unmount } = await render(<VideoFeedPlayer feed={feed()} isOpen onClose={jest.fn()} onCopyUrl={jest.fn()} />);
    expect(screen.getByTestId('video-feed-native-player', hidden)).toBeTruthy();
    await unmount();
    activateVariant('dispatch');
    await render(<VideoFeedPlayer feed={feed()} isOpen onClose={jest.fn()} onCopyUrl={jest.fn()} />);
    expect(screen.queryByTestId('video-feed-native-player', hidden)).toBeNull();
    expect(screen.getByTestId('video-feed-webview', hidden)).toBeTruthy();
  });

  it('offers only "Copy URL" for RTSP', async () => {
    activateVariant('unit');
    const onCopyUrl = jest.fn();
    await render(<VideoFeedPlayer feed={feed({ Url: 'rtsp://cam/1', FeedFormat: CallVideoFeedFormat.RTSP })} isOpen onClose={jest.fn()} onCopyUrl={onCopyUrl} />);
    expect(screen.getByText('video_feeds.rtsp_not_supported', hidden)).toBeTruthy();
    expect(screen.queryByTestId('video-feed-webview', hidden)).toBeNull();
    await fireEvent.press(screen.getByTestId('video-feed-player-copy', hidden));
    expect(onCopyUrl).toHaveBeenCalled();
  });
});
