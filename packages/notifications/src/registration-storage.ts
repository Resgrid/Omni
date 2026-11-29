/**
 * The native push registration, kept on the device (IC baseline): a sign-out after a restart — before this run has
 * registered again, or when it cannot — still takes the token off the server.
 *
 * `nativePushRegistration` is the key IC's store builds write (JSON). It is part of the frozen storage contract
 * (AGENTS.md): never rename it, or the first Omni sign-out after an IC upgrade leaves the old token live.
 */
import { IC_PUSH_SOURCE } from '@resgrid/api';
import { z } from 'zod';

export const NATIVE_PUSH_REGISTRATION_KEY = 'nativePushRegistration';

/** Units/departments the device left whose removal the server has not confirmed (Unit's in-memory list, now durable). */
export const NATIVE_PUSH_STALE_REGISTRATIONS_KEY = 'nativePushStaleRegistrations';

/**
 * Sign-outs whose registrations the server has not confirmed taken off yet. Kept through every wipe (the app shell
 * preserves the key): an app killed or offline during sign-out still takes the ended session's token off later.
 */
export const NATIVE_PUSH_PENDING_SIGN_OUTS_KEY = 'nativePushPendingSignOuts';

/**
 * Core's access tokens last 24 hours (`OidcConfig.AccessTokenExpiryMinutes`). After that the ended session's token can no
 * longer take anything off, and only a new device token stops the old registration delivering here.
 */
export const PENDING_SIGN_OUT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Matches IC's `StoredNativePushRegistration` (Core `NativePushUnRegistrationInput` + the owning user). */
export interface StoredNativePushRegistration {
  /** The user whose session made the registration: only that session's sign-out removes it. */
  UserId: string;
  Token: string;
  Prefix: string;
  Source?: string;
  UnitId?: string;
}

/** Structural subset of `DurableKv` (@resgrid/offline). */
export interface NotificationsKv {
  getJSON<T>(key: string): T | null;
  /** False when storage refused the write (`DurableKv`). */
  setJSON(key: string, value: unknown): unknown;
  delete(key: string): void;
  /**
   * Whether a value is stored under `key`. `getJSON` answers null both when nothing is stored and when the read failed;
   * a stored key that reads as null tells the second apart.
   */
  contains?(key: string): boolean;
}

export const createMemoryNotificationsKv = (): NotificationsKv => {
  const values = new Map<string, string>();

  return {
    getJSON<T>(key: string): T | null {
      const raw = values.get(key);

      if (raw === undefined) return null;

      try {
        return JSON.parse(raw) as T;
      } catch {
        values.delete(key);

        return null;
      }
    },
    setJSON(key: string, value: unknown) {
      values.set(key, JSON.stringify(value));

      return true;
    },
    delete(key: string) {
      values.delete(key);
    },
    contains(key: string) {
      return values.has(key);
    },
  };
};

const optionalString = (value: unknown): boolean => value === undefined || value === null || typeof value === 'string';

export const isStoredNativePushRegistration = (value: unknown): value is StoredNativePushRegistration => {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;

  return typeof record.UserId === 'string' && typeof record.Token === 'string' && record.Token !== '' && typeof record.Prefix === 'string' && optionalString(record.Source) && optionalString(record.UnitId);
};

const pendingSignOutSchema = z.object({
  id: z.string().min(1),
  /** The ended session's access token: Core takes a registration off only for the user who made it. */
  accessToken: z.string().min(1).nullable(),
  apiUrl: z.string(),
  signedOutAt: z.number(),
  registrations: z.array(z.unknown()).transform((entries) => entries.filter(isStoredNativePushRegistration)),
});

/** A sign-out whose registrations are still on the server, with what it takes to remove them as that session. */
export type PendingPushSignOut = z.infer<typeof pendingSignOutSchema>;

/** What became of one registration a sign-out tried to take off. */
export type SignOutUnregisterOutcome = 'removed' | 'refused' | 'retry';

const unregisterAnswerSchema = z.object({ Status: z.string() });

