import {
  cancelInventoryCount,
  completeInventoryCount,
  getInventoryAssets,
  getInventoryCount,
  getInventoryCounts,
  getInventoryItem,
  getInventoryItems,
  getInventoryLocations,
  getInventoryStocks,
  postInventoryTransaction,
  returnInventory,
  saveInventoryCount,
} from '@resgrid/api';
import { type InventoryApiResult, type InventoryCount, type InventoryCountDetail, InventoryCountStatus, type InventoryItem, type InventoryResult, type InventoryStock, InventoryTrackingMode } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, type DataTestRuntime, httpError, networkError, ok, persisted } from '../../__tests__/helpers';
import { INVENTORY_RECENT_COUNTS_MAX, settleObserved, useInventoryStore } from '../inventory-store';

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  getInventoryCounts: jest.fn(),
  getInventoryCount: jest.fn(),
  saveInventoryCount: jest.fn(),
  completeInventoryCount: jest.fn(),
  cancelInventoryCount: jest.fn(),
  getInventoryItems: jest.fn(),
  getInventoryItem: jest.fn(),
  getInventoryAssets: jest.fn(),
  getInventoryLocations: jest.fn(),
  getInventoryStocks: jest.fn(),
  postInventoryTransaction: jest.fn(),
  returnInventory: jest.fn(),
}));

const catalogItem = (Id: string, overrides: Partial<InventoryItem> = {}): InventoryItem => ({ Id, Revision: 1, TrackingMode: InventoryTrackingMode.Bulk, Content: null, ...overrides });

const stock = (Id: string, LocationId: string, Quantity: number): InventoryStock => ({ Id, Revision: 1, ItemId: 'i1', LocationId, Quantity });

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
}

/** A promise the test settles, to land answers in a chosen order. */
function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: Error) => void = () => undefined;

  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });

  return { promise, resolve, reject };
}

const count = (Id: string, SnapshotOn: string | null, Status: number = InventoryCountStatus.Draft): InventoryCount => ({ Id, Revision: 1, Status, SnapshotOn, LocationId: 'loc', Content: null });

const detail = (countId: string, counted: Record<string, number | null>, Status: number = InventoryCountStatus.Draft): InventoryCountDetail => ({
  Count: { ...count(countId, '2026-11-01T10:00:00Z', Status), Revision: 2 },
  Lines: Object.entries(counted).map(([Id, CountedQuantity]) => ({ Id, Revision: 1, CountId: countId, ItemId: `item-${Id}`, LocationId: 'loc', ExpectedQuantity: 3, CountedQuantity })),
});

let runtime: DataTestRuntime;

beforeEach(async () => {
  runtime = await createDataTestRuntime({ variant: 'unit' });
  await defaultResetRegistry.getStoreResets().get('data.inventory')?.('logout');
});

describe('inventory store: recent counts', () => {
  it('reads every unit location, de-duplicates and sorts newest snapshot first', async () => {
    jest
      .mocked(getInventoryCounts)
      .mockImplementation((async (_ctx: unknown, params: { locationId?: string }) =>
        ok({ Items: params.locationId === 'root' ? [count('a', '2026-10-01T00:00:00Z'), count('b', '2026-11-01T00:00:00Z')] : [count('b', '2026-11-01T00:00:00Z'), count('c', null)], HasMore: false })) as never);
    await useInventoryStore.getState().fetchCounts(12, ['root', 'cab', 'root', '']);
    expect(getInventoryCounts).toHaveBeenCalledTimes(2);
    expect(useInventoryStore.getState().countsByUnit['12'].map((row) => row.Id)).toEqual(['b', 'a', 'c']);
  });

  it('keeps at most the newest INVENTORY_RECENT_COUNTS_MAX counts', async () => {
    const many = Array.from({ length: INVENTORY_RECENT_COUNTS_MAX + 5 }, (_, index) => count(`k${index}`, `2026-10-${String((index % 28) + 1).padStart(2, '0')}T00:00:${String(index % 60).padStart(2, '0')}Z`));
    jest.mocked(getInventoryCounts).mockResolvedValue(ok({ Items: many, HasMore: false }) as never);
    await useInventoryStore.getState().fetchCounts('12', ['root']);
    expect(useInventoryStore.getState().countsByUnit['12']).toHaveLength(INVENTORY_RECENT_COUNTS_MAX);
  });
});

