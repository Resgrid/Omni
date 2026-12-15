import { FeatureFlagKeys, featureFlagsStore, getFeatureFlagStatus } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { useShiftCoverageStore } from '@resgrid/data';
import { useEffect, useState } from 'react';

export type CoverageVisibility = 'loading' | 'visible' | 'hidden';

export type CoverageFlagStatus = 'unknown' | 'enabled' | 'disabled';

export interface CoverageVisibilityInput {
  hasModule: boolean;
  /** Shifts.Coverage (unknown until the flags load). */
  flags: CoverageFlagStatus;
  status: 'unknown' | 'available' | 'unavailable';
  /** The flag says on while this device last heard "unavailable": access is being read again, so wait instead of hiding. */
  rechecking?: boolean;
}

/**
 * Whether this app shows coverage now: the variant ships Shifts, Shifts.Coverage is on and GetCoverageAccess did not answer 404. Waits
 * while the flag or the first access answer are unknown. Whether the member may read it (CanView) is the screen's to say.
 */
export const coverageVisibility = ({ hasModule, flags, status, rechecking = false }: CoverageVisibilityInput): CoverageVisibility => {
  if (!hasModule || flags === 'disabled') return 'hidden';

  // A stored "unavailable" is only rechecked once the flag says on: until it loads, wait instead of sending the member home.
  if (flags === 'unknown') return 'loading';

  if (status === 'unavailable') return rechecking ? 'loading' : 'hidden';

  return status === 'unknown' ? 'loading' : 'visible';
};

export const coverageFlagStatus = (state: Parameters<typeof getFeatureFlagStatus>[0]): CoverageFlagStatus => getFeatureFlagStatus(state, FeatureFlagKeys.ShiftsCoverage);

/**
 * `coverageVisibility` for this session. Reads GetCoverageAccess while the answer is unknown, and once more when the flag is on but the
 * device last heard "unavailable". A recheck that fails (offline, a server error) is no answer: the gate keeps waiting and offers its
 * retry.
 */
export function useCoverageVisibility(): CoverageVisibility {
  const hasModule = useHasModule('shifts');
  const flags = featureFlagsStore(coverageFlagStatus);
  const status = useShiftCoverageStore((state) => state.status);
  const accessFailed = useShiftCoverageStore((state) => (state.errors.access ?? null) !== null);
  const accessLoading = useShiftCoverageStore((state) => state.loading.access === true);
  const [recheck, setRecheck] = useState<'idle' | 'running' | 'done'>('idle');
  const stale = hasModule && flags === 'enabled' && status === 'unavailable';
  const visibility = coverageVisibility({ hasModule, flags, status, rechecking: stale && (recheck !== 'done' || accessFailed || accessLoading) });

  useEffect(() => {
    if (hasModule && flags === 'enabled' && status === 'unknown') void useShiftCoverageStore.getState().fetchAccess();
  }, [hasModule, flags, status]);

  useEffect(() => {
    if (!stale || recheck !== 'idle') return;
    setRecheck('running');
    void useShiftCoverageStore
      .getState()
      .fetchAccess({ bypassCache: true })
      .finally(() => setRecheck('done'));
  }, [stale, recheck]);

  return visibility;
}
