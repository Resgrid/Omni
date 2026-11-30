import { FeatureFlagKeys, featureFlagsStore, getFeatureFlagStatus } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { useShiftLogsStore } from '@resgrid/data';
import { useEffect, useState } from 'react';

export type ShiftLogsVisibility = 'loading' | 'visible' | 'hidden';

export type ShiftLogsFlagStatus = 'unknown' | 'enabled' | 'disabled';

export interface ShiftLogsVisibilityInput {
  hasModule: boolean;
  /** Workforce.Pro and Workforce.ShiftLog together (unknown until the flags load). */
  flags: ShiftLogsFlagStatus;
  availability: 'unknown' | 'available' | 'unavailable';
  /** The flags say on while this device last heard "unavailable": access is being read again, so wait instead of hiding. */
  rechecking?: boolean;
}

/**
 * Whether this app shows shift logs now: the variant ships the module, both flags are on and ShiftLogs/GetAccess (or a read) did not
 * say unavailable. Waits while the flags or the first access answer are unknown.
 */
export const shiftLogsVisibility = ({ hasModule, flags, availability, rechecking = false }: ShiftLogsVisibilityInput): ShiftLogsVisibility => {
  if (!hasModule || flags === 'disabled') return 'hidden';

  // A stored "unavailable" is only rechecked once the flags say on: until they load, wait instead of sending the member home.
  if (flags === 'unknown') return 'loading';

  if (availability === 'unavailable') return rechecking ? 'loading' : 'hidden';

  return availability === 'unknown' ? 'loading' : 'visible';
};

/** Workforce.Pro and Workforce.ShiftLog together: off when either is off, unknown while either is. */
export const shiftLogsFlagStatus = (state: Parameters<typeof getFeatureFlagStatus>[0]): ShiftLogsFlagStatus => {
  const statuses = [getFeatureFlagStatus(state, FeatureFlagKeys.WorkforcePro), getFeatureFlagStatus(state, FeatureFlagKeys.WorkforceShiftLog)];

  if (statuses.includes('disabled')) return 'disabled';

  return statuses.includes('unknown') ? 'unknown' : 'enabled';
};

/**
 * `shiftLogsVisibility` for this session. Reads ShiftLogs/GetAccess while the answer is unknown, and once more when the flags are on
 * but the device last heard "unavailable" (a stored answer must not hide a module the department has since turned on). A recheck
 * that fails (offline, a server error) is no answer: the gate keeps waiting and offers its retry instead of redirecting.
 */
export function useShiftLogsVisibility(): ShiftLogsVisibility {
  const hasModule = useHasModule('shift-logs');
  const flags = featureFlagsStore(shiftLogsFlagStatus);
  const availability = useShiftLogsStore((state) => state.availability);
  const accessFailed = useShiftLogsStore((state) => (state.errors.access ?? null) !== null);
  // A retry from the gate clears the error when it leaves: while it is out the module is still being read again.
  const accessLoading = useShiftLogsStore((state) => state.loading.access === true);
  const [recheck, setRecheck] = useState<'idle' | 'running' | 'done'>('idle');
  const stale = hasModule && flags === 'enabled' && availability === 'unavailable';
  const visibility = shiftLogsVisibility({ hasModule, flags, availability, rechecking: stale && (recheck !== 'done' || accessFailed || accessLoading) });

  useEffect(() => {
    if (hasModule && flags === 'enabled' && availability === 'unknown') void useShiftLogsStore.getState().fetchAccess();
  }, [hasModule, flags, availability]);

  useEffect(() => {
    if (!stale || recheck !== 'idle') return;
    setRecheck('running');
    void useShiftLogsStore
      .getState()
      .fetchAccess({ bypassCache: true })
      .finally(() => setRecheck('done'));
  }, [stale, recheck]);

  return visibility;
}
