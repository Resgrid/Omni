import { useFeatureFlagStatus } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { useFireProtectionStore } from '@resgrid/data';
import { useEffect } from 'react';

import { FIRE_WATCH_FLAG, type FireWatchVisibility, fireWatchVisibility } from '../lib/watch-format';

/**
 * Whether this app shows fire protection now (`fireWatchVisibility`): the variant ships the module, the department flag is on
 * and the board did not answer 404 / 402. With the flag on and no answer yet, it reads the board once.
 */
export function useFireWatchVisibility(): FireWatchVisibility {
  const hasModule = useHasModule('fire-watch');
  const flag = useFeatureFlagStatus(FIRE_WATCH_FLAG);
  const availability = useFireProtectionStore((state) => state.availability);
  const visibility = hasModule ? fireWatchVisibility(flag, availability) : 'hidden';

  useEffect(() => {
    if (hasModule && flag === 'enabled' && availability === 'unknown') void useFireProtectionStore.getState().fetchBoard();
  }, [hasModule, flag, availability]);

  return visibility;
}
