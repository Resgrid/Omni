import { act, renderHook } from '@testing-library/react-native';

import { usePullToRefresh } from '../use-pull-to-refresh';

describe('usePullToRefresh', () => {
  it('keeps the indicator up until the refresh settles, then drops it', async () => {
    let settle: () => void = () => undefined;

    const refresh = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        })
    );

    const { result } = await renderHook(() => usePullToRefresh(refresh));

    expect(result.current.refreshing).toBe(false);
    await act(() => {
      result.current.onRefresh();
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(result.current.refreshing).toBe(true);

    await act(async () => {
      settle();
    });
    expect(result.current.refreshing).toBe(false);
  });

  it('drops the indicator when the refresh fails too', async () => {
    const { result } = await renderHook(() => usePullToRefresh(async () => Promise.reject(new Error('offline'))));

    await act(async () => {
      result.current.onRefresh();
    });
    expect(result.current.refreshing).toBe(false);
  });
});
