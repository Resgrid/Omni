import { FeatureFlagKeys, featureFlagsStore, getFeatureFlagStatus } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { useTimecardsStore } from '@resgrid/data';
import { useEffect, useState } from 'react';

export type TimecardsVisibility = 'loading' | 'visible' | 'hidden';

export type TimecardsFlagStatus = 'unknown' | 'enabled' | 'disabled';

export interface TimecardsVisibilityInput {
  hasModule: boolean;
  /** Workforce.Pro and Workforce.Timecards together (unknown until the flags load). */
  flags: TimecardsFlagStatus;
  availability: 'unknown' | 'available' | 'unavailable';
  /** The flags say on while this device last heard "unavailable": access is being read again, so wait instead of hiding. */
  rechecking?: boolean;
}

/**
 * Whether this app shows time and pay now: the variant ships the module, both flags are on and TimePay/GetAccess (or a read) did not
 * say unavailable. Waits while the flags or the first access answer are unknown.
 */
export const timecardsVisibility = ({ hasModule, flags, availability, rechecking = false }: TimecardsVisibilityInput): TimecardsVisibility => {
  if (!hasModule || flags === 'disabled') return 'hidden';

  // A stored "unavailable" is only rechecked once the flags say on: until they load, wait instead of sending the member home.
  if (flags === 'unknown') return 'loading';

  if (availability === 'unavailable') return rechecking ? 'loading' : 'hidden';

  return availability === 'unknown' ? 'loading' : 'visible';
};

/** Workforce.Pro and Workforce.Timecards together: off when either is off, unknown while either is. */
export const timecardsFlagStatus = (state: Parameters<typeof getFeatureFlagStatus>[0]): TimecardsFlagStatus => {
  const statuses = [getFeatureFlagStatus(state, FeatureFlagKeys.WorkforcePro), getFeatureFlagStatus(state, FeatureFlagKeys.WorkforceTimecards)];

  if (statuses.includes('disabled')) return 'disabled';

  return statuses.includes('unknown') ? 'unknown' : 'enabled';
};

/**
 * `timecardsVisibility` for this session. Reads TimePay/GetAccess while the answer is unknown, and once more when the flags are on but
 * the device last heard "unavailable" (a stored answer must not hide a module the department has since turned on). A recheck that
 * fails (offline, a server error) is no answer: the gate keeps waiting and offers its retry instead of redirecting.
 */
export function useTimecardsVisibility(): TimecardsVisibility {
  const hasModule = useHasModule('timecards');
  const flags = featureFlagsStore(timecardsFlagStatus);
  const availability = useTimecardsStore((state) => state.availability);
  const accessFailed = useTimecardsStore((state) => (state.errors.access ?? null) !== null);
  // A retry from the gate clears the error when it leaves: while it is out the module is still being read again.
  const accessLoading = useTimecardsStore((state) => state.loading.access === true);
  const [recheck, setRecheck] = useState<'idle' | 'running' | 'done'>('idle');
  const stale = hasModule && flags === 'enabled' && availability === 'unavailable';
  const visibility = timecardsVisibility({ hasModule, flags, availability, rechecking: stale && (recheck !== 'done' || accessFailed || accessLoading) });

  useEffect(() => {
    if (hasModule && flags === 'enabled' && availability === 'unknown') void useTimecardsStore.getState().fetchAccess();
  }, [hasModule, flags, availability]);

  useEffect(() => {
    if (!stale || recheck !== 'idle') return;
    setRecheck('running');
    void useTimecardsStore
      .getState()
      .fetchAccess({ bypassCache: true })
      .finally(() => setRecheck('done'));
  }, [stale, recheck]);

  return visibility;
}
