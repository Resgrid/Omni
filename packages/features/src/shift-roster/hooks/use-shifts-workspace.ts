import { FeatureFlagKeys, type FeatureFlagStatus, useFeatureFlagStatus } from '@resgrid/auth';

/** Whether the Shifts SM2 workspace screens show: unknown until the flags load, hidden while `Shifts.Workspace` is off (unknown = off). */
export type ShiftsWorkspaceVisibility = 'loading' | 'visible' | 'hidden';

/** The workspace visibility for a flag status (pure, for tests and the gate). */
export const shiftsWorkspaceVisibility = (flag: FeatureFlagStatus): ShiftsWorkspaceVisibility => (flag === 'enabled' ? 'visible' : flag === 'disabled' ? 'hidden' : 'loading');

/**
 * The Shifts SM2 workspace flag (`Shifts.Workspace`, Core M0455, a staged rollout): the calendar's week and agenda views and tablet split,
 * the day board, Dispatch's on-duty and desk day rosters, the Unit crew view and BigBoard's shift roster panel.
 */
export function useShiftsWorkspaceVisibility(): ShiftsWorkspaceVisibility {
  return shiftsWorkspaceVisibility(useFeatureFlagStatus(FeatureFlagKeys.ShiftsWorkspace));
}

/** True only once the flag is known to be on (a screen part that just hides itself while off or unknown). */
export const useShiftsWorkspaceEnabled = (): boolean => useShiftsWorkspaceVisibility() === 'visible';
