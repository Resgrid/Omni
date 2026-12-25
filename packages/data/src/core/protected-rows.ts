import { isProtectedRead, REDACTION_VALUE } from '@resgrid/api';

import { isProtectedGrantHeld, onProtectedGrantEnd } from './runtime';

/**
 * Advanced Data Protection in the stores. A row read with a Protected Data Grant holds its protected fields in clear text. It
 * may be shown while the grant lasts and never outlives it: a persisted store saves the row as the server sends it without a
 * grant (the row stays, for offline use, with the placeholder in its protected fields), and when the grant ends the copy in
 * memory becomes that too. Rows read without a grant pass through untouched, as the very same objects, so `persist` still
 * sees an unchanged store as unchanged.
 */
export type Conceal<T> = (value: T) => T;

/** Text fields of a row by the server's protected-field catalogue id (Core `ProtectedReadService`). */
type ProtectedText<T> = Readonly<Partial<Record<keyof T, string>>>;

interface RedactableRow {
  RedactedFields?: string[];
}

/** The row with these fields withheld: empty ones stay empty, and a row that lists its redacted fields lists these too. */
export const withhold = <T>(row: T & RedactableRow, fields: ProtectedText<T>): T => {
  const values = new Map(Object.entries(row));
  const withheld = Object.entries<string | undefined>(fields).filter(([field]) => Boolean(values.get(field)));
  const concealed = { ...row, ...Object.fromEntries(withheld.map(([field]) => [field, REDACTION_VALUE])) };

  if (row.RedactedFields) concealed.RedactedFields = [...new Set([...row.RedactedFields, ...withheld.flatMap(([, id]) => id ?? [])])];

  return concealed;
};

/** Remembers each result, so the same value always gives the same object back. */
export const remembered = <T extends WeakKey>(conceal: Conceal<T>): Conceal<T> => {
  const results = new WeakMap<T, T>();

  return (value) => {
    const known = results.get(value);

    if (known) return known;
    const result = conceal(value);
    results.set(value, result);

    return result;
  };
};

/** `hide` applied to a row the grant revealed; any other row as it is. */
export const concealRow = <T extends WeakKey>(hide: Conceal<T>): Conceal<T> => {
  const once = remembered(hide);

  return (row) => (isProtectedRead(row) ? once(row) : row);
};

/** The value with these fields replaced, or the value itself when each is already the same. */
export const withFields = <T>(value: T, fields: Partial<T>): T => {
  const current = new Map(Object.entries(value ?? {}));

  return Object.entries(fields).every(([field, next]) => Object.is(current.get(field), next)) ? value : { ...value, ...fields };
};

export const concealList = <T>(conceal: Conceal<T>): Conceal<T[]> =>
  remembered((rows) => {
    const next = rows.map(conceal);

    return next.every((row, index) => Object.is(row, rows[index])) ? rows : next;
  });

export const concealRecord = <T>(conceal: Conceal<T>): Conceal<Record<string, T>> => remembered((record) => withFields(record, Object.fromEntries(Object.entries(record).map(([key, value]) => [key, conceal(value)]))));

/** The same rule for a value that may be missing. */
export const orMissing =
  <T extends WeakKey>(conceal: Conceal<T>): Conceal<T | null> =>
  (value) =>
    value ? conceal(value) : value;

interface ProtectedStore<S> {
  getState: () => S;
  setState: (partial: Partial<S>) => void;
  subscribe: (listener: () => void) => () => void;
}

/**
 * Keeps a store's revealed rows no longer than the grant: they are concealed when it ends, and when a read that still
 * carried it lands afterwards. `conceal` returns every field that can hold protected rows.
 */
export function registerProtectedStore<S>(store: ProtectedStore<S>, conceal: (state: S) => Partial<S>): void {
  const concealAfterGrant = (): void => {
    if (isProtectedGrantHeld()) return;
    const state = store.getState();
    const patch = conceal(state);

    // Concealed rows are not marked, so the change this makes ends here instead of looping.
    if (!Object.is(withFields(state, patch), state)) store.setState(patch);
  };

  onProtectedGrantEnd(concealAfterGrant);
  store.subscribe(concealAfterGrant);
}
