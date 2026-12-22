import { parseEventCode } from '@resgrid/notifications';

/**
 * Unit: which call to make the active call when the server's working call for the unit (v4 `UnitInfo.ActiveCallId`, Core
 * PR #546) is read again. The server answers the call the unit's latest status points at unless that status cleared it,
 * else its one open dispatch; when a department sets a "dispatched" status on dispatch, that status points at the new
 * call, so the answer moves to it the moment the unit is dispatched.
 *
 * The crew's own choice wins until the server's answer changes: the active call follows only a new answer, never the same
 * one read again, so a crew that picked another call (or cleared it) keeps that until the unit is dispatched again. The
 * first answer read for a unit fills an empty active call (the app was closed when the dispatch came) and leaves a chosen
 * one alone.
 *
 * @param previous The server's answer last read for this unit; `undefined` before the first read.
 * @param next The answer just read; null when the server can tell no single working call.
 * @returns The call to make active, or null to leave the active call as it is.
 */
export function followedDispatchCall({ previous, next, activeCallId }: { previous: string | null | undefined; next: string | null; activeCallId: string | null }): string | null {
  if (!next || next === activeCallId) return null;

  if (previous === undefined) return activeCallId ? null : next;

  return previous === next ? null : next;
}

/** The server's working call id as a clean string ("" and "0" mean none). */
export function normalizeServerCallId(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;

  const text = String(value).trim();

  return text === '' || text === '0' ? null : text;
}

/** Whether a push is a call dispatch (`C{callId}`), not a closed call or another kind — the pushes that can move the unit's working call. */
export function isDispatchPush(eventCode: string | null | undefined): boolean {
  if (!eventCode) return false;

  const parsed = parseEventCode(eventCode);

  return parsed.target?.kind === 'call' && parsed.target.closed !== true;
}
