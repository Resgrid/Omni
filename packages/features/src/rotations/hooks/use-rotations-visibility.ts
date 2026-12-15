import { FeatureFlagKeys, featureFlagsStore, getFeatureFlagStatus } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { useRotationsStore } from '@resgrid/data';
import { useEffect, useState } from 'react';

export type RotationsVisibility = 'loading' | 'visible' | 'hidden';

export type RotationsFlagStatus = 'unknown' | 'enabled' | 'disabled';

export interface RotationsVisibilityInput {
  hasModule: boolean;
  /** Shifts.Rotations (unknown until the flags load). */
  flags: RotationsFlagStatus;
  availability: 'unknown' | 'available' | 'unavailable';
  /** The flag says on while this device last heard "unavailable": access is being read again, so wait instead of hiding. */
  rechecking?: boolean;
}

/**
 * Whether this app shows rotations now: the variant ships Shifts, Shifts.Rotations is on and GetRotationAccess did not answer 404. Waits
 * while the flag or the first access answer are unknown.
 */
export const rotationsVisibility = ({ hasModule, flags, availability, rechecking = false }: RotationsVisibilityInput): RotationsVisibility => {
  if (!hasModule || flags === 'disabled') return 'hidden';

  // A stored "unavailable" is only rechecked once the flag says on: until it loads, wait instead of sending the member home.
  if (flags === 'unknown') return 'loading';

  if (availability === 'unavailable') return rechecking ? 'loading' : 'hidden';

  return availability === 'unknown' ? 'loading' : 'visible';
};

export const rotationsFlagStatus = (state: Parameters<typeof getFeatureFlagStatus>[0]): RotationsFlagStatus => getFeatureFlagStatus(state, FeatureFlagKeys.ShiftsRotations);

/**
 * `rotationsVisibility` for this session. Reads GetRotationAccess while the answer is unknown, and once more when the flag is on but the
 * device last heard "unavailable". A recheck that fails (offline, a server error) is no answer: the gate keeps waiting and offers its retry.
 */
export function useRotationsVisibility(): RotationsVisibility {
  const hasModule = useHasModule('shifts');
  const flags = featureFlagsStore(rotationsFlagStatus);
  const availability = useRotationsStore((state) => state.availability);
  const accessFailed = useRotationsStore((state) => (state.errors.access ?? null) !== null);
  const accessLoading = useRotationsStore((state) => state.loading.access === true);
  const [recheck, setRecheck] = useState<'idle' | 'running' | 'done'>('idle');
  const stale = hasModule && flags === 'enabled' && availability === 'unavailable';
  const visibility = rotationsVisibility({ hasModule, flags, availability, rechecking: stale && (recheck !== 'done' || accessFailed || accessLoading) });

  useEffect(() => {
    if (hasModule && flags === 'enabled' && availability === 'unknown') void useRotationsStore.getState().fetchAccess();
  }, [hasModule, flags, availability]);

  useEffect(() => {
    if (!stale || recheck !== 'idle') return;
    setRecheck('running');
    void useRotationsStore
      .getState()
      .fetchAccess({ bypassCache: true })
      .finally(() => setRecheck('done'));
  }, [stale, recheck]);

  return visibility;
}
