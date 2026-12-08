import { FeatureFlagKeys, type FeatureFlagStatus, useFeatureFlagStatus } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { type RecallsAvailability, useRecallsStore } from '@resgrid/data';
import { useEffect } from 'react';

export type RecallVisibility = 'loading' | 'visible' | 'hidden';

export interface RecallVisibilityInput {
  /** The variant ships Shifts (recall lives under it). */
  hasModule: boolean;
  /** The department's Shifts.Recall flag (unknown until the flags load; an unlisted flag is off). */
  flag: FeatureFlagStatus;
  /** What GetMyRecalls said: unknown until it answers, unavailable after a 404. */
  availability: RecallsAvailability;
}

/**
 * Whether this app shows recall now: the variant ships Shifts, Shifts.Recall is on and GetMyRecalls did not answer 404. Waits while the
 * flag or the first answer is unknown.
 */
export const recallVisibility = ({ hasModule, flag, availability }: RecallVisibilityInput): RecallVisibility => {
  if (!hasModule || flag === 'disabled' || availability === 'unavailable') return 'hidden';

  if (flag === 'unknown') return 'loading';

  return availability === 'available' ? 'visible' : 'loading';
};

/** `recallVisibility` for this session; reads My recalls (every member's own list, the availability probe) while the answer is unknown. */
export function useRecallVisibility(): RecallVisibility {
  const hasModule = useHasModule('shifts');
  const flag = useFeatureFlagStatus(FeatureFlagKeys.ShiftsRecall);
  const availability = useRecallsStore((state) => state.availability);

  useEffect(() => {
    if (hasModule && flag === 'enabled' && availability === 'unknown') void useRecallsStore.getState().fetchMyRecalls();
  }, [hasModule, flag, availability]);

  return recallVisibility({ hasModule, flag, availability });
}