/**
 * Whether an HTTP 2xx answer to `UnRegisterNativePush` / `UnRegisterWebPush` means the token is off the server. Core
 * answers 200 with `Status: Failure` when it could not remove it (DevicesController), so only `Success` counts, as for
 * the api client's own unregister calls. An answer that cannot be read is not a removal.
 */
export async function isRemovalConfirmed(response: Response): Promise<boolean> {
  try {
    const answer = unregisterAnswerSchema.safeParse(await response.json());

    return answer.success && answer.data.Status.toLowerCase() === 'success';
  } catch {
    return false;
  }
}

/** Reads and writes the registration; every failure is a miss, never a crash. */
export class RegistrationStore {
  /** Sign-outs storage refused to store this run (or whose journal could not be read), by id. */
  private readonly unstored = new Map<string, PendingPushSignOut>();
  /** Registrations this run settled that the journal may still list. */
  private settled: { id: string; registration: StoredNativePushRegistration }[] = [];

  constructor(private readonly kv: NotificationsKv) {}

  getCurrent(): StoredNativePushRegistration | null {
    try {
      const value = this.kv.getJSON<unknown>(NATIVE_PUSH_REGISTRATION_KEY);

      return isStoredNativePushRegistration(value) ? value : null;
    } catch {
      return null;
    }
  }

  setCurrent(registration: StoredNativePushRegistration | null): void {
    try {
      if (registration) this.kv.setJSON(NATIVE_PUSH_REGISTRATION_KEY, registration);
      else this.kv.delete(NATIVE_PUSH_REGISTRATION_KEY);
    } catch {
      // Storage unavailable: the registration is just not remembered across restarts.
    }
  }

  getStale(): StoredNativePushRegistration[] {
    try {
      const value = this.kv.getJSON<unknown>(NATIVE_PUSH_STALE_REGISTRATIONS_KEY);

      return Array.isArray(value) ? value.filter(isStoredNativePushRegistration) : [];
    } catch {
      return [];
    }
  }

  setStale(registrations: StoredNativePushRegistration[]): void {
    try {
      if (registrations.length > 0) this.kv.setJSON(NATIVE_PUSH_STALE_REGISTRATIONS_KEY, registrations);
      else this.kv.delete(NATIVE_PUSH_STALE_REGISTRATIONS_KEY);
    } catch {
      // As above.
    }
  }

  /**
   * Every sign-out not yet taken off: the stored ones and those storage refused to store this run, less what this run
   * already settled. A journal that cannot be read gives only what this run knows.
   */
  getPendingSignOuts(): PendingPushSignOut[] {
    return this.withThisRun(this.readJournal() ?? []);
  }

  /**
   * Written synchronously, before any request: it is what survives an app killed during sign-out. Answers whether it
   * was stored. One storage refused (or whose journal could not be read) is kept for this run, where registration still
   * sees it, and storing it is tried again before every pass (`storeUnstoredSignOuts`).
   */
  addPendingSignOut(record: PendingPushSignOut): boolean {
    this.unstored.set(record.id, record);

    return this.writeJournal();
  }

  /**
   * Drops a registration the server took off (or that can never be taken off as that session); `retry` keeps it. Settled
   * for this run straight away, so a journal that cannot be read or written now never sends it again.
   */
  settlePendingSignOut(id: string, registration: StoredNativePushRegistration, outcome: SignOutUnregisterOutcome): void {
    if (outcome === 'retry') {
      return;
    }

    const unstored = this.unstored.get(id);

    if (unstored) {
      this.unstored.set(id, withoutRegistration(unstored, registration));
    }

    this.settled.push({ id, registration });
    this.writeJournal();
  }

  /**
   * Whether the stored sign-outs can be read now. A journal that cannot be read may hold a registration of this device's
   * token for an ended session, so registration waits for a read that works rather than taking it for an empty one.
   */
  canReadPendingSignOuts(): boolean {
    return this.readJournal() !== null;
  }

  /**
   * The registrations of the sign-outs storage has not stored yet. Only this run knows them, so their own slots stay a
   * place a later pass finds them until the record is stored or the server took them off.
   */
  getUnstoredRegistrations(): StoredNativePushRegistration[] {
    return [...this.unstored.values()].flatMap((record) => record.registrations);
  }

