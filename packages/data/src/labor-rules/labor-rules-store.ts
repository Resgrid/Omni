import { checkLaborRulesForShiftDay } from '@resgrid/api';
import type { CheckLaborRulesResultData } from '@resgrid/models';
import { create } from 'zustand';

import { unwrapItem } from '../core/envelope';
import { registerDataStoreReset } from '../core/reset';
import { getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type SliceMeta, type SliceRunner } from '../core/slices';

// Shifts SM4 labor rules (Shifts.LaborRules, free tier): the advance check of a shift day sign-up, so a member sees a refusal or the
// need for a reason before sending it. Advisory only: the sign-up itself is gated again by the server, which is what counts. Online
// only and kept in memory; rule sets are managed on the web.

type LaborRulesSlice = 'check';

interface LaborRulesData extends SliceMeta<LaborRulesSlice> {
  /** The caller's last check of a shift day, by shift day id. */
  checksByDayId: Record<string, CheckLaborRulesResultData>;
}

export interface LaborRulesState extends LaborRulesData {
  /**
   * Checks signing the caller up for a shift day; always asks again (hours change with every sign-up). Null when nothing could be read:
   * no answer, the flag is off or the day is not found (404); the sign-up's own answer still applies the rules.
   */
  checkShiftDay: (shiftDayId: string) => Promise<CheckLaborRulesResultData | null>;
}

const initialData = (): LaborRulesData => ({
  ...emptySliceMeta<LaborRulesSlice>(),
  checksByDayId: {},
});

const SHIFT_DAY_ID = /^\d{1,10}$/;

let runner: SliceRunner<LaborRulesSlice, LaborRulesState>;

const withoutDay = (checks: LaborRulesData['checksByDayId'], id: string): LaborRulesData['checksByDayId'] => {
  if (!(id in checks)) return checks;
  const next = { ...checks };

  delete next[id];

  return next;
};

export const useLaborRulesStore = create<LaborRulesState>()((set) => {
  runner = createSliceRunner<LaborRulesSlice, LaborRulesState>('labor-rules', set);
  const ctx = () => getDataApiContext();

  return {
    ...initialData(),

    checkShiftDay: async (shiftDayId) => {
      const id = shiftDayId.trim();

      if (!SHIFT_DAY_ID.test(id)) return null;

      const result = await runner.run(
        'check',
        async () => unwrapItem(await checkLaborRulesForShiftDay(ctx(), { shiftDayId: Number(id) })),
        (check, state) => ({ checksByDayId: check ? { ...state.checksByDayId, [id]: check } : withoutDay(state.checksByDayId, id) }),
        { flightKey: `check:${id}`, raceKey: `check:${id}`, trailing: true }
      );

      if (result.ok) return result.value;

      // An earlier check says nothing once the day cannot be checked again.
      if (!result.stale) set((state) => ({ checksByDayId: withoutDay(state.checksByDayId, id) }));

      return null;
    },
  };
});

registerDataStoreReset<LaborRulesState>('labor-rules', useLaborRulesStore, initialData, () => runner.invalidate());
