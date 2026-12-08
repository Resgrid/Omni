import { FeatureFlagKeys, featureFlagsStore, getFeatureFlagStatus } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { useAvailabilityStore } from '@resgrid/data';
import { useEffect, useState } from 'react';

export type AvailabilityVisibility = 'loading' | 'visible' | 'hidden';

export type AvailabilityFlagStatus = 'unknown' | 'enabled' | 'disabled';

export interface AvailabilityVisibilityInput {
  hasModule: boolean;
  /** Shifts.Availability (unknown until the flags load). */
  flags: AvailabilityFlagStatus;
  status: 'unknown' | 'available' | 'unavailable';
  /** The flag says on while this device last heard "unavailable": access is being read again, so wait instead of hiding. */
  rechecking?: boolean;
}

/**
 * Whether this app shows availability now: the variant ships Shifts, Shifts.Availability is on and GetAvailabilityAccess did not answer
 * 404. Waits while the flag or the first access answer are unknown.
 */
export const availabilityVisibility = ({ hasModule, flags, status, rechecking = false }: AvailabilityVisibilityInput): AvailabilityVisibility => {
  if (!hasModule || flags === 'disabled') return 'hidden';

  // A stored "unavailable" is only rechecked once the flag says on: until it loads, wait instead of sending the member home.
  if (flags === 'unknown') return 'loading';

  if (status === 'unavailable') return rechecking ? 'loading' : 'hidden';

  return status === 'unknown' ? 'loading' : 'visible';
};

export const availabilityFlagStatus = (state: Parameters<typeof getFeatureFlagStatus>[0]): AvailabilityFlagStatus => getFeatureFlagStatus(state, FeatureFlagKeys.ShiftsAvailability);

/**
 * `availabilityVisibility` for this session. Reads GetAvailabilityAccess while the answer is unknown, and once more when the flag is on
 * but the device last heard "unavailable". A recheck that fails (offline, a server error) is no answer: the gate keeps waiting and offers
 * its retry.
 */
export function useAvailabilityVisibility(): AvailabilityVisibility {
  const hasModule = useHasModule('shifts');
  const flags = featureFlagsStore(availabilityFlagStatus);
  const status = useAvailabilityStore((state) => state.status);
  const accessFailed = useAvailabilityStore((state) => (state.errors.access ?? null) !== null);
  const accessLoading = useAvailabilityStore((state) => state.loading.access === true);
  const [recheck, setRecheck] = useState<'idle' | 'running' | 'done'>('idle');
  const stale = hasModule && flags === 'enabled' && status === 'unavailable';
  const visibility = availabilityVisibility({ hasModule, flags, status, rechecking: stale && (recheck !== 'done' || accessFailed || accessLoading) });

  useEffect(() => {
    if (hasModule && flags === 'enabled' && status === 'unknown') void useAvailabilityStore.getState().fetchAccess();
  }, [hasModule, flags, status]);

  useEffect(() => {
    if (!stale || recheck !== 'idle') return;
    setRecheck('running');
    void useAvailabilityStore
      .getState()
      .fetchAccess({ bypassCache: true })
      .finally(() => setRecheck('done'));
  }, [stale, recheck]);

  return visibility;
}
