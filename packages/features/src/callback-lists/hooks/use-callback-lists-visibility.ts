import { FeatureFlagKeys, featureFlagsStore, getFeatureFlagStatus } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { type CallbackListsAvailability, useCallbackListsStore } from '@resgrid/data';
import { useEffect } from 'react';

export type CallbackListsVisibility = 'loading' | 'visible' | 'hidden';

export type CallbackListsFlagStatus = 'unknown' | 'enabled' | 'disabled';

export interface CallbackListsVisibilityInput {
  /** The variant ships Shifts (the lists live under it). */
  hasModule: boolean;
  /** Workforce.Pro and Workforce.HiringAssistant together (unknown until the flags load; an unlisted flag is off). */
  flags: CallbackListsFlagStatus;
  /** What GetMyLists said: unknown until it answers, unavailable after a 404. */
  availability: CallbackListsAvailability;
}

/**
 * Whether this app shows callback lists now: the variant ships Shifts, both flags are on and GetMyLists did not answer 404. Waits while
 * the flags or the first answer are unknown.
 */
export const callbackListsVisibility = ({ hasModule, flags, availability }: CallbackListsVisibilityInput): CallbackListsVisibility => {
  if (!hasModule || flags === 'disabled' || availability === 'unavailable') return 'hidden';

  if (flags === 'unknown') return 'loading';

  return availability === 'available' ? 'visible' : 'loading';
};

/** Workforce.Pro and Workforce.HiringAssistant together: off when either is off, unknown while either is. */
export const callbackListsFlagStatus = (state: Parameters<typeof getFeatureFlagStatus>[0]): CallbackListsFlagStatus => {
  const statuses = [getFeatureFlagStatus(state, FeatureFlagKeys.WorkforcePro), getFeatureFlagStatus(state, FeatureFlagKeys.WorkforceHiringAssistant)];

  if (statuses.includes('disabled')) return 'disabled';

  return statuses.includes('unknown') ? 'unknown' : 'enabled';
};

/** `callbackListsVisibility` for this session; reads My lists (every member's own, the availability probe) while the answer is unknown. */
export function useCallbackListsVisibility(): CallbackListsVisibility {
  const hasModule = useHasModule('shifts');
  const flags = featureFlagsStore(callbackListsFlagStatus);
  const availability = useCallbackListsStore((state) => state.availability);

  useEffect(() => {
    if (hasModule && flags === 'enabled' && availability === 'unknown') void useCallbackListsStore.getState().fetchMyLists();
  }, [hasModule, flags, availability]);

  return callbackListsVisibility({ hasModule, flags, availability });
}
