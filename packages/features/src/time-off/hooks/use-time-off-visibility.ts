import { FeatureFlagKeys, type FeatureFlagStatus, useFeatureFlagStatus } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { type TimeOffAvailability, useTimeOffStore } from '@resgrid/data';
import { useEffect } from 'react';

export type TimeOffVisibility = 'loading' | 'visible' | 'hidden';

export interface TimeOffVisibilityInput {
  /** The variant ships Shifts (time off lives under it). */
  hasModule: boolean;
  /** The department's Shifts.TimeOff flag (unknown until the flags load; an unlisted flag is off). */
  flag: FeatureFlagStatus;
  /** What the TimeOff lists said: unknown until one answers, unavailable after a 404. */
  availability: TimeOffAvailability;
}

/**
 * Whether this app shows time off now: the variant ships Shifts, Shifts.TimeOff is on and no TimeOff list answered 404. Waits
 * while the flag or the first answer is unknown.
 */
export const timeOffVisibility = ({ hasModule, flag, availability }: TimeOffVisibilityInput): TimeOffVisibility => {
  if (!hasModule || flag === 'disabled' || availability === 'unavailable') return 'hidden';

  if (flag === 'unknown') return 'loading';

  return availability === 'available' ? 'visible' : 'loading';
};

/** `timeOffVisibility` for this session; reads the types (the cheapest TimeOff list) while the answer is unknown. */
export function useTimeOffVisibility(): TimeOffVisibility {
  const hasModule = useHasModule('shifts');
  const flag = useFeatureFlagStatus(FeatureFlagKeys.ShiftsTimeOff);
  const availability = useTimeOffStore((state) => state.availability);

  useEffect(() => {
    if (hasModule && flag === 'enabled' && availability === 'unknown') void useTimeOffStore.getState().fetchTypes();
  }, [hasModule, flag, availability]);

  return timeOffVisibility({ hasModule, flag, availability });
}
