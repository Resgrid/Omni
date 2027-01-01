import { forgiveTradeHours, getDepartmentTradeLedger, getMemberTradeLedger, getMyTradeLedger, getTradeLedgerAccess, getTradeRules } from '@resgrid/api';
import { type DepartmentTradeLedger, type MemberTradeLedger, TRADE_LEDGER_ERROR_CODES, type TradeLedgerAccess, type TradeRules } from '@resgrid/models';
import { create } from 'zustand';

import { unwrapItem } from '../core/envelope';
import { type DataError, toDataError } from '../core/errors';
import { registerDataStoreReset } from '../core/reset';
import { getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

// Shifts SM4 trade ledger (Shifts.TradeLedger, free tier): hours members owe each other for shifts worked in trades. Online only and kept in
// memory: the ledger is the server's record, read when the screen opens; the one write (forgiving hours owed) is a deliberate act the
// member makes while looking at it, so it is not queued. The server decides who may manage and forgive (`CanManage`, `CanForgive`).

/** Unknown until GetTradeLedgerAccess answers; unavailable when the flag is off (every route answers 404) or the server lacks the ledger. */
export type TradeLedgerAvailability = 'unknown' | 'available' | 'unavailable';

/** Why a forgive was refused: one of Core's codes, `network` when no answer came, `unknown` otherwise. */
export type TradeLedgerFailure = (typeof TRADE_LEDGER_ERROR_CODES)[number] | 'network' | 'unknown';

/** A Core error code as a known failure (an unknown code reads as `unknown`). */
export const tradeLedgerFailure = (code: string | null | undefined): TradeLedgerFailure => TRADE_LEDGER_ERROR_CODES.find((known) => known === code) ?? 'unknown';

/** The failure a thrown read or write stands for (no answer: `network`). */
const failureOf = (error: DataError): TradeLedgerFailure => (error.code === 'network' || error.code === 'timeout' ? 'network' : error.status === 404 ? 'trade_ledger_disabled' : 'unknown');

type TradeLedgerSlice = 'access' | 'mine' | 'member' | 'department' | 'rules';

interface TradeLedgerData extends SliceMeta<TradeLedgerSlice> {
  availability: TradeLedgerAvailability;
  access: TradeLedgerAccess | null;
  /** The member's own ledger. */
  mine: MemberTradeLedger | null;
  /** Members' ledgers a manager opened, by user id. */
  membersById: Record<string, MemberTradeLedger>;
  /** Members GetMemberTradeLedger answered 404 for (not in the manager's scope, or gone). */
  missingMemberIds: Record<string, true>;
  /** The department ledger (managers). */
  department: DepartmentTradeLedger | null;
  /** The department's trade rules (every member may read them); null until they are read. */
  rules: TradeRules | null;
  /** Why the last forgive was refused (cleared when the next one starts). */
  actionError: TradeLedgerFailure | null;
}

export interface TradeLedgerState extends TradeLedgerData {
  fetchAccess: (options?: FetchOptions) => Promise<TradeLedgerAccess | null>;
  fetchMine: (options?: FetchOptions) => Promise<MemberTradeLedger | null>;
  /** A member's ledger for a manager; null with `missingMemberIds[userId]` when the member is not in their scope. */
  fetchMember: (userId: string, options?: FetchOptions) => Promise<MemberTradeLedger | null>;
  fetchDepartment: (options?: FetchOptions) => Promise<DepartmentTradeLedger | null>;
  /** The trade rules; the shift day screen reads how much notice a trade request needs from them. */
  fetchRules: (options?: FetchOptions) => Promise<TradeRules | null>;
  /**
   * Online: forgives hours still owed on a debt (null forgives all of them), then reads again every ledger on screen that holds it. False
   * with `actionError` when refused.
   */
  forgive: (entryId: number, hours: number | null) => Promise<boolean>;
  clearActionError: () => void;
}

const initialData = (): TradeLedgerData => ({
  ...emptySliceMeta<TradeLedgerSlice>(),
  availability: 'unknown',
  access: null,
  mine: null,
  membersById: {},
  missingMemberIds: {},
  department: null,
  rules: null,
  actionError: null,
});

const withoutKey = <T>(record: Record<string, T>, key: string) => {
  if (!(key in record)) return record;
  const next = { ...record };

  delete next[key];

  return next;
};

let runner: SliceRunner<TradeLedgerSlice, TradeLedgerState>;

export const useTradeLedgerStore = create<TradeLedgerState>()((set, get) => {
  runner = createSliceRunner<TradeLedgerSlice, TradeLedgerState>('trade-ledger', set);
  const ctx = () => getDataApiContext();

  /** The ledger is off (any route answers 404 while Shifts.TradeLedger is off): nothing it held is shown again. */
  const markUnavailable = (actionError: TradeLedgerFailure | null = null): void => set({ ...initialData(), availability: 'unavailable', actionError });

  /** A read refused with 404 that only the flag explains (access, my own ledger). A read from before a reset says nothing about this one. */
  const unavailableAfter = (result: { ok: false; error?: DataError; stale?: boolean }): void => {
    if (!result.stale && result.error?.status === 404) markUnavailable();
  };

  return {
    ...initialData(),

    fetchAccess: async (options) => {
      const result = await runner.run(
        'access',
        async () => unwrapItem(await getTradeLedgerAccess(ctx())),
        (access) => ({ access, availability: access?.Enabled === true ? ('available' as const) : ('unavailable' as const) }),
        { trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      unavailableAfter(result);

      return get().access;
    },

    fetchMine: async (options) => {
      const known = get().mine;

      if (known && !options?.bypassCache) return known;

      const result = await runner.run(
        'mine',
        async () => unwrapItem(await getMyTradeLedger(ctx())),
        (mine) => ({ mine }),
        { trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      unavailableAfter(result);

      return null;
    },

    fetchMember: async (userId, options) => {
      const cached = get().membersById[userId];

      if (cached && !options?.bypassCache) return cached;

      const result = await runner.run(
        'member',
        async () => unwrapItem(await getMemberTradeLedger(ctx(), { userId })),
        (ledger, state) =>
          ledger
            ? { membersById: { ...state.membersById, [userId]: ledger }, missingMemberIds: withoutKey(state.missingMemberIds, userId) }
            : { membersById: withoutKey(state.membersById, userId), missingMemberIds: { ...state.missingMemberIds, [userId]: true as const } },
        { flightKey: `member:${userId}`, raceKey: `member:${userId}`, trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      // 404: the member is not in this manager's scope (or the ledger was turned off; the access read says which).
      if (!result.stale && result.error?.status === 404) {
        set((state) => ({ membersById: withoutKey(state.membersById, userId), missingMemberIds: { ...state.missingMemberIds, [userId]: true } }));
        void get().fetchAccess({ bypassCache: true });
      }

      return null;
    },

    fetchDepartment: async (options) => {
      const known = get().department;

      if (known && !options?.bypassCache) return known;

      const result = await runner.run(
        'department',
        async () => unwrapItem(await getDepartmentTradeLedger(ctx())),
        (department) => ({ department }),
        {
          trailing: options?.bypassCache === true,
        }
      );

      if (result.ok) return result.value;

      // 404: no longer a ledger manager (or the ledger was turned off): read the access again so the screen follows it.
      if (!result.stale && result.error?.status === 404) {
        set({ department: null });
        void get().fetchAccess({ bypassCache: true });
      }

      return null;
    },

    fetchRules: async (options) => {
      const known = get().rules;

      if (known && !options?.bypassCache) return known;

      const result = await runner.run(
        'rules',
        async () => unwrapItem(await getTradeRules(ctx())),
        (rules) => ({ rules }),
        { trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      unavailableAfter(result);

      return null;
    },

    forgive: async (entryId, hours) => {
      set({ actionError: null });
      // A write that settles after a reset (sign-out, another department) touches nothing the next session holds.
      const generation = runner.generation();
      let failure: TradeLedgerFailure | null = null;

      try {
        const result = await forgiveTradeHours(ctx(), { EntryId: entryId, Hours: hours });

        if (result?.Data?.Success !== true) failure = tradeLedgerFailure(result?.Data?.Error ?? result?.Data?.Errors?.[0]);
      } catch (cause) {
        failure = failureOf(toDataError(cause));
      }

      if (generation !== runner.generation()) return false;

      if (failure === 'trade_ledger_disabled') {
        markUnavailable(failure);

        return false;
      }

      // Done or refused (nothing_owed: someone forgave or repaid it meanwhile; not_allowed: rights changed): every ledger on screen that
      // holds the debt is read again, so it shows where the debt stands now.
      const state = get();
      const reads: Promise<unknown>[] = [];

      if (state.mine) reads.push(state.fetchMine({ bypassCache: true }));

      if (state.department) reads.push(state.fetchDepartment({ bypassCache: true }));

      for (const userId of Object.keys(state.membersById)) reads.push(state.fetchMember(userId, { bypassCache: true }));

      if (failure !== null) set({ actionError: failure });

      await Promise.all(reads);

      return failure === null;
    },

    clearActionError: () => set({ actionError: null }),
  };
});

registerDataStoreReset<TradeLedgerState>('trade-ledger', useTradeLedgerStore, initialData, () => runner.invalidate());
