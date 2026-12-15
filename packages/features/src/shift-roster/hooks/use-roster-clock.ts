import { useEffect, useState } from 'react';

/** How often a roster screen re-reads the clock: who is "on now" changes at shift boundaries, never by the second. */
export const ROSTER_CLOCK_MS = 60_000;

/** The current time (epoch ms), re-read every `intervalMs` while mounted, so "on now" moves at a shift change without a refetch. */
export function useRosterClock(intervalMs: number = ROSTER_CLOCK_MS): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), intervalMs);

    return () => clearInterval(timer);
  }, [intervalMs]);

  return now;
}
