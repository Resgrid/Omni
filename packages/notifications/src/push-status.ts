/**
 * This device's push registration as the member and support see it: Settings → Notifications, the alerts-off banner
 * and the Sentry `push` context. It holds the OS permission, the last registration the server took (when, and the last
 * characters of its token, which support compares with the token Novu holds) and why the last check did not register.
 *
 * Kept in memory: every launch registers again, and sign-out clears it. The native and web push services both report
 * here, so all five apps show the same thing on every platform.
 */
import { logger, setSentryContext } from '@resgrid/core';
import { useSyncExternalStore } from 'react';

/** The OS (or browser) notification permission for this app. `provisional`: iOS delivers quietly, with no alert or sound. */
export type PushPermissionState = 'granted' | 'denied' | 'undetermined' | 'provisional' | 'unsupported';

/** Why a check left this device without a registration the server took. */
export type PushRegistrationBlock = 'permission' | 'unsupported' | 'noToken' | 'tokenTimeout' | 'pendingSignOut' | 'notAccepted' | 'error';

export interface PushRegistrationStatus {
  /** Null until a check has read it (signed out, or before the first check). */
  permission: PushPermissionState | null;
  /** When the server last took this device's registration (epoch ms). */
  registeredAt: number | null;
  /** The last characters of the token the server took. Never the whole token. */
  tokenSuffix: string | null;
  /** Why the last check did not register; null once a registration was taken. */
  blocked: PushRegistrationBlock | null;
  /** Core's `Status` when it did not accept the registration. */
  serverStatus: string | null;
  /** When the last check finished (epoch ms). */
  checkedAt: number | null;
}

/** As many characters as support needs to tell two tokens apart, and too few to address a push to. */
export const PUSH_TOKEN_SUFFIX_LENGTH = 6;

const INITIAL_STATUS: PushRegistrationStatus = { permission: null, registeredAt: null, tokenSuffix: null, blocked: null, serverStatus: null, checkedAt: null };

let status: PushRegistrationStatus = INITIAL_STATUS;
const listeners = new Set<() => void>();

/** Outcomes already logged since the last registration: each is logged once, not on every hourly check. */
const loggedBlocks = new Set<string>();

export const pushTokenSuffix = (token: string): string => token.slice(-PUSH_TOKEN_SUFFIX_LENGTH);

const isoOrNull = (at: number | null): string | null => (at === null ? null : new Date(at).toISOString());

/** The Sentry `push` context: on every event from this device, so a crash report also says whether push could reach it. */
function publishSentryContext(): void {
  setSentryContext(
    'push',
    status.checkedAt === null && status.registeredAt === null && status.permission === null
      ? null
      : {
          permission: status.permission,
          registeredAt: isoOrNull(status.registeredAt),
          // Named without "token": the logger's sanitizer would redact it, and a suffix cannot address a push.
          pushIdSuffix: status.tokenSuffix,
          blocked: status.blocked,
          serverStatus: status.serverStatus,
          checkedAt: isoOrNull(status.checkedAt),
        }
  );
}

function update(next: Partial<PushRegistrationStatus>): void {
  status = { ...status, ...next };
  publishSentryContext();
  listeners.forEach((listener) => listener());
}

export const getPushRegistrationStatus = (): PushRegistrationStatus => status;

/** Calls back whenever the status changes. Returns the unsubscribe function. */
export function subscribePushRegistrationStatus(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** The status, re-rendering when it changes. */
export const usePushRegistrationStatus = (): PushRegistrationStatus => useSyncExternalStore(subscribePushRegistrationStatus, getPushRegistrationStatus, getPushRegistrationStatus);

/** What the OS said the last time a check asked. */
export function recordPushPermission(permission: PushPermissionState): void {
  if (status.permission !== permission) {
    update({ permission });
  }
}

/** The server took (or still holds, within its refresh period) this device's registration of `token`, made at `at`. */
export function recordPushRegistered(token: string, at: number): void {
  loggedBlocks.clear();
  update({ registeredAt: at, tokenSuffix: pushTokenSuffix(token), blocked: null, serverStatus: null, checkedAt: Date.now() });
}

/**
 * A check did not register this device. Logged as a warning once per outcome until a registration succeeds, so support
 * finds it in Sentry for the user without one entry per hourly check.
 */
export function recordPushBlocked(reason: PushRegistrationBlock, details: { serverStatus?: string | null } = {}): void {
  const serverStatus = details.serverStatus ?? null;

  update({ blocked: reason, serverStatus, checkedAt: Date.now() });

  const key = `${reason}|${serverStatus ?? ''}`;

  if (loggedBlocks.has(key)) {
    return;
  }

  loggedBlocks.add(key);
  logger.warn({ message: 'Push: this device is not registered for push notifications', context: { reason, serverStatus, permission: status.permission } });
}

/** Sign-out: the next session starts with nothing known. */
export function resetPushRegistrationStatus(): void {
  loggedBlocks.clear();
  status = INITIAL_STATUS;
  publishSentryContext();
  listeners.forEach((listener) => listener());
}
