// The native pending sign-out journal (registration-storage.ts): a journal read that fails is never taken for an empty
// one, so a write never drops the sign-outs it holds; what storage refused is kept for the run and stored once it can be.
import { createMemoryNotificationsKv, NATIVE_PUSH_PENDING_SIGN_OUTS_KEY, type PendingPushSignOut, RegistrationStore, type StoredNativePushRegistration } from '../registration-storage';

const registration = (token: string): StoredNativePushRegistration => ({ UserId: 'user-1', Token: token, Prefix: 'DEPT', UnitId: '12' });

const signOut = (id: string, ...registrations: StoredNativePushRegistration[]): PendingPushSignOut => ({ id, accessToken: `ended-${id}`, apiUrl: 'https://api.test/api/v4', signedOutAt: 1, registrations });

const setUp = () => {
  const kv = createMemoryNotificationsKv();

  return { kv, store: new RegistrationStore(kv), stored: () => kv.getJSON<PendingPushSignOut[]>(NATIVE_PUSH_PENDING_SIGN_OUTS_KEY) };
};

/** The next journal read fails the way `DurableKv` reports it: null, while the key is stored. */
const failNextRead = (kv: ReturnType<typeof createMemoryNotificationsKv>): void => {
  jest.spyOn(kv, 'getJSON').mockReturnValueOnce(null);
};

describe('pending sign-out journal', () => {
  it('stores nothing over the journal when it cannot be read, keeps the new sign-out for the run, and stores both once it can', () => {
    const { kv, store, stored } = setUp();
    const first = signOut('a', registration('token-a'));
    const second = signOut('b', registration('token-b'));

    expect(store.addPendingSignOut(first)).toBe(true);

    failNextRead(kv);
    expect(store.addPendingSignOut(second)).toBe(false);
    expect(stored()).toEqual([first]);
    expect(store.getPendingSignOuts()).toEqual([first, second]);

    expect(store.storeUnstoredSignOuts()).toEqual([second]);
    expect(stored()).toEqual([first, second]);
    expect(store.storeUnstoredSignOuts()).toEqual([]);
  });

  it('removes nothing from the journal when it cannot be read, and settles the registration for the run', () => {
    const { kv, store, stored } = setUp();
    const record = signOut('a', registration('token-1'), registration('token-2'));

    store.addPendingSignOut(record);

    failNextRead(kv);
    store.settlePendingSignOut('a', registration('token-1'), 'removed');
    expect(stored()).toEqual([record]);
    expect(store.getPendingSignOuts()).toEqual([{ ...record, registrations: [registration('token-2')] }]);

    store.storeUnstoredSignOuts();
    expect(stored()).toEqual([{ ...record, registrations: [registration('token-2')] }]);
  });

  it('keeps a sign-out storage refused for the run, and settles it there', () => {
    const { kv, store, stored } = setUp();
    const record = signOut('a', registration('token-1'));

    jest.spyOn(kv, 'setJSON').mockReturnValueOnce(false);
    expect(store.addPendingSignOut(record)).toBe(false);
    expect(stored()).toBeNull();
    expect(store.getPendingSignOuts()).toEqual([record]);

    store.settlePendingSignOut('a', registration('token-1'), 'retry');
    expect(store.getPendingSignOuts()).toEqual([record]);

    store.settlePendingSignOut('a', registration('token-1'), 'removed');
    expect(store.getPendingSignOuts()).toEqual([]);
    expect(store.storeUnstoredSignOuts()).toEqual([]);
    expect(stored()).toBeNull();
  });
});
