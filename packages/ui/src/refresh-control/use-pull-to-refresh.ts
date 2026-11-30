import { useCallback, useEffect, useRef, useState } from 'react';

export interface PullToRefresh {
  /** True from the pull until the refresh settles (success or failure): pass it to `RefreshControl`'s `refreshing`. */
  refreshing: boolean;
  onRefresh: () => void;
}

/**
 * A pull to refresh that keeps its indicator up while the refresh runs. `RefreshControl` is controlled: `refreshing={false}` drops
 * the indicator the moment it appears, so the member sees no sign the list is being read.
 */
export function usePullToRefresh(refresh: () => Promise<void>): PullToRefresh {
  const [refreshing, setRefreshing] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void refresh()
      .catch(() => undefined)
      .finally(() => {
        if (mounted.current) setRefreshing(false);
      });
  }, [refresh]);

  return { refreshing, onRefresh };
}
