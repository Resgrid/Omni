// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { featureFlagsStore, useAuthStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { useKeepScreenAwake } from '@resgrid/core/utils/keep-alive';
import { useFireProtectionStore, type WriteResult } from '@resgrid/data';
import { FireWatchObservation, type FireWatchRoundInput, FireWatchRoundMethod, type FireWatchSummary, type FireWatchView } from '@resgrid/models';
import { cancelLocalRemindersByPrefix, reconcileLocalReminders } from '@resgrid/notifications';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import { FireWatchHomeCard } from '../components/fire-watch-home-card';
import { FireWatchReminders } from '../components/fire-watch-reminders';
import FireWatchDetailScreen from '../screens/fire-watch-detail';
import FireWatchesScreen from '../screens/fire-watches';

jest.mock('@resgrid/core/utils/keep-alive', () => ({ useKeepScreenAwake: jest.fn() }));

jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: jest.fn(async () => undefined), deactivateKeepAwake: jest.fn(async () => undefined), useKeepAwake: jest.fn() }));

jest.mock('@resgrid/notifications', () => ({ reconcileLocalReminders: jest.fn(async () => undefined), cancelLocalRemindersByPrefix: jest.fn(async () => undefined) }));

const FLAG = 'Readiness.FireWatch';

const watch = (overrides: Partial<FireWatchView['Watch']> = {}): FireWatchView['Watch'] => ({
  Id: 'w1',
  Title: 'Hot work, bay 3',
  Area: 'Bay 3',
  Kind: 1,
  Source: 1,
  State: 1,
  StartedOn: '2026-11-28T11:00:00',
  MinimumEndOn: '2030-11-28T12:00:00',
  MonitoringEndOn: '2030-11-28T15:00:00',
  RoundIntervalMinutes: 15,
  GraceMinutes: 5,
  StepMinutes: 5,
  NextRoundDueOn: '2030-11-28T12:15:00',
  EscalationStep: 0,
  Rounds: 4,
  MissedRounds: 1,
  RequireScan: false,
  Revision: 3,
  ...overrides,
});

const view = (overrides: Partial<FireWatchView> = {}, watchOverrides: Partial<FireWatchView['Watch']> = {}): FireWatchView => ({
  Watch: watch(watchOverrides),
  Watchers: [{ Id: 'ww1', UserId: 'user-a', AcceptedOn: '2026-11-28T11:00:00' }],
  Checkpoints: [
    { Id: 'cp1', Sequence: 1, Name: 'North door', LabelId: 'l1' },
    { Id: 'cp2', Sequence: 2, Name: 'Roof hatch', LabelId: null },
  ],
  Rounds: [{ Id: 'r1', Sequence: 4, PerformedOn: '2026-11-28T11:58:00', Method: 1, Observation: 1, CheckpointsScanned: 2, CheckpointsTotal: 2, RecordedOffline: true, Late: false }],
  Events: [],
  CanManage: false,
  IsWatcher: true,
  HasPendingAssignment: false,
  CanRecord: true,
  CanClose: false,
  Overdue: false,
  Names: { 'user-a': 'Alex Crew' },
  LabelCodes: { l1: '7K3M9QXA2B' },
  ...overrides,
});

const summary = (overrides: Partial<FireWatchSummary> = {}): FireWatchSummary => ({ Watch: watch(), Watchers: ['Alex Crew'], Overdue: false, Mine: true, PendingForMe: false, ...overrides });

const store = {
  fetchBoard: jest.fn(async () => undefined),
  fetchMyWatches: jest.fn(async () => undefined),
  fetchImpairments: jest.fn(async () => undefined),
  fetchWatch: jest.fn(async () => null),
  acceptWatch: jest.fn(async () => view()),
  closeWatch: jest.fn(async () => view()),
  handOver: jest.fn(async () => view()),
  recordRound: jest.fn(async (_input: FireWatchRoundInput): Promise<WriteResult> => ({ outcome: 'queued', id: 'req' })),
};

const toasts = () => useToastStore.getState().toasts.map((toast) => `${toast.type}:${toast.message}`);

