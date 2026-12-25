import { getConfig } from '@resgrid/api';
import { useAuthStore } from '@resgrid/auth';
import { resetAppLifecycleForTests, startAppLifecycle } from '@resgrid/core';
import { AppState, type AppStateStatus } from 'react-native';

import { resetShellRuntimeForTests, setShellRuntime } from '../../runtime/runtime-holder';
import { getShellState, resetShellStateForTests, setShellState } from '../../runtime/shell-state';
import {
  CONFIG_RETRY_BASE_MS,
  CONFIG_RETRY_MAX_MS,
  endConfigRecovery,
  loadDepartmentConfig,
  recoverDepartmentConfig,
  resetDepartmentConfigForTests,
  scheduleConfigRecovery,
  watchForegroundForConfig,
} from '../department-config';

jest.mock('@resgrid/api', () => ({ ...jest.requireActual('@resgrid/api'), getConfig: jest.fn() }));

const mockIsOnline = jest.fn(() => true);
const signedOut = useAuthStore.getState();

// SAFETY: only the fields the shell reads here.
const config = (eventingUrl: string) => ({ Data: { EventingUrl: eventingUrl } }) as never;

describe('department config recovery', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Math, 'random').mockReturnValue(0);
    jest.mocked(getConfig).mockReset().mockRejectedValue(new Error('bad gateway'));
    mockIsOnline.mockReturnValue(true);
    resetShellStateForTests();
    resetShellRuntimeForTests();
    resetDepartmentConfigForTests();
    // SAFETY: the config load uses only the API context and the connectivity.
    setShellRuntime({ auth: { context: {} } as never, offline: { connectivity: { isOnline: mockIsOnline } } as never });
    useAuthStore.setState({ status: 'signedIn', accessToken: 'token', refreshToken: 'refresh', userId: 'user-1' });
  });

  afterEach(() => {
    resetDepartmentConfigForTests();
    useAuthStore.setState(signedOut, true);
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('asks again on a growing wait until the config arrives, then stops', async () => {
    await loadDepartmentConfig();
    scheduleConfigRecovery();
    await jest.advanceTimersByTimeAsync(CONFIG_RETRY_BASE_MS);
    expect(getConfig).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(CONFIG_RETRY_BASE_MS);
    expect(getConfig).toHaveBeenCalledTimes(2);

    jest.mocked(getConfig).mockResolvedValue(config('https://events.example.com/'));
    await jest.advanceTimersByTimeAsync(CONFIG_RETRY_BASE_MS);
    expect(getConfig).toHaveBeenCalledTimes(3);
    expect(getShellState().departmentConfig?.EventingUrl).toBe('https://events.example.com/');

    await jest.advanceTimersByTimeAsync(CONFIG_RETRY_MAX_MS * 2);
    expect(getConfig).toHaveBeenCalledTimes(3);
  });

  it('shares one request between callers and asks for nothing when a config is there', async () => {
    await Promise.all([recoverDepartmentConfig(), recoverDepartmentConfig()]);
    expect(getConfig).toHaveBeenCalledTimes(1);

    // SAFETY: as above.
    setShellState({ departmentConfig: { EventingUrl: 'https://events.example.com/' } as never });
    await recoverDepartmentConfig();
    expect(getConfig).toHaveBeenCalledTimes(1);
  });

  it('leaves it to the reconnect while offline', async () => {
    mockIsOnline.mockReturnValue(false);
    scheduleConfigRecovery();
    await jest.advanceTimersByTimeAsync(CONFIG_RETRY_MAX_MS);
    expect(getConfig).not.toHaveBeenCalled();
  });

  it('asks at once when the member returns to the app', async () => {
    let changeAppState: (state: AppStateStatus) => void = () => undefined;

    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
      changeAppState = listener;

      // SAFETY: the code under test only calls `remove`.
      return { remove: jest.fn() } as never;
    });
    resetAppLifecycleForTests();
    startAppLifecycle();
    watchForegroundForConfig();
    changeAppState('background');
    await jest.advanceTimersByTimeAsync(1_000);
    expect(getConfig).not.toHaveBeenCalled();
    changeAppState('active');
    await jest.advanceTimersByTimeAsync(1_000);
    expect(getConfig).toHaveBeenCalledTimes(1);
    resetAppLifecycleForTests();
  });

  it('ends with the session: no more retries, and a late answer is dropped', async () => {
    let answer: (value: never) => void = () => undefined;
    jest.mocked(getConfig).mockReturnValueOnce(
      new Promise<never>((resolve) => {
        answer = resolve;
      })
    );
    const pending = recoverDepartmentConfig();
    endConfigRecovery();
    answer(config('https://previous.example.com/'));
    await pending;
    expect(getShellState().departmentConfig).toBeNull();

    await jest.advanceTimersByTimeAsync(CONFIG_RETRY_MAX_MS * 2);
    expect(getConfig).toHaveBeenCalledTimes(1);
  });
});