describe('inventory store: entered values (offline draft)', () => {
  it('holds entered values per count, persists them and clears single lines or the whole count', () => {
    const store = useInventoryStore.getState();
    store.setObserved('ct-1', 'l1', 2);
    store.setObserved('ct-1', 'l2', 0);
    expect(useInventoryStore.getState().observedByCount['ct-1']).toEqual({ l1: 2, l2: 0 });
    expect(persisted(runtime.kv, 'omni-inventory-storage')?.state.observedByCount).toEqual({ 'ct-1': { l1: 2, l2: 0 } });
    store.clearObserved('ct-1', ['l1']);
    expect(useInventoryStore.getState().observedByCount['ct-1']).toEqual({ l2: 0 });
    store.clearObserved('ct-1', ['l2']);
    expect(useInventoryStore.getState().observedByCount['ct-1']).toBeUndefined();
  });

  it('drops entered values once an accepted save holds them; newer edits stay pending', async () => {
    useInventoryStore.getState().setObserved('ct-1', 'l1', 2);
    useInventoryStore.getState().setObserved('ct-1', 'l2', 1);
    jest.mocked(saveInventoryCount).mockResolvedValue({ Data: detail('ct-1', { l1: 2, l2: 0 }) } as never);
    const result = await useInventoryStore.getState().saveCount('ct-1', { CountId: 'ct-1', Revision: 1, Lines: [{ Id: 'l1', Quantity: 2 }] });
    expect(result.outcome).toBe('sent');
    expect(useInventoryStore.getState().observedByCount['ct-1']).toEqual({ l2: 1 });
    expect(useInventoryStore.getState().countsById['ct-1'].Count.Revision).toBe(2);
  });

  it('settleObserved keeps other counts untouched', () => {
    const observed = { a: { l1: 1 }, b: { l9: 4 } };
    expect(settleObserved(observed, 'a', detail('a', { l1: 1 }))).toEqual({ b: { l9: 4 } });
    expect(settleObserved(observed, 'missing', detail('missing', {}))).toBe(observed);
  });

  it('forgets entered values when a reread count has left Draft', async () => {
    useInventoryStore.getState().setObserved('ct-1', 'l1', 2);
    jest.mocked(getInventoryCount).mockResolvedValue(ok(detail('ct-1', { l1: 3 }, InventoryCountStatus.Completed)) as never);
    await useInventoryStore.getState().fetchCount('ct-1', { bypassCache: true });
    expect(useInventoryStore.getState().observedByCount['ct-1']).toBeUndefined();
  });
});

describe('inventory store: completion and cancel', () => {
  it('reuses one completion id across retries and clears it with the draft on success', async () => {
    const first = useInventoryStore.getState().completionIdFor('ct-1');
    expect(useInventoryStore.getState().completionIdFor('ct-1')).toBe(first);
    useInventoryStore.getState().setObserved('ct-1', 'l1', 2);
    jest.mocked(completeInventoryCount).mockResolvedValue(ok({ AwaitingWitness: false }) as never);
    const result = await useInventoryStore.getState().completeCount({ CountId: 'ct-1', Revision: 2, RequestId: first });
    expect(result).toEqual({ AwaitingWitness: false });
    expect(useInventoryStore.getState().completionIdByCount['ct-1']).toBeUndefined();
    expect(useInventoryStore.getState().observedByCount['ct-1']).toBeUndefined();
  });

  it('keeps the completion id and the draft when completion fails', async () => {
    const id = useInventoryStore.getState().completionIdFor('ct-1');
    useInventoryStore.getState().setObserved('ct-1', 'l1', 2);
    jest.mocked(completeInventoryCount).mockRejectedValue(new Error('offline'));
    expect(await useInventoryStore.getState().completeCount({ CountId: 'ct-1', Revision: 2, RequestId: id })).toBeNull();
    expect(useInventoryStore.getState().completionIdFor('ct-1')).toBe(id);
    expect(useInventoryStore.getState().observedByCount['ct-1']).toEqual({ l1: 2 });
    expect(useInventoryStore.getState().actionError).not.toBeNull();
  });

  it('marks a cancelled count cancelled everywhere and drops its draft', async () => {
    useInventoryStore.setState({ countsById: { 'ct-1': detail('ct-1', {}) }, countsByUnit: { '12': [count('ct-1', null), count('ct-2', null)] } });
    useInventoryStore.getState().setObserved('ct-1', 'l1', 2);
    jest.mocked(cancelInventoryCount).mockResolvedValue(ok(null) as never);
    expect(await useInventoryStore.getState().cancelCount({ CountId: 'ct-1', Revision: 2 })).toBe(true);
    const state = useInventoryStore.getState();
    expect(state.countsById['ct-1'].Count.Status).toBe(InventoryCountStatus.Cancelled);
    expect(state.countsByUnit['12'].map((row) => row.Status)).toEqual([InventoryCountStatus.Cancelled, InventoryCountStatus.Draft]);
    expect(state.observedByCount['ct-1']).toBeUndefined();
  });

  it('wipes drafts and counts on logout', async () => {
    useInventoryStore.getState().setObserved('ct-1', 'l1', 2);
    useInventoryStore.setState({ countsByUnit: { '12': [count('ct-1', null)] } });
    await defaultResetRegistry.getStoreResets().get('data.inventory')?.('logout');
    expect(useInventoryStore.getState().observedByCount).toEqual({});
    expect(useInventoryStore.getState().countsByUnit).toEqual({});
  });
});