const setFlag = (enabled: boolean | null) => featureFlagsStore.setState({ flags: enabled === null ? {} : { [FLAG]: { enabled } }, isLoaded: enabled !== null });

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  jest.mocked(useKeepScreenAwake).mockClear();
  jest.mocked(reconcileLocalReminders).mockClear();
  jest.mocked(cancelLocalRemindersByPrefix).mockClear();
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'w1' });
  useAuthStore.setState({ userId: 'user-a' });
  useToastStore.setState({ toasts: [] });
  setFlag(true);
  useFireProtectionStore.setState({
    ...store,
    availability: 'available',
    board: { Impairments: [], Watches: [summary()], CanManage: false, ImpairedSystems: 0, OverThreshold: 0, OverdueWatches: 0, WatchesWithoutWatcher: 0 },
    myWatches: [summary()],
    watchesById: { w1: view() },
    impairments: [],
    impairmentsById: {},
    queuedRounds: {},
    roundDrafts: {},
    activeRoundWatchId: null,
    actionFailure: null,
    loading: {},
    errors: {},
  });
});

describe('FireWatchesScreen', () => {
  it('lists my watches when the department has fire watches', async () => {
    await render(<FireWatchesScreen />);
    expect(screen.getByTestId('fire-watch-row-w1')).toBeTruthy();
    await waitFor(() => expect(store.fetchBoard).toHaveBeenCalled());
    await fireEvent.press(screen.getByTestId('fire-watch-row-w1'));
    expect(router.push).toHaveBeenCalledWith('/fire-watches/w1');
  });

  it('is hidden when the flag is off', async () => {
    setFlag(false);
    await render(<FireWatchesScreen />);
    expect(screen.getByTestId('fire-watches-unavailable')).toBeTruthy();
    expect(screen.queryByTestId('fire-watch-row-w1')).toBeNull();
  });

  it('is hidden when the board answered 404 / 402 (no Readiness Pro or flag on the server)', async () => {
    useFireProtectionStore.setState({ availability: 'unavailable' });
    await render(<FireWatchesScreen />);
    expect(screen.getByTestId('fire-watches-unavailable')).toBeTruthy();
    expect(store.fetchBoard).not.toHaveBeenCalled();
  });

  it('says my watches could not be read, not that there are none, when the read failed with nothing on the device', async () => {
    useFireProtectionStore.setState({ myWatches: [], errors: { mine: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<FireWatchesScreen />);
    expect(screen.getByTestId('fire-watches-mine-load-failed')).toBeTruthy();
    expect(screen.queryByTestId('fire-watches-mine-empty')).toBeNull();
  });

  it('says the impairments could not be read, not that there are none, when the read failed with nothing on the device', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ tab: 'impairments' });
    useFireProtectionStore.setState({ impairments: [], errors: { impairments: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<FireWatchesScreen />);
    expect(screen.getByTestId('fire-impairments-load-failed')).toBeTruthy();
    expect(screen.queryByTestId('fire-impairments-empty')).toBeNull();
  });
});

describe('FireWatchHomeCard', () => {
  it('shares its row and puts what needs the member on its own line', async () => {
    useFireProtectionStore.setState({ myWatches: [summary({ PendingForMe: true })] });
    await render(<FireWatchHomeCard />);
    const card = screen.getByTestId('home-fire-watches');
    expect(String(card.props.className ?? '')).toMatch(/\bflex-1\b/);
    expect(screen.getByText('fire_watch.title (1)')).toBeTruthy();
    expect(screen.getByText(/^fire_watch\.home_pending/)).toBeTruthy();
    expect(card).toHaveProp('accessibilityLabel', expect.stringMatching(/^fire_watch\.title \(1\) · fire_watch\.home_pending/));
  });

  it('counts a watch overdue once its next round falls due, before the watches sync again', async () => {
    jest.useFakeTimers({ now: Date.parse('2030-11-28T12:14:00Z') });

    try {
      useFireProtectionStore.setState({ myWatches: [summary({ Overdue: false, Watch: watch({ NextRoundDueOn: '2030-11-28T12:15:00Z' }) })] });
      await render(<FireWatchHomeCard />);
      expect(screen.getByTestId('home-fire-watches')).not.toHaveTextContent(/fire_watch.home_overdue/);

      await act(async () => {
        jest.advanceTimersByTime(2 * 60_000);
      });
      expect(screen.getByTestId('home-fire-watches')).toHaveTextContent(/fire_watch.home_overdue/);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('FireWatchDetailScreen', () => {
  it('shows the countdown and keeps the screen awake while the member works the watch', async () => {
    await render(<FireWatchDetailScreen />);
    expect(screen.getByTestId('fire-watch-countdown')).toBeTruthy();
    expect(useKeepScreenAwake).toHaveBeenLastCalledWith('fire-watch', true);
    expect(screen.getByTestId('fire-watch-round-r1')).toHaveTextContent(/fire_watch.recorded_offline/);
  });

  it('records a round from confirmed checkpoints and the observation through the outbox', async () => {
    await render(<FireWatchDetailScreen />);
    await fireEvent.press(screen.getByTestId('fire-watch-checkpoint-cp2'));
    await fireEvent.press(screen.getByTestId(`fire-watch-observation-${FireWatchObservation.IssueFound}`));
    await fireEvent.press(screen.getByTestId('fire-watch-record'));

    await waitFor(() => expect(store.recordRound).toHaveBeenCalledTimes(1));
    const [input] = store.recordRound.mock.calls[0] ?? [];
    expect(input).toMatchObject({
      WatchId: 'w1',
      RequestId: expect.any(String),
      DeviceRecordedOn: expect.any(String),
      Method: FireWatchRoundMethod.Attestation,
      Observation: FireWatchObservation.IssueFound,
      CheckpointIds: ['cp2'],
      LabelCodes: [],
      RecordedOffline: false,
    });
    await waitFor(() => expect(toasts()).toContain('info:fire_watch.round_recorded_offline'));
    // The draft is gone once the round is on its way.
    expect(useFireProtectionStore.getState().roundDrafts.w1).toBeUndefined();
  });

  it('keeps the round the member entered when the server refuses it, to correct and record again', async () => {
    store.recordRound.mockResolvedValueOnce({ outcome: 'rejected', id: 'req' });
    await render(<FireWatchDetailScreen />);
    await fireEvent.press(screen.getByTestId('fire-watch-checkpoint-cp2'));
    await fireEvent.press(screen.getByTestId(`fire-watch-observation-${FireWatchObservation.IssueFound}`));
    await fireEvent.press(screen.getByTestId('fire-watch-record'));

    await waitFor(() => expect(toasts()).toContain('error:fire_watch.round_rejected'));
    expect(useFireProtectionStore.getState().roundDrafts.w1).toMatchObject({ confirmedCheckpointIds: ['cp2'], observation: FireWatchObservation.IssueFound });
  });

  it('locks the observation while a round is being recorded', async () => {
    let finish: (result: WriteResult) => void = () => undefined;
    store.recordRound.mockImplementationOnce(
      () =>
        new Promise<WriteResult>((resolve) => {
          finish = resolve;
        })
    );
    await render(<FireWatchDetailScreen />);
    await fireEvent.press(screen.getByTestId('fire-watch-record'));

    expect(screen.getByTestId(`fire-watch-observation-${FireWatchObservation.IssueFound}`)).toBeDisabled();
    await act(async () => finish({ outcome: 'queued', id: 'req' }));
    expect(screen.getByTestId(`fire-watch-observation-${FireWatchObservation.IssueFound}`)).not.toBeDisabled();
  });

  it('lets the screen sleep while another screen covers the watch', async () => {
    jest.mocked(useIsFocused).mockReturnValue(false);

    try {
      await render(<FireWatchDetailScreen />);
      expect(useKeepScreenAwake).toHaveBeenLastCalledWith('fire-watch', false);
    } finally {
      jest.mocked(useIsFocused).mockReturnValue(true);
    }
  });

  it('opens the scanner for the watch’s labelled checkpoints and blocks recording until they are scanned on a scan-only watch', async () => {
    useFireProtectionStore.setState({ watchesById: { w1: view({}, { RequireScan: true }) } });
    await render(<FireWatchDetailScreen />);
    expect(screen.getByTestId('fire-watch-record')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('fire-watch-scan'));
    expect(router.push).toHaveBeenCalledWith('/scan?watchId=w1');

    useFireProtectionStore.getState().setRoundDraft('w1', { scannedCodes: ['7K3M9QXA2B'], confirmedCheckpointIds: [], observation: FireWatchObservation.AllClear });
    await waitFor(() => expect(screen.getByTestId('fire-watch-record')).not.toBeDisabled());
  });

  it('accepts an assignment waiting for the member', async () => {
    useFireProtectionStore.setState({ watchesById: { w1: view({ HasPendingAssignment: true, Watchers: [{ Id: 'ww1', UserId: 'user-a', AcceptedOn: null }] }) } });
    await render(<FireWatchDetailScreen />);
    await fireEvent.press(screen.getByTestId('fire-watch-accept'));
    await waitFor(() => expect(store.acceptWatch).toHaveBeenCalledWith('w1'));
    await waitFor(() => expect(toasts()).toContain('success:fire_watch.accepted'));
  });

  it('closes a watch whose monitoring period is over, at the revision seen, after confirming', async () => {
    useFireProtectionStore.setState({ watchesById: { w1: view({ CanClose: true }) } });
    await render(<FireWatchDetailScreen />);
    await fireEvent.press(screen.getByTestId('fire-watch-close'));
    await fireEvent.press(screen.getByTestId('fire-watch-close-confirm-confirm'));
    await waitFor(() => expect(store.closeWatch).toHaveBeenCalledWith('w1', 3));
  });

  it('shows Core’s localized refusal title', async () => {
    useFireProtectionStore.setState({ actionFailure: { error: { code: 'forbidden', status: 403, messageKey: 'errors.data.forbidden' }, message: 'You are not a watcher on this fire watch.' } });
    store.fetchWatch.mockImplementationOnce(async () => null);
    await render(<FireWatchDetailScreen />);
    // A new screen starts clean; a refusal after a command shows its title.
    expect(screen.queryByTestId('fire-watch-error')).toBeNull();
    useFireProtectionStore.setState({ actionFailure: { error: { code: 'forbidden', status: 403, messageKey: 'errors.data.forbidden' }, message: 'You are not a watcher on this fire watch.' } });
    await waitFor(() => expect(screen.getByTestId('fire-watch-error')).toHaveTextContent('You are not a watcher on this fire watch.'));
  });

  it('is hidden when the module is unavailable', async () => {
    useFireProtectionStore.setState({ availability: 'unavailable' });
    await render(<FireWatchDetailScreen />);
    expect(screen.getByTestId('fire-watch-unavailable')).toBeTruthy();
  });
});

describe('FireWatchReminders', () => {
  it('reconciles a reminder for each planned round of the watches the member holds', async () => {
    const soon = new Date(Date.now() + 10 * 60_000).toISOString();
    useFireProtectionStore.setState({ myWatches: [summary({ Watch: watch({ NextRoundDueOn: soon }) }), summary({ PendingForMe: true, Watch: watch({ Id: 'w2', NextRoundDueOn: soon }) })] });
    await render(<FireWatchReminders />);
    await waitFor(() => expect(reconcileLocalReminders).toHaveBeenCalled());
    const call = jest.mocked(reconcileLocalReminders).mock.calls.at(-1);
    const reminders = call?.[1] ?? [];
    expect(call?.[0]).toBe('fw:');
    expect(reminders.length).toBeGreaterThan(0);
    expect(reminders.every((reminder) => reminder.id.startsWith('fw:w1:') && reminder.data?.targetId === 'w1')).toBe(true);
  });

  it('plans the rounds after the reminders already delivered as time passes, even when the watches cannot be read', async () => {
    jest.useFakeTimers({ now: Date.parse('2030-11-28T08:00:00Z') });

    try {
      useFireProtectionStore.setState({ myWatches: [summary({ Watch: watch({ NextRoundDueOn: '2030-11-28T08:10:00Z', MonitoringEndOn: '2030-11-29T08:00:00Z' }) })] });
      await render(<FireWatchReminders />);
      await waitFor(() => expect(reconcileLocalReminders).toHaveBeenCalled());

      // Hours offline with the app open: every read fails (the store's watches stay as they were).
      await act(async () => {
        jest.advanceTimersByTime(4 * 60 * 60_000);
      });

      const reminders = jest.mocked(reconcileLocalReminders).mock.calls.at(-1)?.[1] ?? [];
      expect(reminders.length).toBeGreaterThan(0);
      expect(reminders.every((reminder) => reminder.at > Date.now())).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('cancels every fire watch reminder when the module is unavailable', async () => {
    useFireProtectionStore.setState({ availability: 'unavailable' });
    await render(<FireWatchReminders />);
    await waitFor(() => expect(cancelLocalRemindersByPrefix).toHaveBeenCalledWith('fw:'));
    expect(reconcileLocalReminders).not.toHaveBeenCalled();
  });
});
