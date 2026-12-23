import {
  cancelInventoryCount,
  completeInventoryCount,
  getInventoryAccess,
  getInventoryAsset,
  getInventoryAssets,
  getInventoryCount,
  getInventoryCounts,
  getInventoryIssuances,
  getInventoryItem,
  getInventoryItems,
  getInventoryLocation,
  getInventoryLocations,
  getInventoryStocks,
  getUnitEquipment,
  issueInventory,
  postInventoryTransaction,
  returnInventory,
  saveInventoryCount,
  startInventoryCount,
} from '@resgrid/api';
import {
  type InventoryApiResult,
  type InventoryAsset,
  type InventoryCount,
  type InventoryCountDetail,
  type InventoryCountResult,
  InventoryCountStatus,
  type InventoryEquipment,
  type InventoryFieldAccess,
  type InventoryIssuance,
  InventoryIssuanceStatus,
  type InventoryIssueInput,
  type InventoryItem,
  type InventoryLocation,
  type InventoryPage,
  type InventoryResult,
  type InventoryReturnInput,
  type InventoryStock,
  InventoryTransactionType,
} from '@resgrid/models';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { assertV4Success, unwrapItem, unwrapList } from '../core/envelope';
import { type DataError, toDataError } from '../core/errors';
import { defineDataHandler, submitWrite, type WriteResult } from '../core/outbox';
import { dataPersistOptions, registerPersistedStore } from '../core/persist';
import { registerDataStoreReset } from '../core/reset';
import { generateDataId, getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

export const INVENTORY_COUNT_SAVE_EVENT = 'inventory.count.save';

/** Saves of one count coalesce: the newest line set replaces queued older ones. */
export const inventoryCountCoalesceKey = (countId: string): string => `inventory-count:${countId}`;

type InventorySlice = 'access' | 'equipment' | 'count' | 'counts' | 'memberAccess' | 'items' | 'assets' | 'locations' | 'stocks' | 'issuances';

/** The member catalog's lists, each read on its own (one can fail while the others load). */
export type InventoryCatalogSlice = 'items' | 'assets' | 'locations';

const INVENTORY_CATALOG_SLICES: readonly InventoryCatalogSlice[] = ['items', 'assets', 'locations'];

/** Catalog pages read for a member's look-up (the server pages up to 500 rows; a larger catalog is searched in what loaded). */
export const INVENTORY_CATALOG_MAX_PAGES = 4;

/** Key of the department-wide access in `accessByUnit` (GetAccess without a unit). */
export const MEMBER_ACCESS_KEY = 'member';

/** Recent counts kept per unit (newest first). */
export const INVENTORY_RECENT_COUNTS_MAX = 25;

/** Unit inventory for the active unit (`inventory` module). */
interface InventoryData extends SliceMeta<InventorySlice> {
  accessByUnit: Record<string, InventoryFieldAccess>;
  equipmentByUnit: Record<string, InventoryEquipment[]>;
  countsById: Record<string, InventoryCountDetail>;
  /** Recent counts of a unit's locations (`GetCounts` per location), newest snapshot first. */
  countsByUnit: Record<string, InventoryCount[]>;
  /**
   * Counted values entered on this device and not yet accepted by the server, per count then line. They survive an app
   * kill (a count can take a while on an apparatus); entries are dropped once the server holds the same value, and when
   * the count completes or is cancelled.
   */
  observedByCount: Record<string, Record<string, number>>;
  /** Completion request ids (idempotency keys), kept across retries of the same count until it completes. */
  completionIdByCount: Record<string, string>;
  /** Member inventory (Industrial ERT G5 M4): the catalog, serialized assets and locations the member may see, for look-up offline. */
  items: InventoryItem[];
  assets: InventoryAsset[];
  locations: InventoryLocation[];
  /**
   * The catalog lists a full read has loaded (kept with the offline copy). A row read by id lands in its list too, so a
   * list that is not empty is not yet one the member can search.
   */
  catalogLoaded: Partial<Record<InventoryCatalogSlice, true>>;
  /** Stock positions by item id and by location id, as last read. */
  stocksByItem: Record<string, InventoryStock[]>;
  stocksByLocation: Record<string, InventoryStock[]>;
  /** What is issued to the signed-in member (outstanding first). */
  myIssuances: InventoryIssuance[];
  /**
   * Member writes that are in flight, got no answer, or failed on the server, and so may have been recorded, by what they
   * act on (the screen's key). Their retry sends the same entry under the same request id, so it posts once even after the
   * sheet closed or the app stopped mid-request. Each goes once an answer settles it, and all of them at sign-out or a
   * department or server switch.
   */
  unresolvedWrites: Record<string, UnresolvedInventoryWrite>;
  actionError: DataError | null;
}

/** A member write's answer: posted, posted but held for a witness (controlled items), or refused / not reached. */
export type InventoryWriteOutcome = { ok: true; awaitingWitness: boolean; result: InventoryResult | null } | { ok: false; error: DataError };

export interface RecordUsageInput {
  /** A GUID the screen keeps across retries of the same entry, so a resend posts once. */
  requestId: string;
  itemId: string;
  locationId: string;
  quantity: number;
  lotId?: string | null;
  assetId?: string | null;
  note?: string | null;
}

/** A member write as it was sent, kept until an answer settles it. */
export type UnresolvedInventoryWrite = { kind: 'usage'; input: RecordUsageInput } | { kind: 'issue'; input: InventoryIssueInput } | { kind: 'return'; input: InventoryReturnInput };

export interface InventoryCountSavePayload {
  countId: string;
  body: Record<string, unknown>;
}

export interface InventoryState extends InventoryData {
  fetchAccess: (unitId: number | string, options?: FetchOptions) => Promise<void>;
  fetchEquipment: (unitId: number | string, options?: FetchOptions) => Promise<void>;
  fetchCount: (countId: string, options?: FetchOptions) => Promise<InventoryCountDetail | null>;
  /** Online: the server snapshots expected quantities. */
  startCount: (body: Record<string, unknown>) => Promise<InventoryCountDetail | null>;
  /** Offline-capable line counts (Unit scope). */
  saveCount: (countId: string, body: Record<string, unknown>) => Promise<WriteResult>;
  /** Online: completion posts the variances (a controlled-substance variance awaits a witness). */
  completeCount: (body: Record<string, unknown>) => Promise<InventoryCountResult | null>;
  cancelCount: (body: Record<string, unknown>) => Promise<boolean>;
  /** Recent counts of the unit's locations (only people who may count see them). */
  fetchCounts: (unitId: number | string, locationIds: readonly string[], options?: FetchOptions) => Promise<void>;
  setObserved: (countId: string, lineId: string, quantity: number) => void;
  /** Drops entered values: all of a count's, or only the given lines'. */
  clearObserved: (countId: string, lineIds?: readonly string[]) => void;
  /** The count's completion request id, created once and reused by every retry. */
  completionIdFor: (countId: string) => string;
  /** Department-wide access for the member (kept under `MEMBER_ACCESS_KEY`). */
  fetchMemberAccess: (options?: FetchOptions) => Promise<InventoryFieldAccess | null>;
  /** The catalog, assets and locations for look-up (first pages, up to `INVENTORY_CATALOG_MAX_PAGES`). */
  fetchCatalog: (options?: FetchOptions) => Promise<void>;
  /** Reads the catalog lists among `needed` that no full read has loaded yet or whose last read failed (each list loads on its own). */
  fetchMissingCatalog: (needed: readonly InventoryCatalogSlice[]) => Promise<void>;
  /** One item, asset or location by id (a scanned label can name one past the pages read), merged into the lists. */
  fetchItem: (id: string) => Promise<InventoryItem | null>;
  fetchAsset: (id: string) => Promise<InventoryAsset | null>;
  fetchLocation: (id: string) => Promise<InventoryLocation | null>;
  fetchStocks: (filter: { itemId?: string; locationId?: string }, options?: FetchOptions) => Promise<InventoryStock[]>;
  fetchMyIssuances: (userId: string, options?: FetchOptions) => Promise<void>;
  /** Online: a Consume line from a location (Record inventory usage, or Adjust inventory). */
  recordUsage: (input: RecordUsageInput) => Promise<InventoryWriteOutcome>;
  /** Online: issues gear from a location (Issue inventory). */
  issue: (input: InventoryIssueInput) => Promise<InventoryWriteOutcome>;
  /** Online: returns an issuance to a location. */
  returnIssuance: (input: InventoryReturnInput) => Promise<InventoryWriteOutcome>;
  /** Keeps a write that may have been recorded under `key`, until `releaseUnresolvedWrite` (an answer settled it). */
  holdUnresolvedWrite: (key: string, write: UnresolvedInventoryWrite) => void;
  releaseUnresolvedWrite: (key: string) => void;
  /**
   * Sends a member write, held under `key` from before it goes: the app can stop before the answer comes, and the entry
   * must then go again unchanged. An answer settles it (posted, or refused for good); no answer or a server failure keeps
   * it. Resolves null when the session changed while it was in flight (sign-out, department or server switch): that answer
   * belongs to the session before, and holds, frees or shows nothing in this one.
   */
  sendMemberWrite: (key: string, write: UnresolvedInventoryWrite) => Promise<InventoryWriteOutcome | null>;
}

/** A write that got no answer, or failed on the server, may have been recorded: only the same entry may go again. */
const mayHaveBeenRecorded = (error: DataError): boolean => error.code === 'network' || error.code === 'timeout' || error.code === 'server';

/**
 * Rows read by id this session (a scanned label can name one past the catalog pages read): a catalog read that does not
 * return them keeps them, whichever answer lands first.
 */
const readById: Record<InventoryCatalogSlice, Set<string>> = { items: new Set(), assets: new Set(), locations: new Set() };

/** What a member's look-up lists: active items, and assets and locations that are not deleted. */
const listedItem = (item: InventoryItem): boolean => !item.IsDeleted && item.IsActive !== false;
const listedRow = (row: { IsDeleted?: boolean }): boolean => !row.IsDeleted;

/** A catalog read's rows the member may see, plus rows read by id this session that the read did not return. */
function applyCatalogRows<T extends { Id: string }>(read: readonly T[], current: readonly T[], byId: ReadonlySet<string>, listed: (row: T) => boolean): T[] {
  const readIds = new Set(read.map((row) => row.Id));

  return [...read.filter(listed), ...current.filter((row) => byId.has(row.Id) && !readIds.has(row.Id))];
}

/** A row read by id, merged into its list: added or replaced when the member may see it, else dropped (as a catalog read would). */
function applyRowById<T extends { Id: string }>(rows: readonly T[], row: T, byId: Set<string>, listed: (row: T) => boolean): T[] {
  byId.add(row.Id);

  return listed(row) ? upsertById(rows, row) : rows.filter((existing) => existing.Id !== row.Id);
}

const initialData = (): InventoryData => {
  Object.values(readById).forEach((ids) => ids.clear());

  return {
    ...emptySliceMeta<InventorySlice>(),
    accessByUnit: {},
    equipmentByUnit: {},
    countsById: {},
    countsByUnit: {},
    observedByCount: {},
    completionIdByCount: {},
    items: [],
    assets: [],
    locations: [],
    catalogLoaded: {},
    stocksByItem: {},
    stocksByLocation: {},
    myIssuances: [],
    unresolvedWrites: {},
    actionError: null,
  };
};

/** Reads up to `maxPages` pages of a paged inventory list (stops at the first page without more). */
export async function readInventoryPages<T>(readPage: (page: number) => Promise<InventoryApiResult<InventoryPage<T>>>, maxPages: number = INVENTORY_CATALOG_MAX_PAGES): Promise<T[]> {
  const rows: T[] = [];

  for (let page = 0; page < maxPages; page += 1) {
    const data = unwrapItem(await readPage(page));

    rows.push(...(Array.isArray(data?.Items) ? data.Items : []));

    if (!data?.HasMore) break;
  }

  return rows;
}

/** `rows` with `row` in place of the one with its id (or added). */
const upsertById = <T extends { Id: string }>(rows: readonly T[], row: T): T[] => (rows.some((existing) => existing.Id === row.Id) ? rows.map((existing) => (existing.Id === row.Id ? row : existing)) : [...rows, row]);

/** Outstanding (and partly returned) issuances first, newest first within each. */
const byOutstandingFirst = (a: InventoryIssuance, b: InventoryIssuance): number => {
  const open = (row: InventoryIssuance): number => (row.Status === InventoryIssuanceStatus.Outstanding || row.Status === InventoryIssuanceStatus.PartiallyReturned ? 0 : 1);

  return open(a) - open(b) || String(b.IssuedOn ?? '').localeCompare(String(a.IssuedOn ?? ''));
};

const bodyCountId = (body: Record<string, unknown>): string | null => (typeof body.CountId === 'string' && body.CountId !== '' ? body.CountId : null);

const withoutKey = <T>(record: Record<string, T>, key: string): Record<string, T> => {
  if (!(key in record)) return record;
  const copy = { ...record };
  delete copy[key];

  return copy;
};

/** Drops entered values the server now holds (after a save is accepted); values changed since stay pending. */
export const settleObserved = (observedByCount: Record<string, Record<string, number>>, countId: string, detail: InventoryCountDetail): Record<string, Record<string, number>> => {
  const observed = observedByCount[countId];

  if (!observed) return observedByCount;
  const remaining = Object.fromEntries(Object.entries(observed).filter(([lineId, quantity]) => detail.Lines.find((line) => line.Id === lineId)?.CountedQuantity !== quantity));

  if (Object.keys(remaining).length === 0) return withoutKey(observedByCount, countId);

  return { ...observedByCount, [countId]: remaining };
};

/** Newest snapshot first; rows without a snapshot time last. */
const byNewestSnapshot = (a: InventoryCount, b: InventoryCount): number => String(b.SnapshotOn ?? '').localeCompare(String(a.SnapshotOn ?? ''));

const dataOf = <T>(result: InventoryApiResult<T>): T | null => unwrapItem<T>(result);

let runner: SliceRunner<InventorySlice, InventoryState>;

export const useInventoryStore = create<InventoryState>()(
  persist(
    (set, get) => {
      runner = createSliceRunner<InventorySlice, InventoryState>('inventory', set);
      const ctx = () => getDataApiContext();

      /** A member write (online): the screen keeps the RequestId across retries, so a resend after a lost answer posts once. */
      const write = async (send: () => Promise<InventoryApiResult<InventoryResult>>): Promise<InventoryWriteOutcome> => {
        const generation = runner.generation();
        set({ actionError: null });

        try {
          const result = dataOf(assertV4Success(await send()));

          return { ok: true, awaitingWitness: result?.AwaitingWitness === true, result };
        } catch (error) {
          const failure = toDataError(error);

          // A failure that lands after sign-out (or a department switch) is not this session's.
          if (generation === runner.generation()) set({ actionError: failure });

          return { ok: false, error: failure };
        }
      };

      const keepCount = (detail: InventoryCountDetail | null) => {
        if (detail?.Count?.Id) set((state) => ({ countsById: { ...state.countsById, [detail.Count.Id]: detail } }));

        return detail;
      };

      const catalogReads: Record<InventoryCatalogSlice, () => Promise<void>> = {
        items: async () => {
          await runner.run(
            'items',
            () => readInventoryPages((page) => getInventoryItems(ctx(), { page })),
            (items, state) => ({ items: applyCatalogRows(items, state.items, readById.items, listedItem), catalogLoaded: { ...state.catalogLoaded, items: true } })
          );
        },
        assets: async () => {
          await runner.run(
            'assets',
            () => readInventoryPages((page) => getInventoryAssets(ctx(), { page })),
            (assets, state) => ({ assets: applyCatalogRows(assets, state.assets, readById.assets, listedRow), catalogLoaded: { ...state.catalogLoaded, assets: true } })
          );
        },
        locations: async () => {
          await runner.run(
            'locations',
            () => readInventoryPages((page) => getInventoryLocations(ctx(), { page })),
            (locations, state) => ({ locations: applyCatalogRows(locations, state.locations, readById.locations, listedRow), catalogLoaded: { ...state.catalogLoaded, locations: true } })
          );
        },
      };

      const readCatalog = async (slices: readonly InventoryCatalogSlice[]): Promise<void> => {
        await Promise.all(slices.map((slice) => catalogReads[slice]()));
      };

      return {
        ...initialData(),
        fetchAccess: async (unitId) => {
          await runner.run(
            'access',
            async () => dataOf(await getInventoryAccess(ctx(), { unitId })),
            (access, state) => (access ? { accessByUnit: { ...state.accessByUnit, [String(unitId)]: access } } : {}),
            {
              flightKey: `access:${unitId}`,
            }
          );
        },
        fetchEquipment: async (unitId) => {
          await runner.run(
            'equipment',
            async () => unwrapList(await getUnitEquipment(ctx(), { unitId })),
            (list, state) => ({ equipmentByUnit: { ...state.equipmentByUnit, [String(unitId)]: list } }),
            {
              flightKey: `equipment:${unitId}`,
            }
          );
        },
        fetchCount: async (countId, options) => {
          const cached = get().countsById[countId];

          if (cached && !options?.bypassCache) return cached;

          const result = await runner.run(
            'count',
            async () => dataOf(await getInventoryCount(ctx(), { id: countId })),
            (detail, state) =>
              detail
                ? {
                    countsById: { ...state.countsById, [countId]: detail },
                    // A count that left Draft (completed, cancelled, awaiting a witness elsewhere) takes no more entries.
                    ...(detail.Count.Status === InventoryCountStatus.Draft ? {} : { observedByCount: withoutKey(state.observedByCount, countId) }),
                  }
                : {},
            {
              flightKey: `count:${countId}`,
            }
          );

          return result.ok ? result.value : (cached ?? null);
        },
        startCount: async (body) => {
          set({ actionError: null });

          try {
            return keepCount(dataOf(assertV4Success(await startInventoryCount(ctx(), body))));
          } catch (error) {
            set({ actionError: toDataError(error) });

            return null;
          }
        },
        saveCount: (countId, body) => submitWrite<InventoryCountSavePayload>({ type: INVENTORY_COUNT_SAVE_EVENT, payload: { countId, body }, coalesceKey: inventoryCountCoalesceKey(countId) }),
        completeCount: async (body) => {
          set({ actionError: null });

          try {
            const result = dataOf(assertV4Success(await completeInventoryCount(ctx(), body)));
            const countId = bodyCountId(body);

            // Done on the server (posted, or held for a witness): nothing entered here is pending any more.
            if (countId) set((state) => ({ observedByCount: withoutKey(state.observedByCount, countId), completionIdByCount: withoutKey(state.completionIdByCount, countId) }));

            return result;
          } catch (error) {
            set({ actionError: toDataError(error) });

            return null;
          }
        },
        cancelCount: async (body) => {
          set({ actionError: null });

          try {
            assertV4Success(await cancelInventoryCount(ctx(), body));
            const countId = bodyCountId(body);

            if (countId) {
              const cancelled = (count: InventoryCount): InventoryCount => (count.Id === countId ? { ...count, Status: InventoryCountStatus.Cancelled } : count);
              set((state) => {
                const detail = state.countsById[countId];

                return {
                  countsById: detail ? { ...state.countsById, [countId]: { ...detail, Count: cancelled(detail.Count) } } : state.countsById,
                  countsByUnit: Object.fromEntries(Object.entries(state.countsByUnit).map(([unitId, counts]) => [unitId, counts.map(cancelled)])),
                  observedByCount: withoutKey(state.observedByCount, countId),
                  completionIdByCount: withoutKey(state.completionIdByCount, countId),
                };
              });
            }

            return true;
          } catch (error) {
            set({ actionError: toDataError(error) });

            return false;
          }
        },
        fetchCounts: async (unitId, locationIds) => {
          const ids = [...new Set(locationIds.filter((id) => id !== ''))];
          await runner.run(
            'counts',
            async () => {
              // The API types GetCounts loosely (UnknownV4Result); its Data is one page of counts.
              const pageOf = async (locationId: string): Promise<InventoryCount[]> => {
                const page = unwrapItem(await getInventoryCounts(ctx(), { page: 0, locationId })) as InventoryPage<InventoryCount> | null;

                return Array.isArray(page?.Items) ? page.Items : [];
              };

              const pages = await Promise.all(ids.map(pageOf));
              const unique = new Map<string, InventoryCount>();
              pages.flat().forEach((count) => unique.set(count.Id, count));

              return [...unique.values()].sort(byNewestSnapshot).slice(0, INVENTORY_RECENT_COUNTS_MAX);
            },
            (counts, state) => ({ countsByUnit: { ...state.countsByUnit, [String(unitId)]: counts } }),
            { flightKey: `counts:${unitId}` }
          );
        },
        setObserved: (countId, lineId, quantity) => set((state) => ({ observedByCount: { ...state.observedByCount, [countId]: { ...(state.observedByCount[countId] ?? {}), [lineId]: quantity } } })),
        clearObserved: (countId, lineIds) =>
          set((state) => {
            if (!lineIds) return { observedByCount: withoutKey(state.observedByCount, countId) };
            const remaining = { ...(state.observedByCount[countId] ?? {}) };
            lineIds.forEach((lineId) => delete remaining[lineId]);

            return { observedByCount: Object.keys(remaining).length > 0 ? { ...state.observedByCount, [countId]: remaining } : withoutKey(state.observedByCount, countId) };
          }),
        completionIdFor: (countId) => {
          const existing = get().completionIdByCount[countId];

          if (existing) return existing;
          const id = generateDataId();
          set((state) => ({ completionIdByCount: { ...state.completionIdByCount, [countId]: id } }));

          return id;
        },
        fetchMemberAccess: async () => {
          const result = await runner.run(
            'memberAccess',
            async () => dataOf(await getInventoryAccess(ctx(), {})),
            (access, state) => (access ? { accessByUnit: { ...state.accessByUnit, [MEMBER_ACCESS_KEY]: access } } : {})
          );

          return result.ok ? result.value : (get().accessByUnit[MEMBER_ACCESS_KEY] ?? null);
        },
        fetchCatalog: async () => {
          await readCatalog(INVENTORY_CATALOG_SLICES);
        },
        fetchMissingCatalog: async (needed) => {
          const state = get();

          // A list holding only rows read by id (a scanned label) has not been read in full yet.
          await readCatalog(needed.filter((slice) => state.catalogLoaded[slice] !== true || !!state.errors[slice]));
        },
        fetchItem: async (id) => {
          const result = await runner.run(
            'items',
            async () => dataOf(await getInventoryItem(ctx(), { itemId: id })),
            (item, state) => (item?.Id ? { items: applyRowById(state.items, item, readById.items, listedItem) } : {}),
            {
              flightKey: `item:${id}`,
              raceKey: `item:${id}`,
            }
          );

          return result.ok ? result.value : (get().items.find((item) => item.Id === id) ?? null);
        },
        fetchAsset: async (id) => {
          const result = await runner.run(
            'assets',
            async () => dataOf(await getInventoryAsset(ctx(), { id })),
            (asset, state) => (asset?.Id ? { assets: applyRowById(state.assets, asset, readById.assets, listedRow) } : {}),
            {
              flightKey: `asset:${id}`,
              raceKey: `asset:${id}`,
            }
          );

          return result.ok ? result.value : (get().assets.find((asset) => asset.Id === id) ?? null);
        },
        fetchLocation: async (id) => {
          const result = await runner.run(
            'locations',
            async () => dataOf(await getInventoryLocation(ctx(), { id })),
            (location, state) => (location?.Id ? { locations: applyRowById(state.locations, location, readById.locations, listedRow) } : {}),
            {
              flightKey: `location:${id}`,
              raceKey: `location:${id}`,
            }
          );

          return result.ok ? result.value : (get().locations.find((location) => location.Id === id) ?? null);
        },
        fetchStocks: async (filter) => {
          const key = `stocks:${filter.itemId ?? ''}:${filter.locationId ?? ''}`;

          // An item's stock everywhere, or a location's stock of everything; one item at one location is neither list.
          const itemOnly = filter.itemId && !filter.locationId ? filter.itemId : null;
          const locationOnly = filter.locationId && !filter.itemId ? filter.locationId : null;

          const result = await runner.run(
            'stocks',
            () => readInventoryPages((page) => getInventoryStocks(ctx(), { page, ...filter }), 2),
            (stocks, state) => {
              const patch: Partial<InventoryData> = {};

              if (itemOnly) patch.stocksByItem = { ...state.stocksByItem, [itemOnly]: stocks };

              if (locationOnly) patch.stocksByLocation = { ...state.stocksByLocation, [locationOnly]: stocks };

              return patch;
            },
            { flightKey: key, raceKey: key }
          );

          if (result.ok) return result.value;
          const state = get();

          if (itemOnly) return state.stocksByItem[itemOnly] ?? [];

          if (locationOnly) return state.stocksByLocation[locationOnly] ?? [];

          return filter.itemId && filter.locationId ? (state.stocksByItem[filter.itemId] ?? []).filter((stock) => stock.LocationId === filter.locationId) : [];
        },
        fetchMyIssuances: async (userId) => {
          await runner.run(
            'issuances',
            () => readInventoryPages((page) => getInventoryIssuances(ctx(), { page, userId }), 2),
            (rows) => ({ myIssuances: rows.filter((row) => !row.IssuedToUserId || row.IssuedToUserId.toLowerCase() === userId.toLowerCase()).sort(byOutstandingFirst) }),
            { flightKey: `issuances:${userId}`, raceKey: 'issuances' }
          );
        },
        recordUsage: (input) =>
          write(() =>
            postInventoryTransaction(ctx(), {
              RequestId: input.requestId,
              Lines: [
                {
                  ItemId: input.itemId,
                  AssetId: input.assetId ?? null,
                  LotId: input.lotId ?? null,
                  FromLocationId: input.locationId,
                  ToLocationId: null,
                  Quantity: input.quantity,
                  Type: InventoryTransactionType.Consume,
                  Note: input.note?.trim() ? input.note.trim() : null,
                },
              ],
            })
          ),
        issue: (input) => write(() => issueInventory(ctx(), input)),
        returnIssuance: (input) => write(() => returnInventory(ctx(), input)),
        holdUnresolvedWrite: (key, entry) => set((state) => ({ unresolvedWrites: { ...state.unresolvedWrites, [key]: entry } })),
        releaseUnresolvedWrite: (key) => set((state) => (key in state.unresolvedWrites ? { unresolvedWrites: withoutKey(state.unresolvedWrites, key) } : state)),
        sendMemberWrite: async (key, entry) => {
          const generation = runner.generation();

          get().holdUnresolvedWrite(key, entry);
          const store = get();
          const outcome = await (entry.kind === 'usage' ? store.recordUsage(entry.input) : entry.kind === 'issue' ? store.issue(entry.input) : store.returnIssuance(entry.input));

          // A reset in between dropped the held entry with the rest of the session; nothing of this answer goes into the next.
          if (generation !== runner.generation()) return null;

          if (outcome.ok || !mayHaveBeenRecorded(outcome.error)) get().releaseUnresolvedWrite(key);

          return outcome;
        },
      };
    },
    dataPersistOptions<
      InventoryState,
      Pick<
        InventoryData,
        | 'accessByUnit'
        | 'equipmentByUnit'
        | 'countsById'
        | 'countsByUnit'
        | 'observedByCount'
        | 'completionIdByCount'
        | 'items'
        | 'assets'
        | 'locations'
        | 'catalogLoaded'
        | 'stocksByItem'
        | 'stocksByLocation'
        | 'myIssuances'
        | 'unresolvedWrites'
        | 'fetchedAt'
      >
    >({
      name: 'omni-inventory-storage',
      partialize: (state) => ({
        accessByUnit: state.accessByUnit,
        equipmentByUnit: state.equipmentByUnit,
        countsById: state.countsById,
        countsByUnit: state.countsByUnit,
        observedByCount: state.observedByCount,
        completionIdByCount: state.completionIdByCount,
        items: state.items,
        assets: state.assets,
        locations: state.locations,
        catalogLoaded: state.catalogLoaded,
        stocksByItem: state.stocksByItem,
        stocksByLocation: state.stocksByLocation,
        myIssuances: state.myIssuances,
        unresolvedWrites: state.unresolvedWrites,
        fetchedAt: state.fetchedAt,
      }),
    })
  )
);

registerPersistedStore('omni-inventory-storage', useInventoryStore);

registerDataStoreReset<InventoryState>('inventory', useInventoryStore, initialData, () => runner.invalidate());

export const inventoryCountSaveHandler = defineDataHandler<InventoryCountSavePayload, InventoryApiResult<InventoryCountDetail>>({
  type: INVENTORY_COUNT_SAVE_EVENT,
  send: async (event) => assertV4Success(await saveInventoryCount(getDataApiContext(), event.payload.body)),
  afterAck: async (event, result) => {
    const detail = result?.Data ?? null;

    if (detail) useInventoryStore.setState((state) => ({ countsById: { ...state.countsById, [event.payload.countId]: detail }, observedByCount: settleObserved(state.observedByCount, event.payload.countId, detail) }));
  },
});