describe('inventory store: member catalog', () => {
  const page = <T>(Items: T[]) => ok({ Items, HasMore: false });

  beforeEach(() => {
    jest.mocked(getInventoryItems).mockReset();
    jest.mocked(getInventoryItem).mockReset();
    jest.mocked(getInventoryAssets).mockReset().mockResolvedValue(page([]));
    jest.mocked(getInventoryLocations).mockReset().mockResolvedValue(page([]));
  });

  it('keeps an item read by id past the catalog pages, whichever answer lands first', async () => {
    jest.mocked(getInventoryItem).mockResolvedValue(ok(catalogItem('far')));
    jest.mocked(getInventoryItems).mockResolvedValue(page([catalogItem('a')]));
    await useInventoryStore.getState().fetchItem('far');
    await useInventoryStore.getState().fetchCatalog();
    expect(useInventoryStore.getState().items.map((row) => row.Id)).toEqual(['a', 'far']);

    await defaultResetRegistry.getStoreResets().get('data.inventory')?.('logout');
    const catalog = deferred<Awaited<ReturnType<typeof getInventoryItems>>>();
    jest.mocked(getInventoryItems).mockReturnValue(catalog.promise);
    const reading = useInventoryStore.getState().fetchCatalog();
    await useInventoryStore.getState().fetchItem('far');
    catalog.resolve(page([catalogItem('a')]));
    await reading;
    expect(useInventoryStore.getState().items.map((row) => row.Id)).toEqual(['a', 'far']);
  });

  it('lists an item read by id only when the member may see it, as the catalog does', async () => {
    jest.mocked(getInventoryItem).mockResolvedValue(ok(catalogItem('old', { IsActive: false })));
    jest.mocked(getInventoryItems).mockResolvedValue(page([catalogItem('a'), catalogItem('gone', { IsDeleted: true })]));
    useInventoryStore.setState({ items: [catalogItem('old')] });
    await useInventoryStore.getState().fetchItem('old');
    expect(useInventoryStore.getState().items.map((row) => row.Id)).toEqual([]);

    jest.mocked(getInventoryItem).mockResolvedValue(ok(catalogItem('gone')));
    await useInventoryStore.getState().fetchItem('gone');
    await useInventoryStore.getState().fetchCatalog();
    expect(useInventoryStore.getState().items.map((row) => row.Id)).toEqual(['a']);
  });

  it('reads again only the catalog lists that no full read loaded, or whose last read failed', async () => {
    jest.mocked(getInventoryItems).mockResolvedValue(page([catalogItem('a')]));
    useInventoryStore.setState({ items: [catalogItem('a')], locations: [], catalogLoaded: { items: true } });
    await useInventoryStore.getState().fetchMissingCatalog(['items', 'locations']);
    expect(getInventoryItems).not.toHaveBeenCalled();
    expect(getInventoryLocations).toHaveBeenCalledTimes(1);
    expect(getInventoryAssets).not.toHaveBeenCalled();

    useInventoryStore.setState({ locations: [{ Id: 'loc-1', Revision: 1, LocationType: 1 }], errors: { items: { code: 'network', messageKey: 'errors.data.network' } } });
    await useInventoryStore.getState().fetchMissingCatalog(['items', 'locations']);
    expect(getInventoryItems).toHaveBeenCalledTimes(1);
    expect(getInventoryLocations).toHaveBeenCalledTimes(1);
  });

  it('still reads a list whose only rows were read by id (a scanned label), and keeps what a full read loaded', async () => {
    jest.mocked(getInventoryItem).mockResolvedValue(ok(catalogItem('scanned')));
    jest.mocked(getInventoryItems).mockResolvedValue(page([catalogItem('a'), catalogItem('scanned')]));
    await useInventoryStore.getState().fetchItem('scanned');
    expect(useInventoryStore.getState().items.map((row) => row.Id)).toEqual(['scanned']);

    await useInventoryStore.getState().fetchMissingCatalog(['items']);
    expect(getInventoryItems).toHaveBeenCalledTimes(1);
    expect(useInventoryStore.getState().items.map((row) => row.Id)).toEqual(['a', 'scanned']);
    expect(persisted(runtime.kv, 'omni-inventory-storage')?.state.catalogLoaded).toEqual({ items: true });

    // A failed full read leaves the list unloaded; one read by id meanwhile does not count as loading it.
    await defaultResetRegistry.getStoreResets().get('data.inventory')?.('logout');
    expect(useInventoryStore.getState().catalogLoaded).toEqual({});
    jest.mocked(getInventoryItems).mockRejectedValueOnce(networkError());
    await useInventoryStore.getState().fetchMissingCatalog(['items']);
    await useInventoryStore.getState().fetchItem('scanned');
    await useInventoryStore.getState().fetchMissingCatalog(['items']);
    expect(getInventoryItems).toHaveBeenCalledTimes(3);
    expect(useInventoryStore.getState().catalogLoaded).toEqual({ items: true });
  });
});

