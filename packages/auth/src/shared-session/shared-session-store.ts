import { registerStoreReset } from '@resgrid/offline';
import { create } from 'zustand';

import type { CurrentSessionData } from '../api/shared-session';
import { parseUtc } from '../mfa/types';
import { mainKv } from '../runtime/storage';

// ---------------------------------------------------------------------------------------------------------------------
// Shared session state (passkey plan section 10.5). The server owns the idle lock, the lock version and the shift end;
// this store only follows what it said last. It imports nothing stateful, so the auth store, the HTTP client and the
// data-protection store can all tell it "the session is locked" without an import cycle. Never persisted, except that the
// session was shared: a restart opens such a session locked and asks the server again. IC's store (reset bumps the lock generation).
// ---------------------------------------------------------------------------------------------------------------------

export interface SharedSessionState {
  /** True once the server said this session is shared (or answered a request with the locked 401). */
  shared: boolean;
  locked: boolean;
  /** The lock the unlock must answer; null until the server names it (a locked refresh does not). */
  lockVersion: number | null;
  lockReason: 'explicit' | 'idle' | null;
  idleLockMinutes: number | null;
  /** Epoch ms of the server's idle deadline; null while locked or unknown. */
  idleLocksAt: number | null;
  shiftEndsAt: number | null;
  /** The member signed in on this shared session, when the server named them (the unlock does). */
  operator: string | null;
  installationLabel: string | null;
  /** Epoch ms of the last answer from the server. */
  checkedAt: number | null;
}

export const INITIAL_SHARED_SESSION_STATE: SharedSessionState = {
  shared: false,
  locked: false,
  lockVersion: null,
  lockReason: null,
  idleLockMinutes: null,
  idleLocksAt: null,
  shiftEndsAt: null,
  operator: null,
  installationLabel: null,
  checkedAt: null,
};

export const useSharedSessionStore = create<SharedSessionState>()(() => ({ ...INITIAL_SHARED_SESSION_STATE }));

/** Takes the server's view of the session. A missing operator keeps the one already known (`current` never names it). */
export const applySharedSessionStatus = (data: CurrentSessionData): void => {
  useSharedSessionStore.setState((state) => ({
    shared: data.Shared === true,
    locked: data.Locked === true,
    lockVersion: typeof data.LockVersion === 'number' ? data.LockVersion : state.lockVersion,
    lockReason: data.LockReason ?? null,
    idleLockMinutes: typeof data.IdleLockMinutes === 'number' ? data.IdleLockMinutes : state.idleLockMinutes,
    idleLocksAt: data.Locked ? null : parseUtc(data.IdleLocksAt),
    shiftEndsAt: parseUtc(data.ShiftEndsAt) ?? state.shiftEndsAt,
    operator: data.Operator ?? state.operator,
    installationLabel: data.InstallationLabel ?? state.installationLabel,
    checkedAt: Date.now(),
  }));
};

/** Main instance: present while the signed-in session is a shared one, so the next launch opens it locked. */
export const SHARED_SESSION_MARK_KEY = 'omni-shared-session';

/** Whether the session of the last run was shared (by the server's answer, whatever this installation's own setting). */
export const wasSessionShared = (): boolean => mainKv()?.getBoolean(SHARED_SESSION_MARK_KEY) === true;

useSharedSessionStore.subscribe((state, previous) => {
  if (state.shared && !previous.shared) {
    mainKv()?.set(SHARED_SESSION_MARK_KEY, true);
  } else if (!state.shared && previous.shared) {
    mainKv()?.delete(SHARED_SESSION_MARK_KEY);
  }
});

// A session restored from storage at launch, rather than signed in during this run, and not yet locked: once the server says
// it is shared it locks, so a restarted shared device never stays open on the last operator's session.
let restoredAtLaunch = false;

// Counts every lock and reset seen here, so a status request (or a data-protection step-up) that left before a lock can
// tell its answer is stale (plan section 12.5.4: late results are discarded by lock version).
let lockGeneration = 0;

export const sharedLockGeneration = (): number => lockGeneration;

/**
 * The session is locked: a 401 `shared_session_locked` (with its lock version), a refresh refused while locked (without
 * one), or a lock this app made. The tokens stay; the lock screen unlocks the same session.
 */
export const markSharedSessionLocked = (lockVersion: number | null): void => {
  lockGeneration += 1;
  useSharedSessionStore.setState((state) => ({
    shared: true,
    locked: true,
    lockVersion: typeof lockVersion === 'number' ? lockVersion : state.lockVersion,
    idleLocksAt: null,
    checkedAt: Date.now(),
  }));
};

/**
 * Sign-out, end of shift, or a personal session: nothing of the last shared session is kept. It also counts as a new
 * generation, so a status answer or a step-up still in flight from the last session is discarded rather than landing on
 * the next operator's (IC's fix).
 */
export const resetSharedSession = (): void => {
  lockGeneration += 1;
  restoredAtLaunch = false;
  useSharedSessionStore.setState({ ...INITIAL_SHARED_SESSION_STATE });
};

registerStoreReset('auth.shared-session', () => resetSharedSession());

export const noteSessionRestoredAtLaunch = (): void => {
  restoredAtLaunch = true;
};

/** True once after a launch that restored an unlocked session; the caller locks it when it turns out to be shared. */
export const consumeSessionRestoredAtLaunch = (): boolean => {
  const restored = restoredAtLaunch;
  restoredAtLaunch = false;
  return restored;
};
