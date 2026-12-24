/** Carries the Protected Data Grant (Advanced Data Protection): Core answers a request that has it with the real values. */
export const PROTECTED_GRANT_HEADER = 'X-Resgrid-Protected-Grant';

/** What Core sends in place of a protected value it did not decrypt. Compare with strict equality; never localize or display it raw. */
export const REDACTION_VALUE = 'REDACTED';

/** What the layers beside auth may know of the Protected Data Grant: whether one is held, and when it goes. Never the grant itself. */
export interface ProtectedGrantSource {
  isHeld(): boolean;
  /** Runs when the held grant ends: expiry, manual conceal, a lock, the background or sign-out. Returns the unsubscribe. */
  onEnd(listener: () => void): () => void;
}

const protectedReads = new WeakSet<WeakKey>();

/** The body as a key, or null for a primitive. Not `instanceof`: an object of another realm fails that, and would go unmarked. */
const objectOf = <T>(body: T): WeakKey | null => (Object(body) === body ? Object(body) : null);

/**
 * Notes that this body (or a row taken from it) was read with the grant, so it may hold protected values in clear text.
 * Such a value lives in memory only: the API cache does not store it and the persisted stores save its redacted form.
 */
export const markProtectedRead = <T>(body: T): T => {
  const key = objectOf(body);

  if (key) protectedReads.add(key);

  return body;
};

export const isProtectedRead = <T>(body: T): boolean => {
  const key = objectOf(body);

  return key !== null && protectedReads.has(key);
};
