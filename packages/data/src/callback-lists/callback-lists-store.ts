import { getMyCallbackLists, getMyOfferHistory } from '@resgrid/api';
import type { MyCallbackPositionData, MyOfferHistoryData } from '@resgrid/models';
import { create } from 'zustand';

import { unwrapList } from '../core/envelope';
import { registerDataStoreReset } from '../core/reset';
import { getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

// Workforce Pro SM6 Hiring Assistant ranking lists, the member's own side (Workforce.Pro + Workforce.HiringAssistant). Online only and
// kept in memory: a member's place moves with every offer the department makes, so nothing is written to the device. The server
// answers only the caller's own place, hours, ledger rows and past offers (never another member's), and decides every right.

/** How many past offers My offer history reads (Core's default). */
export const CALLBACK_HISTORY_TAKE = 50;

/** Unknown until GetMyLists answers; unavailable once a read answers 404 (Workforce Pro or the Hiring Assistant is off). */
export type CallbackListsAvailability = 'unknown' | 'available' | 'unavailable';

type CallbackListsSlice = 'lists' | 'history';

interface CallbackListsData extends SliceMeta<CallbackListsSlice> {
  availability: CallbackListsAvailability;
  /** The member's own place on each list they are on; null until read. */
  myLists: MyCallbackPositionData[] | null;
  /** The member's own past offers and forced hires, newest first; null until read. */
  history: MyOfferHistoryData[] | null;
}

export interface CallbackListsState extends CallbackListsData {
  fetchMyLists: (options?: FetchOptions) => Promise<MyCallbackPositionData[] | null>;
  fetchHistory: (options?: FetchOptions) => Promise<MyOfferHistoryData[] | null>;
}

const initialData = (): CallbackListsData => ({ ...emptySliceMeta<CallbackListsSlice>(), availability: 'unknown', myLists: null, history: null });

let runner: SliceRunner<CallbackListsSlice, CallbackListsState>;

export const useCallbackListsStore = create<CallbackListsState>()((set, get) => {
  runner = createSliceRunner<CallbackListsSlice, CallbackListsState>('callback-lists', set);
  const ctx = () => getDataApiContext();

  /** The Hiring Assistant is off (a read answered 404): nothing it held is shown again. */
  const markUnavailable = (): void => set({ ...initialData(), availability: 'unavailable' });

  return {
    ...initialData(),

    fetchMyLists: async (options) => {
      const result = await runner.run(
        'lists',
        async () => unwrapList(await getMyCallbackLists(ctx())),
        (myLists) => ({ myLists, availability: 'available' as const }),
        { trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      if (!result.stale && result.error?.status === 404) markUnavailable();

      return get().myLists;
    },

    fetchHistory: async (options) => {
      const result = await runner.run(
        'history',
        async () => unwrapList(await getMyOfferHistory(ctx(), { take: CALLBACK_HISTORY_TAKE })),
        (history) => ({ history, availability: 'available' as const }),
        { trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      if (!result.stale && result.error?.status === 404) markUnavailable();

      return get().history;
    },
  };
});

// A member's place and past offers are theirs: a sign-out, department switch or "Clear all local data" drops them with the rest.
registerDataStoreReset<CallbackListsState>('callback-lists', useCallbackListsStore, initialData, () => runner.invalidate());
