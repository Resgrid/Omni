import { FeatureFlagKeys, featureFlagsStore, getFeatureFlagStatus } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { useShiftBidsStore } from '@resgrid/data';
import { useEffect, useState } from 'react';

export type ShiftBidsVisibility = 'loading' | 'visible' | 'hidden';

export type ShiftBidsFlagStatus = 'unknown' | 'enabled' | 'disabled';

export interface ShiftBidsVisibilityInput {
  hasModule: boolean;
  /** Workforce.Pro and Workforce.Bids together (unknown until the flags load). */
  flags: ShiftBidsFlagStatus;
  /** ShiftBids/GetAccess: available when it says offered. */
  availability: 'unknown' | 'available' | 'unavailable';
  /** The flags say on while this device last heard "not offered": access is being read again, so wait instead of hiding. */
  rechecking?: boolean;
}

/**
 * Whether this app shows bids now: the variant ships the module, both flags are on and ShiftBids/GetAccess says offered. Waits while the
 * flags or the first access answer are unknown.
 */
export const shiftBidsVisibility = ({ hasModule, flags, availability, rechecking = false }: ShiftBidsVisibilityInput): ShiftBidsVisibility => {
  if (!hasModule || flags === 'disabled') return 'hidden';

  // A stored "not offered" is only rechecked once the flags say on: until they load, wait instead of sending the member home.
  if (flags === 'unknown') return 'loading';

  if (availability === 'unavailable') return rechecking ? 'loading' : 'hidden';

  return availability === 'unknown' ? 'loading' : 'visible';
};

/** Workforce.Pro and Workforce.Bids together: off when either is off, unknown while either is. */
export const shiftBidsFlagStatus = (state: Parameters<typeof getFeatureFlagStatus>[0]): ShiftBidsFlagStatus => {
  const statuses = [getFeatureFlagStatus(state, FeatureFlagKeys.WorkforcePro), getFeatureFlagStatus(state, FeatureFlagKeys.WorkforceBids)];

  if (statuses.includes('disabled')) return 'disabled';

  return statuses.includes('unknown') ? 'unknown' : 'enabled';
};

/**
 * `shiftBidsVisibility` for this session. Reads ShiftBids/GetAccess while the answer is unknown, and once more when the flags are on but
 * this session last heard "not offered" (the department may have turned bids on since). A recheck that fails (offline, a server error) is
 * no answer: the gate keeps waiting and offers its retry instead of redirecting.
 */
export function useShiftBidsVisibility(): ShiftBidsVisibility {
  const hasModule = useHasModule('shift-bids');
  const flags = featureFlagsStore(shiftBidsFlagStatus);
  const availability = useShiftBidsStore((state) => state.availability);
  const accessFailed = useShiftBidsStore((state) => (state.errors.access ?? null) !== null);
  const accessLoading = useShiftBidsStore((state) => state.loading.access === true);
  const [recheck, setRecheck] = useState<'idle' | 'running' | 'done'>('idle');
  const stale = hasModule && flags === 'enabled' && availability === 'unavailable';
  const visibility = shiftBidsVisibility({ hasModule, flags, availability, rechecking: stale && (recheck !== 'done' || accessFailed || accessLoading) });

  useEffect(() => {
    if (hasModule && flags === 'enabled' && availability === 'unknown') void useShiftBidsStore.getState().fetchAccess();
  }, [hasModule, flags, availability]);

  useEffect(() => {
    if (!stale || recheck !== 'idle') return;
    setRecheck('running');
    void useShiftBidsStore
      .getState()
      .fetchAccess({ bypassCache: true })
      .finally(() => setRecheck('done'));
  }, [stale, recheck]);

  return visibility;
}
