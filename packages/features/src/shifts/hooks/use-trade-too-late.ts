import { featureFlagsStore } from '@resgrid/auth';
import { useTradeLedgerStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { tradeLedgerFlagStatus } from '@resgrid/features/trade-ledger';
import type { ShiftDayResultData } from '@resgrid/models';
import { useEffect } from 'react';

import { canRequestTradeForDay, getTradeCutoffMs } from '../lib/shift-rules';
import { useRerenderAt } from './use-rerender-at';

/**
 * Whether the department's trade rules (Shifts SM4, `LeadTimeHours`) no longer take a trade request for the day, checked again when the
 * cutoff passes. Reads the rules each time a day the caller could trade opens. False while they are unknown (not read yet, offline, the
 * trade ledger off): the server still refuses a late request and says why.
 */
export function useTradeTooLate(day: ShiftDayResultData | null | undefined): boolean {
  const timeZone = useDepartmentTimeZone();
  const enabled = featureFlagsStore((state) => tradeLedgerFlagStatus(state) === 'enabled');
  const leadTimeHours = useTradeLedgerStore((state) => state.rules?.LeadTimeHours);
  const shiftDayId = day?.ShiftDayId;
  const needsRules = enabled && !!day && canRequestTradeForDay(day);
  const cutoff = day && enabled ? getTradeCutoffMs(day, leadTimeHours, timeZone) : null;

  useEffect(() => {
    if (needsRules) void useTradeLedgerStore.getState().fetchRules({ bypassCache: true });
  }, [needsRules, shiftDayId]);

  useRerenderAt(cutoff);

  return cutoff !== null && cutoff < Date.now();
}
