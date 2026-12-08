import { FeatureFlagKeys, featureFlagsStore, getFeatureFlagStatus } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { useTradeLedgerStore } from '@resgrid/data';
import { useEffect, useState } from 'react';

export type TradeLedgerVisibility = 'loading' | 'visible' | 'hidden';

export type TradeLedgerFlagStatus = 'unknown' | 'enabled' | 'disabled';

export interface TradeLedgerVisibilityInput {
  hasModule: boolean;
  /** Shifts.TradeLedger (unknown until the flags load). */
  flags: TradeLedgerFlagStatus;
  availability: 'unknown' | 'available' | 'unavailable';
  /** The flag says on while this device last heard "unavailable": access is being read again, so wait instead of hiding. */
  rechecking?: boolean;
}

/**
 * Whether this app shows the trade ledger now: the variant ships Shifts, Shifts.TradeLedger is on and GetTradeLedgerAccess did not answer
 * 404. Waits while the flag or the first access answer are unknown.
 */
export const tradeLedgerVisibility = ({ hasModule, flags, availability, rechecking = false }: TradeLedgerVisibilityInput): TradeLedgerVisibility => {
  if (!hasModule || flags === 'disabled') return 'hidden';

  // A stored "unavailable" is only rechecked once the flag says on: until it loads, wait instead of sending the member home.
  if (flags === 'unknown') return 'loading';

  if (availability === 'unavailable') return rechecking ? 'loading' : 'hidden';

  return availability === 'unknown' ? 'loading' : 'visible';
};

export const tradeLedgerFlagStatus = (state: Parameters<typeof getFeatureFlagStatus>[0]): TradeLedgerFlagStatus => getFeatureFlagStatus(state, FeatureFlagKeys.ShiftsTradeLedger);

/**
 * `tradeLedgerVisibility` for this session. Reads GetTradeLedgerAccess while the answer is unknown, and once more when the flag is on but the
 * device last heard "unavailable". A recheck that fails (offline, a server error) is no answer: the gate keeps waiting and offers its retry.
 */
export function useTradeLedgerVisibility(): TradeLedgerVisibility {
  const hasModule = useHasModule('shifts');
  const flags = featureFlagsStore(tradeLedgerFlagStatus);
  const availability = useTradeLedgerStore((state) => state.availability);
  const accessFailed = useTradeLedgerStore((state) => (state.errors.access ?? null) !== null);
  const accessLoading = useTradeLedgerStore((state) => state.loading.access === true);
  const [recheck, setRecheck] = useState<'idle' | 'running' | 'done'>('idle');
  const stale = hasModule && flags === 'enabled' && availability === 'unavailable';
  const visibility = tradeLedgerVisibility({ hasModule, flags, availability, rechecking: stale && (recheck !== 'done' || accessFailed || accessLoading) });

  useEffect(() => {
    if (hasModule && flags === 'enabled' && availability === 'unknown') void useTradeLedgerStore.getState().fetchAccess();
  }, [hasModule, flags, availability]);

  useEffect(() => {
    if (!stale || recheck !== 'idle') return;
    setRecheck('running');
    void useTradeLedgerStore
      .getState()
      .fetchAccess({ bypassCache: true })
      .finally(() => setRecheck('done'));
  }, [stale, recheck]);

  return visibility;
}
