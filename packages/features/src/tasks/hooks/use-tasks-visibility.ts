import { FeatureFlagKeys, featureFlagsStore, getFeatureFlagStatus, securityStore } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { useTasksStore } from '@resgrid/data';
import { useEffect, useState } from 'react';

export type TasksVisibility = 'loading' | 'visible' | 'hidden';

export interface TasksVisibilityInput {
  hasModule: boolean;
  /** Workforce.Pro and Workforce.Tasks together (unknown until the flags load). */
  flags: 'unknown' | 'enabled' | 'disabled';
  /** The rights' `TasksOffered`; undefined from a server that predates it. */
  tasksOffered: boolean | undefined;
  availability: 'unknown' | 'available' | 'unavailable';
  /**
   * The rights say offered while this device last heard "unavailable" (the department turned Tasks on since): Tasks/GetAccess is
   * being read again, so wait for it instead of hiding the module.
   */
  rechecking?: boolean;
}

/**
 * Whether this app shows Tasks now: the variant ships the module, both flags are on, the rights do not say "not offered" and
 * Tasks/GetAccess (or a list) did not say unavailable. Waits while the flags or the first access answer are unknown.
 */
export const tasksVisibility = ({ hasModule, flags, tasksOffered, availability, rechecking = false }: TasksVisibilityInput): TasksVisibility => {
  if (!hasModule || flags === 'disabled' || tasksOffered === false) return 'hidden';

  // A stored "unavailable" is only rechecked once the flags say on: until they load, wait instead of sending the member home.
  if (flags === 'unknown') return 'loading';

  if (availability === 'unavailable') return rechecking ? 'loading' : 'hidden';

  return availability === 'unknown' ? 'loading' : 'visible';
};

const combinedFlagStatus = (state: Parameters<typeof getFeatureFlagStatus>[0]): 'unknown' | 'enabled' | 'disabled' => {
  const statuses = [getFeatureFlagStatus(state, FeatureFlagKeys.WorkforcePro), getFeatureFlagStatus(state, FeatureFlagKeys.WorkforceTasks)];

  if (statuses.includes('disabled')) return 'disabled';

  return statuses.includes('unknown') ? 'unknown' : 'enabled';
};

/**
 * `tasksVisibility` for this session. Reads Tasks/GetAccess while the answer is unknown, and once more when the rights say
 * offered but the device last heard "unavailable" (a stored answer must not hide a module the department has since turned on).
 * A recheck that fails (offline, a server error) is no answer: the gate keeps waiting and offers its retry instead of redirecting.
 */
export function useTasksVisibility(): TasksVisibility {
  const hasModule = useHasModule('tasks');
  const flags = featureFlagsStore(combinedFlagStatus);
  const tasksOffered = securityStore((state) => state.rights?.TasksOffered);
  const availability = useTasksStore((state) => state.availability);
  const accessFailed = useTasksStore((state) => (state.errors.access ?? null) !== null);
  // A retry from the gate clears the error when it leaves: while it is out the module is still being read again.
  const accessLoading = useTasksStore((state) => state.loading.access === true);
  const [recheck, setRecheck] = useState<'idle' | 'running' | 'done'>('idle');
  const stale = hasModule && flags === 'enabled' && tasksOffered === true && availability === 'unavailable';
  const visibility = tasksVisibility({ hasModule, flags, tasksOffered, availability, rechecking: stale && (recheck !== 'done' || accessFailed || accessLoading) });

  useEffect(() => {
    if (hasModule && flags === 'enabled' && tasksOffered !== false && availability === 'unknown') void useTasksStore.getState().fetchAccess();
  }, [hasModule, flags, tasksOffered, availability]);

  useEffect(() => {
    if (!stale || recheck !== 'idle') return;
    setRecheck('running');
    void useTasksStore
      .getState()
      .fetchAccess({ bypassCache: true })
      .finally(() => setRecheck('done'));
  }, [stale, recheck]);

  return visibility;
}
