import { getActiveVariant } from '@resgrid/config';
import { Loading } from '@resgrid/ui';
import { type Href, Redirect } from 'expo-router';
import React from 'react';

import { useShiftsWorkspaceVisibility } from '../hooks/use-shifts-workspace';

export interface ShiftsWorkspaceGateProps {
  children: React.ReactNode;
  /** Where a hidden workspace route goes; defaults to the variant's home route. */
  homeHref?: string;
}

const variantHome = (): string => {
  try {
    return getActiveVariant().shell.homeRoute;
  } catch {
    return '/';
  }
};

/**
 * Wraps a Shifts SM2 workspace route (day board, desk day rosters, on duty, unit crew): renders while `Shifts.Workspace` is on, waits while
 * the flags load and sends the member home when it is off (a deep link or a stale menu entry never shows a screen the department lacks).
 */
export const ShiftsWorkspaceGate: React.FC<ShiftsWorkspaceGateProps> = ({ children, homeHref }) => {
  const visibility = useShiftsWorkspaceVisibility();

  if (visibility === 'hidden') {
    // SAFETY: the home route is the variant manifest's own `shell.homeRoute` (zod-validated), or a caller's static path.
    return <Redirect href={(homeHref ?? variantHome()) as Href} />;
  }

  return visibility === 'loading' ? <Loading testID="shifts-workspace-gate-loading" /> : <>{children}</>;
};