describe('inventory store: member writes that may have been recorded', () => {
  it('keeps them across an app restart, drops one once an answer settles it, and drops all of them at sign-out', async () => {
    const usage = { kind: 'usage' as const, input: { requestId: 'req-1', itemId: 'i1', locationId: 'loc-1', quantity: 2, note: null } };
    useInventoryStore.getState().holdUnresolvedWrite('usage:i1:loc-1:', usage);
    useInventoryStore.getState().holdUnresolvedWrite('return:iss-1', { kind: 'return', input: { RequestId: 'req-2', IssuanceId: 'iss-1', Revision: 4, ToLocationId: 'loc-1', Quantity: 1, Condition: 0, Note: null } });
    expect(persisted(runtime.kv, 'omni-inventory-storage')?.state.unresolvedWrites).toMatchObject({ 'usage:i1:loc-1:': usage });

    useInventoryStore.getState().releaseUnresolvedWrite('return:iss-1');
    useInventoryStore.getState().releaseUnresolvedWrite('missing');
    expect(Object.keys(useInventoryStore.getState().unresolvedWrites)).toEqual(['usage:i1:loc-1:']);

    await defaultResetRegistry.getStoreResets().get('data.inventory')?.('logout');
    expect(useInventoryStore.getState().unresolvedWrites).toEqual({});
  });

  const usage = { kind: 'usage' as const, input: { requestId: 'req-1', itemId: 'i1', locationId: 'loc-1', quantity: 2, note: null } };
  const posted: InventoryApiResult<InventoryResult> = ok({ AwaitingWitness: false });

  beforeEach(() => {
    jest.mocked(postInventoryTransaction).mockReset();
    jest.mocked(returnInventory).mockReset();
  });

  it('holds an entry from before it goes, so the app stopping mid-request leaves it to resend, and frees it once posted', async () => {
    const answer = deferred<InventoryApiResult<InventoryResult>>();
    jest.mocked(postInventoryTransaction).mockReturnValue(answer.promise);

    const sending = useInventoryStore.getState().sendMemberWrite('usage:i1:loc-1:', usage);
    expect(persisted(runtime.kv, 'omni-inventory-storage')?.state.unresolvedWrites).toEqual({ 'usage:i1:loc-1:': usage });

    answer.resolve(posted);
    await expect(sending).resolves.toMatchObject({ ok: true, awaitingWitness: false });
    expect(jest.mocked(postInventoryTransaction).mock.calls[0][1]).toMatchObject({ RequestId: 'req-1' });
    expect(useInventoryStore.getState().unresolvedWrites).toEqual({});
  });

  it('keeps an entry that got no answer or failed on the server, and frees it once the server refuses it', async () => {
    const entry = { kind: 'return' as const, input: { RequestId: 'req-2', IssuanceId: 'iss-1', Revision: 4, ToLocationId: 'loc-1', Quantity: 1, Condition: 0, Note: null } };
    jest.mocked(returnInventory).mockRejectedValueOnce(networkError()).mockRejectedValueOnce(httpError(500)).mockRejectedValueOnce(httpError(403));

    await expect(useInventoryStore.getState().sendMemberWrite('return:iss-1', entry)).resolves.toMatchObject({ ok: false, error: { code: 'network' } });
    expect(useInventoryStore.getState().unresolvedWrites).toEqual({ 'return:iss-1': entry });
    await expect(useInventoryStore.getState().sendMemberWrite('return:iss-1', entry)).resolves.toMatchObject({ ok: false, error: { code: 'server' } });
    expect(useInventoryStore.getState().unresolvedWrites).toEqual({ 'return:iss-1': entry });

    await expect(useInventoryStore.getState().sendMemberWrite('return:iss-1', entry)).resolves.toMatchObject({ ok: false, error: { code: 'forbidden' } });
    expect(useInventoryStore.getState().unresolvedWrites).toEqual({});
  });

  it.each(['logout', 'department-switch', 'server-switch'] as const)('lets an answer that lands after a %s hold, free or show nothing in the next session', async (reason) => {
    const lost = deferred<InventoryApiResult<InventoryResult>>();
    jest.mocked(postInventoryTransaction).mockReturnValueOnce(lost.promise);
    const sending = useInventoryStore.getState().sendMemberWrite('usage:i1:loc-1:', usage);

    await defaultResetRegistry.getStoreResets().get('data.inventory')?.(reason);
    expect(useInventoryStore.getState().unresolvedWrites).toEqual({});

    // The next session's own entry for the same thing, held while the late answer comes in.
    const next = { kind: 'usage' as const, input: { ...usage.input, requestId: 'req-next' } };
    useInventoryStore.getState().holdUnresolvedWrite('usage:i1:loc-1:', next);
    lost.resolve(posted);
    await expect(sending).resolves.toBeNull();
    expect(useInventoryStore.getState().unresolvedWrites).toEqual({ 'usage:i1:loc-1:': next });

    const refused = deferred<InventoryApiResult<InventoryResult>>();
    jest.mocked(postInventoryTransaction).mockReturnValueOnce(refused.promise);
    const failing = useInventoryStore.getState().sendMemberWrite('usage:i1:loc-2:', usage);
    await defaultResetRegistry.getStoreResets().get('data.inventory')?.(reason);
    refused.reject(networkError());
    await expect(failing).resolves.toBeNull();
    expect(useInventoryStore.getState().unresolvedWrites).toEqual({});
    expect(useInventoryStore.getState().actionError).toBeNull();
  });
});

