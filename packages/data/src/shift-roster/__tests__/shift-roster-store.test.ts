import * as api from '@resgrid/api';
import type { RosterRangeResultData, RosterResultData } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, type DataTestRuntime, ok } from '../../__tests__/helpers';
import { rangeKey, rosterKey, SHIFT_ROSTER_KEPT_WINDOWS, useShiftRosterStore } from '../shift-roster-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return { ...actual, getRoster: jest.fn(), getRosterRange: jest.fn() };
});

const roster = (day: string): RosterResultData => ({ TimeZone: 'America/New_York', FromUtc: `${day}T05:00:00Z`, ToUtc: `${day}T05:00:00Z`, StaticCrewsOnDuty: false, Segments: [] });

const range = (day: string): RosterRangeResultData => ({ TimeZone: 'America/New_York', FromUtc: `${day}T05:00:00Z`, ToUtc: `${day}T05:00:00Z`, StaticCrewsOnDuty: false, SeatsIncluded: false, Days: [] });

/** The department-local day `offset` days after Dec 1. */
const dayOf = (offset: number): string => `2026-12-${String(offset + 1).padStart(2, '0')}`;

let runtime: DataTestRuntime;

beforeEach(async () => {
  jest.clearAllMocks();
  runtime = await createDataTestRuntime({ variant: 'bigboard' });
  await defaultResetRegistry.getStoreResets().get('data.shift-roster')?.('logout');
  jest.mocked(api.getRoster).mockImplementation(async (_ctx, params) => ok(roster(params?.start ?? '')));
  jest.mocked(api.getRosterRange).mockImplementation(async (_ctx, params) => ok(range(params?.start ?? '')));
});

describe('shift roster store: kept windows', () => {
  it('keeps the newest windows of each kind, and the read times of only the windows it keeps', async () => {
    const reads = SHIFT_ROSTER_KEPT_WINDOWS + 3;

    for (let offset = 0; offset < reads; offset++) {
      runtime.clock.advance(1000);
      await useShiftRosterStore.getState().fetchRoster({ start: dayOf(offset), end: dayOf(offset) });
      runtime.clock.advance(1000);
      await useShiftRosterStore.getState().fetchRange({ start: dayOf(offset), end: dayOf(offset) });
    }

    const { rosters, ranges, readAt } = useShiftRosterStore.getState();
    const newest = Array.from({ length: SHIFT_ROSTER_KEPT_WINDOWS }, (_, index) => dayOf(reads - 1 - index));

    expect(Object.keys(rosters).sort()).toEqual(newest.map((day) => rosterKey({ start: day, end: day })).sort());
    expect(Object.keys(ranges).sort()).toEqual(newest.map((day) => rangeKey({ start: day, end: day })).sort());
    // Every kept window has its read time, and no evicted window's time stays behind in the persisted copy.
    expect(Object.keys(readAt).sort()).toEqual([...Object.keys(rosters), ...Object.keys(ranges)].sort());
  });
});
