import '../../calls/__tests__/test-setup';

import { useDispatcherDeskStore } from '@resgrid/data';
import { useDepartmentConfigStore } from '@resgrid/features/department-config';
import { type GetConfigResultData, HostedVoicePlaybackState, type HostedVoicePlaybackStatus, type ReporterLocationState, ReporterLocationStatus } from '@resgrid/models';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AppState, type AppStateStatus, type NativeEventSubscription } from 'react-native';

import { PrivateVoiceReplyPanel } from '../components/private-voice-reply-panel';
import { ReporterLocationPanel } from '../components/reporter-location-panel';

// The panels follow the app's foreground state: the test moves it and tells every listener, as the platform does.
const listeners = new Set<(state: AppStateStatus) => void>();
let appState: AppStateStatus = 'active';

const moveApp = async (next: AppStateStatus) => {
  appState = next;
  await act(async () => {
    for (const listener of [...listeners]) listener(next);
  });
};

/** A promise the test settles. */
const deferred = <T,>() => {
  let settle: (value: T) => void = () => undefined;

  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });

  return { promise, settle };
};

const playback = (State: HostedVoicePlaybackState): HostedVoicePlaybackStatus => ({ Id: 'playback-1', State, CanCancel: false });

const location = (overrides: Partial<ReporterLocationState> = {}): ReporterLocationState => ({
  Status: ReporterLocationStatus.Reviewed,
  ExpiresOnUtc: null,
  Observation: {
    Latitude: 41.88,
    Longitude: -87.63,
    AccuracyMeters: 12,
    // Core's DateTimeOffset as some servers send it: no zone, UTC.
    DeviceTime: '2026-12-12T18:30:00',
    Landmark: null,
    Relevance: 1,
    SuggestedIncidentLatitude: null,
    SuggestedIncidentLongitude: null,
  },
  CanApplyIncidentPoint: true,
  SiteMatch: null,
  SubmittedOnUtc: null,
  ReviewNote: null,
  Revision: 3,
  ...overrides,
});

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-12-12T19:00:00Z') });
  listeners.clear();
  appState = 'active';
  Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => appState });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    const onChange = (state: AppStateStatus) => listener(state);
    listeners.add(onChange);
    const subscription: NativeEventSubscription = { remove: () => void listeners.delete(onChange) };

    return subscription;
  });
  // SAFETY: the panels read only the department's time zone from the config.
  useDepartmentConfigStore.setState({ config: { TimeZoneId: 'America/Chicago' } as GetConfigResultData });
});

afterEach(async () => {
  await act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('PrivateVoiceReplyPanel playback status', () => {
  it('reads the status once and sends nothing more while no reply is playing', async () => {
    const voicePlayback = jest.fn(async () => playback(HostedVoicePlaybackState.Completed));
    useDispatcherDeskStore.setState({ voicePlayback, voiceReplyNotice: jest.fn(async () => null) });

    await render(<PrivateVoiceReplyPanel itemId="item-1" version={1} />);
    await waitFor(() => expect(voicePlayback).toHaveBeenCalledTimes(1));
    await act(() => jest.advanceTimersByTimeAsync(20_000));

    expect(voicePlayback).toHaveBeenCalledTimes(1);
  });

  it('polls while a reply plays and stops once it ended, then reads again only when the item changes', async () => {
    const states = [HostedVoicePlaybackState.Requested, HostedVoicePlaybackState.Playing, HostedVoicePlaybackState.Completed];
    const voicePlayback = jest.fn(async () => playback(states.shift() ?? HostedVoicePlaybackState.Completed));
    useDispatcherDeskStore.setState({ voicePlayback, voiceReplyNotice: jest.fn(async () => null) });

    const view = await render(<PrivateVoiceReplyPanel itemId="item-1" version={1} />);
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(voicePlayback).toHaveBeenCalledTimes(3);

    await act(async () => view.rerender(<PrivateVoiceReplyPanel itemId="item-1" version={2} />));
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(voicePlayback).toHaveBeenCalledTimes(4);
  });

  it('stops polling in the background and reads again on return', async () => {
    const voicePlayback = jest.fn(async () => playback(HostedVoicePlaybackState.Playing));
    useDispatcherDeskStore.setState({ voicePlayback, voiceReplyNotice: jest.fn(async () => null) });

    await render(<PrivateVoiceReplyPanel itemId="item-1" version={1} />);
    await act(() => jest.advanceTimersByTimeAsync(4_100));
    expect(voicePlayback).toHaveBeenCalledTimes(3);

    await moveApp('background');
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(voicePlayback).toHaveBeenCalledTimes(3);

    await moveApp('active');
    await waitFor(() => expect(voicePlayback).toHaveBeenCalledTimes(4));
  });
});

describe('ReporterLocationPanel', () => {
  it("shows the reporter's device time in the department's zone, read as UTC", async () => {
    useDispatcherDeskStore.setState({ locationStatus: jest.fn(async () => location()) });

    await render(<ReporterLocationPanel itemId="item-1" initialLanguage="en" />);

    // 18:30 UTC is 12:30 in Chicago (never the device's own zone, never "Invalid Date").
    expect(await screen.findByText(/12:30/)).toBeTruthy();
  });

  it('clears its busy state when the action settles, even after a status read started meanwhile', async () => {
    const answer = deferred<ReporterLocationState | null>();
    const locationStatus = jest.fn(async () => location({ Status: ReporterLocationStatus.Delivered }));
    const locationChange = jest.fn(() => answer.promise);
    useDispatcherDeskStore.setState({ locationStatus, locationChange });

    await render(<ReporterLocationPanel itemId="item-1" initialLanguage="en" />);
    const apply = await screen.findByText('dispatcher_desk.reporter_location.apply');
    await fireEvent.press(apply);
    expect(locationChange).toHaveBeenCalledTimes(1);

    // The delivery poll reads the status again while the action is out.
    await act(() => jest.advanceTimersByTimeAsync(8_100));
    expect(locationStatus.mock.calls.length).toBeGreaterThanOrEqual(2);

    await act(async () => answer.settle(location({ Status: ReporterLocationStatus.Applied, CanApplyIncidentPoint: true })));
    await fireEvent.press(screen.getByText('dispatcher_desk.reporter_location.apply'));
    expect(locationChange).toHaveBeenCalledTimes(2);
  });

  it('an action from before backgrounding never clears the busy state of a newer one', async () => {
    const first = deferred<ReporterLocationState | null>();
    const second = deferred<ReporterLocationState | null>();

    const locationChange = jest
      .fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);

    useDispatcherDeskStore.setState({ locationStatus: jest.fn(async () => location()), locationChange });

    await render(<ReporterLocationPanel itemId="item-1" initialLanguage="en" />);
    await fireEvent.press(await screen.findByText('dispatcher_desk.reporter_location.apply'));
    await moveApp('background');
    await moveApp('active');

    await fireEvent.press(await screen.findByText('dispatcher_desk.reporter_location.apply'));
    expect(locationChange).toHaveBeenCalledTimes(2);

    // The first answer lands while the second action is still out: the panel stays busy (a third press sends nothing).
    await act(async () => first.settle(location()));
    await fireEvent.press(screen.getByText('dispatcher_desk.reporter_location.apply'));
    expect(locationChange).toHaveBeenCalledTimes(2);

    await act(async () => second.settle(location()));
  });
});