describe('inventory store: stock positions', () => {
  beforeEach(() => jest.mocked(getInventoryStocks).mockReset());

  it('keeps an item stock list and a location stock list whole when one item at one location is read', async () => {
    const everywhere = [stock('s1', 'loc-1', 4), stock('s2', 'loc-2', 9)];
    useInventoryStore.setState({ stocksByItem: { i1: everywhere }, stocksByLocation: { 'loc-1': [stock('s1', 'loc-1', 4)] } });
    jest.mocked(getInventoryStocks).mockResolvedValue(ok({ Items: [stock('s1', 'loc-1', 3)], HasMore: false }));

    expect(await useInventoryStore.getState().fetchStocks({ itemId: 'i1', locationId: 'loc-1' })).toEqual([stock('s1', 'loc-1', 3)]);
    expect(useInventoryStore.getState().stocksByItem.i1).toEqual(everywhere);
    expect(useInventoryStore.getState().stocksByLocation['loc-1']).toEqual([stock('s1', 'loc-1', 4)]);

    jest.mocked(getInventoryStocks).mockRejectedValue(networkError());
    expect(await useInventoryStore.getState().fetchStocks({ itemId: 'i1', locationId: 'loc-2' })).toEqual([stock('s2', 'loc-2', 9)]);

    jest.mocked(getInventoryStocks).mockResolvedValue(ok({ Items: [stock('s3', 'loc-3', 1)], HasMore: false }));
    await useInventoryStore.getState().fetchStocks({ itemId: 'i1' });
    expect(useInventoryStore.getState().stocksByItem.i1).toEqual([stock('s3', 'loc-3', 1)]);
  });
});