  /** Tries again to store the sign-outs storage refused this run; answers those it stored now. */
  storeUnstoredSignOuts(): PendingPushSignOut[] {
    const waiting = [...this.unstored.values()].filter((record) => record.registrations.length > 0);

    if (waiting.length === 0 && this.settled.length === 0) {
      return [];
    }

    return this.writeJournal() ? waiting : [];
  }

  /** The stored journal; null when it could not be read, which is never taken for an empty one. */
  private readJournal(): PendingPushSignOut[] | null {
    let value: unknown;

    try {
      value = this.kv.getJSON<unknown>(NATIVE_PUSH_PENDING_SIGN_OUTS_KEY);

      // A stored key that reads as nothing is a read that failed (`DurableKv` answers null either way).
      if (value === null && this.kv.contains?.(NATIVE_PUSH_PENDING_SIGN_OUTS_KEY) === true) return null;
    } catch {
      return null;
    }

    const parsed = z.array(z.unknown()).safeParse(value);

    return parsed.success
      ? parsed.data.flatMap((entry) => {
          const record = pendingSignOutSchema.safeParse(entry);

          return record.success ? [record.data] : [];
        })
      : [];
  }

  /** `journal` with this run's settlements applied and the sign-outs it could not store added. */
  private withThisRun(journal: PendingPushSignOut[]): PendingPushSignOut[] {
    const records = [...journal.filter((entry) => !this.unstored.has(entry.id)), ...this.unstored.values()];

    return records.flatMap((record) => {
      const left = this.settled.reduce((entry, settled) => (settled.id === entry.id ? withoutRegistration(entry, settled.registration) : entry), record);

      return left.registrations.length > 0 ? [left] : [];
    });
  }

  /**
   * Writes the journal with everything this run knows. Writes nothing when the journal cannot be read: the records it
   * holds would be lost. Answers whether storage took it (`DurableKv.setJSON` answers false when it could not write).
   */
  private writeJournal(): boolean {
    const journal = this.readJournal();

    if (journal === null) {
      return false;
    }

    const remaining = this.withThisRun(journal);
    let stored: boolean;

    try {
      if (remaining.length > 0) {
        stored = this.kv.setJSON(NATIVE_PUSH_PENDING_SIGN_OUTS_KEY, remaining) !== false;
      } else {
        this.kv.delete(NATIVE_PUSH_PENDING_SIGN_OUTS_KEY);
        stored = true;
      }
    } catch {
      // As above: the sign-out still tries now, and is kept for this run.
      stored = false;
    }

    if (stored) {
      this.unstored.clear();
      this.settled = [];
    }

    return stored;
  }
}

const withoutRegistration = (record: PendingPushSignOut, registration: StoredNativePushRegistration): PendingPushSignOut => ({
  ...record,
  registrations: record.registrations.filter((stored) => !isSameRegistration(stored, registration)),
});

/** Same token, department, unit and source: the server holds one registration for it. */
export const isSameRegistration = (a: StoredNativePushRegistration, b: StoredNativePushRegistration): boolean =>
  a.Token === b.Token && a.Prefix === b.Prefix && (a.UnitId ?? null) === (b.UnitId ?? null) && (a.Source ?? null) === (b.Source ?? null);

/**
 * Whether a registration is on IC's subscriber (`{code}_IC_User_{userId}`). Any other `Source` (Dispatch's) only picks
 * the push integration on the same `{code}_User_{userId}` subscriber.
 */
const isIcSubscriber = (registration: StoredNativePushRegistration): boolean => registration.Source === IC_PUSH_SOURCE;

/**
 * Same Novu subscriber (department, unit, user, IC or not) regardless of token or a user app's own `Source`: a build
 * that starts sending its `Source` keeps its token on the subscriber, rather than registering it and then removing it as
 * the "previous" registration (Core files both on the same integration until it routes that `Source`).
 */
export const isSameSubscriber = (a: StoredNativePushRegistration, b: StoredNativePushRegistration): boolean =>
  a.UserId === b.UserId && a.Prefix === b.Prefix && (a.UnitId ?? null) === (b.UnitId ?? null) && isIcSubscriber(a) === isIcSubscriber(b);
