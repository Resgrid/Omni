// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { featureFlagsStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { type BidChoice, type ShiftBidActionOutcome, useShiftBidsStore } from '@resgrid/data';
import {
  type BidderView,
  type BidOptionView,
  type BidPickResult,
  type BidPickView,
  type BidRoundSummaryView,
  type BidTurnView,
  ShiftBidderState,
  type ShiftBidModuleAccess,
  ShiftBidPickKind,
  ShiftBidReason,
  ShiftBidRoundKind,
  ShiftBidRoundStatus,
} from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import commonEnglish from '../../../../i18n/src/translations/common/en.json';
import { shiftBidsFlagStatus, shiftBidsVisibility } from '../hooks/use-shift-bids-visibility';
import strings from '../i18n.en.json';
import {
  bidderStateKey,
  bidErrorKey,
  bidOptionLabel,
  bidReasonKey,
  bidRoundKindKey,
  bidRoundStatusKey,
  checkVacationPick,
  daysPerPick,
  EMPTY_DAY_SELECTION,
  fullDaySet,
  livePickCount,
  monthWeeks,
  myBidLedger,
  nextDaySelection,
  periodMonths,
  placesByDay,
  selectionDays,
} from '../lib/shift-bid-format';
import { readBidRoundParam, shiftBidRoutes } from '../routes';
import BidTurnScreen from '../screens/bid-turn';
import ShiftBidsScreen from '../screens/shift-bids';

const ROUND_ID = '6f1c2a9e-0d4b-4e3a-9b7c-2f5d8e1a4c30';
const OTHER_ROUND_ID = '0b8d4c2e-7a1f-4e9b-8c3d-5a6e7f809123';
const FLAGS = { 'Workforce.Pro': { enabled: true }, 'Workforce.Bids': { enabled: true } };

const access = (overrides: Partial<ShiftBidModuleAccess> = {}): ShiftBidModuleAccess => ({
  Offered: true,
  Writable: true,
  ReadOnly: false,
  InDunningGrace: false,
  HoldsSeat: true,
  IsDepartmentAdmin: false,
  HoldsManagePermission: false,
  ...overrides,
});

const me = (overrides: Partial<BidderView> = {}): BidderView => ({
  BidderId: 'bidder-1',
  UserId: 'user-a',
  Name: 'Sam Rivera',
  Lane: 'all',
  LaneLabel: null,
  Position: 3,
  State: ShiftBidderState.OnTurn,
  PicksMade: 0,
  PicksRemaining: 2,
  TurnDueOn: '2027-01-04T18:00:00Z',
  LastReason: ShiftBidReason.None,
  ...overrides,
});

const pickRow = (overrides: Partial<BidPickView> = {}): BidPickView => ({
  PickId: 'pick-1',
  Sequence: 1,
  BidderId: 'bidder-1',
  UserId: 'user-a',
  Kind: ShiftBidPickKind.Pick,
  Reason: ShiftBidReason.None,
  StartDate: '2027-01-11T00:00:00',
  EndDate: '2027-01-12T00:00:00',
  OnBehalf: false,
  Voided: false,
  AppliedKind: 1,
  CreatedOn: '2027-01-04T15:00:00Z',
  ...overrides,
});

const vacationTurn = (overrides: Partial<BidTurnView> = {}): BidTurnView => ({
  Access: access(),
  Round: {
    Id: ROUND_ID,
    Name: '2027 vacation bid',
    Kind: ShiftBidRoundKind.Vacation,
    Status: ShiftBidRoundStatus.Running,
    TurnMinutes: 1440,
    PicksPerMember: 2,
    PeriodStart: '2027-01-04T00:00:00',
    PeriodEnd: '2027-02-12T00:00:00',
    MinDaysPerPick: 1,
    MaxDaysPerPick: 5,
    MaxDaysPerMember: 8,
    SlotLimitPerDay: 2,
    ClosesOn: '2027-01-30T00:00:00Z',
  },
  TimeOffTypeName: 'Vacation',
  Me: me(),
  AheadOfMe: 0,
  NowBidding: null,
  MyTurn: true,
  Options: [],
  PlacesLeft: { '2027-01-05T00:00:00': 2, '2027-01-06T00:00:00': 1, '2027-01-07T00:00:00': 0, '2027-01-08T00:00:00': 2 },
  FullDays: ['2027-01-07T00:00:00'],
  MyPicks: [],
  DaysPicked: 0,
  ...overrides,
});

const option = (overrides: Partial<BidOptionView> = {}): BidOptionView => ({ OptionId: 'opt-a', Label: 'A shift', ShiftId: 4, Capacity: 3, Taken: 1, PlacesLeft: 2, CanPick: true, ...overrides });

const shiftTurn = (overrides: Partial<BidTurnView> = {}): BidTurnView =>
  vacationTurn({
    Round: {
      Id: ROUND_ID,
      Name: 'Shift bid',
      Kind: ShiftBidRoundKind.ShiftAssignment,
      Status: ShiftBidRoundStatus.Running,
      TurnMinutes: 60,
      PicksPerMember: 1,
      MinDaysPerPick: 1,
      MaxDaysPerPick: 1,
      ApplyFrom: '2027-03-01T00:00:00',
    },
    PlacesLeft: {},
    FullDays: [],
    Options: [option(), option({ OptionId: 'opt-b', Label: 'B shift', PlacesLeft: 0, CanPick: false })],
    ...overrides,
  });

const summary = (overrides: Partial<BidRoundSummaryView> = {}): BidRoundSummaryView => ({
  RoundId: ROUND_ID,
  Name: '2027 vacation bid',
  Kind: ShiftBidRoundKind.Vacation,
  Status: ShiftBidRoundStatus.Running,
  Bidders: 12,
  Finished: 2,
  Picks: 5,
  IsBidder: true,
  MyTurn: true,
  MyTurnDueOn: '2027-01-04T18:00:00Z',
  MyPosition: 3,
  MyState: ShiftBidderState.OnTurn,
  ...overrides,
});

const pickResult: BidPickResult = { Pick: pickRow(), Bidder: me({ PicksMade: 1, PicksRemaining: 1 }), LaborWarnings: 0 };

const store = {
  fetchAccess: jest.fn(async () => null),
  fetchMyRounds: jest.fn(async () => undefined),
  fetchTurn: jest.fn(async (_roundId: string) => null),
  pick: jest.fn(async (_roundId: string, _choice: BidChoice): Promise<ShiftBidActionOutcome<BidPickResult>> => ({ ok: true, value: pickResult })),
  finishTurn: jest.fn(async (_roundId: string): Promise<ShiftBidActionOutcome<BidderView>> => ({ ok: true, value: me({ State: ShiftBidderState.Done }) })),
  clearActionError: jest.fn(),
};

const toastsOf = (type: string) =>
  useToastStore
    .getState()
    .toasts.filter((toast) => toast.type === type)
    .map((toast) => toast.message);

/** The shared translations' shape: strings, or sections of them. */
type TranslationSection = { [key: string]: string | TranslationSection };

/** The feature's flat `{prefix}a.b` strings as the shared file nests them (each section made once and kept by path). */
const nest = (prefix: string, flat: Readonly<Record<string, string>>) => {
  const root: TranslationSection = {};
  const sections = new Map<string, TranslationSection>([['', root]]);

  for (const [key, value] of Object.entries(flat)) {
    const parts = key.slice(prefix.length).split('.');
    const leaf = parts.pop() ?? '';
    let path = '';
    let section = root;

    for (const part of parts) {
      path = `${path}.${part}`;
      const child = sections.get(path) ?? {};

      sections.set(path, child);
      section[part] = child;
      section = child;
    }

    section[leaf] = value;
  }

  return root;
};

const setTurn = (turn: BidTurnView) => useShiftBidsStore.setState({ turnsByRound: { [ROUND_ID]: turn } });

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  jest.mocked(router.push).mockClear();
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: ROUND_ID });
  jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
  featureFlagsStore.setState({ flags: FLAGS, isLoaded: true });
  useShiftBidsStore.setState({
    ...store,
    availability: 'available',
    access: access(),
    rounds: [],
    turnsByRound: {},
    missingRoundIds: {},
    actionError: null,
    loading: {},
    errors: {},
  });
});

afterEach(() => useToastStore.getState().clearToasts());

describe('shift bids lib', () => {
  it('labels kinds, statuses, states and reasons, and anything new generically', () => {
    expect(bidRoundKindKey(ShiftBidRoundKind.ReliefDay)).toBe('shift_bids.kind.relief_day');
    expect(bidRoundKindKey(42)).toBe('shift_bids.kind.other');
    expect(bidRoundStatusKey(ShiftBidRoundStatus.Paused)).toBe('shift_bids.status.paused');
    expect(bidRoundStatusKey(42)).toBe('shift_bids.status.other');
    expect(bidderStateKey(ShiftBidderState.Skipped)).toBe('shift_bids.state.skipped');
    expect(bidderStateKey(null)).toBe('shift_bids.state.other');
    expect(bidReasonKey(ShiftBidReason.TimedOut)).toBe('shift_bids.reason.timed_out');
    expect(bidReasonKey(ShiftBidReason.None)).toBeNull();
    expect(bidReasonKey(99)).toBeNull();
  });

  it('names options by label, a relief group by its number, and never blank', () => {
    const t = (key: string, options?: Record<string, string | number>) => (options ? `${key}:${Object.values(options).join(',')}` : key);

    expect(bidOptionLabel(t, { Label: ' A shift ', ReliefGroup: null })).toBe('A shift');
    expect(bidOptionLabel(t, { Label: null, ReliefGroup: 3 })).toBe('shift_bids.relief_group:3');
    expect(bidOptionLabel(t, { Label: '', ReliefGroup: undefined })).toBe('shift_bids.option');
  });

  it('reads places left and full days by local day, never through a time zone', () => {
    const turn = vacationTurn();

    expect([...placesByDay(turn).entries()]).toEqual([
      ['2027-01-05', 2],
      ['2027-01-06', 1],
      ['2027-01-07', 0],
      ['2027-01-08', 2],
    ]);
    expect([...fullDaySet(vacationTurn({ FullDays: ['2027-01-09T00:00:00'] }))].sort()).toEqual(['2027-01-07', '2027-01-09']);
  });

  it('chooses a range with taps: first day, then the last; an earlier day or a third tap starts again', () => {
    let selection = nextDaySelection(EMPTY_DAY_SELECTION, '2027-01-10');

    expect(selection).toEqual({ start: '2027-01-10', end: null });
    expect(selectionDays(selection)).toEqual(['2027-01-10']);
    selection = nextDaySelection(selection, '2027-01-12');
    expect(selectionDays(selection)).toEqual(['2027-01-10', '2027-01-11', '2027-01-12']);
    expect(nextDaySelection(selection, '2027-01-20')).toEqual({ start: '2027-01-20', end: null });
    expect(nextDaySelection({ start: '2027-01-10', end: null }, '2027-01-09')).toEqual({ start: '2027-01-09', end: null });
    expect(nextDaySelection({ start: '2027-01-10', end: null }, '2027-01-10')).toEqual({ start: '2027-01-10', end: '2027-01-10' });
  });

  it('checks a vacation pick as Core does: period, days per pick, days per member and full days', () => {
    const turn = vacationTurn();

    expect(checkVacationPick(EMPTY_DAY_SELECTION, turn)).toEqual({ ok: false, code: 'Empty', fullDays: [] });
    expect(checkVacationPick({ start: '2027-01-05', end: '2027-01-06' }, turn)).toEqual({ ok: true, days: 2 });
    expect(checkVacationPick({ start: '2027-01-01', end: '2027-01-05' }, turn)).toMatchObject({ ok: false, code: 'OutsidePeriod' });
    expect(checkVacationPick({ start: '2027-01-10', end: '2027-01-15' }, turn)).toMatchObject({ ok: false, code: 'TooLong' });
    expect(checkVacationPick({ start: '2027-01-10', end: null }, vacationTurn({ Round: { ...turn.Round, MinDaysPerPick: 2 } }))).toMatchObject({ ok: false, code: 'TooShort' });
    expect(checkVacationPick({ start: '2027-01-10', end: '2027-01-12' }, vacationTurn({ DaysPicked: 6 }))).toMatchObject({ ok: false, code: 'MemberLimitReached' });
    expect(checkVacationPick({ start: '2027-01-06', end: '2027-01-08' }, turn)).toEqual({ ok: false, code: 'SlotsFull', fullDays: ['2027-01-07'] });
    expect(daysPerPick({ MinDaysPerPick: 0, MaxDaysPerPick: 0 })).toEqual({ min: 1, max: 1 });
  });

  it('lays out the period a month at a time, Sunday first', () => {
    expect(periodMonths({ start: '2026-11-20', end: '2027-02-03' })).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    const weeks = monthWeeks('2027-01');

    // 1 January 2027 is a Friday.
    expect(weeks[0]).toEqual([null, null, null, null, null, '2027-01-01', '2027-01-02']);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
  });

  it('lists my picks in order without void rows, and counts only live picks', () => {
    const rows = [pickRow({ PickId: 'p2', Sequence: 5, Voided: true }), pickRow({ PickId: 'v1', Sequence: 6, Kind: ShiftBidPickKind.Void }), pickRow({ PickId: 'p1', Sequence: 2 })];

    expect(myBidLedger(rows).map((row) => row.PickId)).toEqual(['p1', 'p2']);
    expect(livePickCount(rows)).toBe(1);
  });

  it('explains member refusals and reads a manager-only code generically', () => {
    expect(bidErrorKey('SlotsFull')).toBe('shift_bids.errors.SlotsFull');
    expect(bidErrorKey('network')).toBe('shift_bids.errors.network');
    expect(bidErrorKey('NoBidders')).toBe('shift_bids.errors.unknown');
    expect(bidErrorKey('unknown')).toBe('shift_bids.errors.unknown');
    expect(bidErrorKey(null)).toBe('shift_bids.errors.unknown');
  });

  it('has every string it names, in the shared English translations too', () => {
    expect(nest('shift_bids.', strings)).toEqual(commonEnglish.shift_bids);
  });

  it('builds safe routes and reads route ids', () => {
    expect(shiftBidRoutes.list()).toBe('/shift-bids');
    expect(shiftBidRoutes.turn(ROUND_ID)).toBe(`/shift-bids/${ROUND_ID}`);
    expect(shiftBidRoutes.turn('../x')).toBeNull();
    expect(readBidRoundParam([ROUND_ID.toUpperCase(), 'x'])).toBe(ROUND_ID);
    expect(readBidRoundParam('undefined')).toBeNull();
    expect(readBidRoundParam('../x')).toBeNull();
  });
});

describe('shift bids gating', () => {
  it('decides visibility from the module, both flags and the access answer', () => {
    const base = { hasModule: true, flags: 'enabled' as const, availability: 'available' as const };

    expect(shiftBidsVisibility(base)).toBe('visible');
    expect(shiftBidsVisibility({ ...base, hasModule: false })).toBe('hidden');
    expect(shiftBidsVisibility({ ...base, flags: 'disabled' })).toBe('hidden');
    expect(shiftBidsVisibility({ ...base, availability: 'unknown' })).toBe('loading');
    expect(shiftBidsVisibility({ ...base, availability: 'unavailable' })).toBe('hidden');
    expect(shiftBidsVisibility({ ...base, availability: 'unavailable', rechecking: true })).toBe('loading');
    expect(shiftBidsVisibility({ ...base, flags: 'unknown', availability: 'unavailable' })).toBe('loading');
  });

  it('needs Workforce.Pro and Workforce.Bids both on', () => {
    expect(shiftBidsFlagStatus({ flags: FLAGS, isLoaded: true })).toBe('enabled');
    expect(shiftBidsFlagStatus({ flags: { 'Workforce.Pro': { enabled: true } }, isLoaded: true })).toBe('disabled');
    expect(shiftBidsFlagStatus({ flags: { 'Workforce.Pro': { enabled: true } }, isLoaded: false })).toBe('unknown');
    expect(shiftBidsFlagStatus({ flags: { 'Workforce.Pro': { enabled: false }, 'Workforce.Bids': { enabled: true } }, isLoaded: true })).toBe('disabled');
  });

  it('sends bids home without Workforce.Bids, reading no rounds', async () => {
    featureFlagsStore.setState({ flags: { 'Workforce.Pro': { enabled: true }, 'Workforce.Bids': { enabled: false } }, isLoaded: true });
    await render(<ShiftBidsScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(store.fetchMyRounds).not.toHaveBeenCalled();
  });

  it('sends a BT: push home when GetAccess says not offered', async () => {
    useShiftBidsStore.setState({ availability: 'unavailable', access: access({ Offered: false }) });
    // The recheck answers "not offered" again.
    store.fetchAccess.mockImplementationOnce(async () => null);
    await render(<BidTurnScreen />);
    await waitFor(() => expect(screen.getByTestId('redirect')).toHaveTextContent('/home'));
    expect(store.fetchTurn).not.toHaveBeenCalled();
  });

  it('waits for the first access answer, reading it once', async () => {
    useShiftBidsStore.setState({ availability: 'unknown' });
    await render(<ShiftBidsScreen />);
    expect(screen.getByTestId('shift-bids-gate-loading')).toBeTruthy();
    expect(store.fetchAccess).toHaveBeenCalledTimes(1);
    expect(store.fetchMyRounds).not.toHaveBeenCalled();
  });
});

describe('My bid rounds', () => {
  it('reads the rounds on focus and highlights my turn with when it ends', async () => {
    useShiftBidsStore.setState({
      rounds: [summary(), summary({ RoundId: OTHER_ROUND_ID, Name: 'Relief day bid', Kind: ShiftBidRoundKind.ReliefDay, MyTurn: false, MyTurnDueOn: null, MyPosition: 7, MyState: ShiftBidderState.Waiting })],
    });
    await render(<ShiftBidsScreen />);
    expect(store.fetchMyRounds).toHaveBeenCalledWith({ bypassCache: true });
    expect(screen.getByTestId(`shift-bid-round-${ROUND_ID}-turn`)).toHaveTextContent(/shift_bids\.your_turn_ends:/);
    expect(screen.queryByTestId(`shift-bid-round-${OTHER_ROUND_ID}-turn`)).toBeNull();
    expect(screen.getByTestId(`shift-bid-round-${OTHER_ROUND_ID}`)).toHaveTextContent(/shift_bids\.kind\.relief_day/);
    expect(screen.getByTestId(`shift-bid-round-${OTHER_ROUND_ID}`)).toHaveTextContent(/shift_bids\.your_place:7/);
    expect(screen.getByTestId(`shift-bid-round-${ROUND_ID}`)).toHaveTextContent(/shift_bids\.round_progress:2,12,5/);
  });

  it('opens the turn screen for a round', async () => {
    useShiftBidsStore.setState({ rounds: [summary()] });
    await render(<ShiftBidsScreen />);
    await fireEvent.press(screen.getByTestId(`shift-bid-round-${ROUND_ID}`));
    expect(router.push).toHaveBeenCalledWith(`/shift-bids/${ROUND_ID}`);
  });

  it('says when the member is in no rounds, and offers a retry when the read failed', async () => {
    await render(<ShiftBidsScreen />);
    expect(screen.getByTestId('shift-bids-empty')).toBeTruthy();

    await act(() => useShiftBidsStore.setState({ errors: { rounds: { code: 'server', status: 500, messageKey: 'errors.data.server' } } }));
    expect(screen.getByTestId('shift-bids-load-failed')).toBeTruthy();
  });
});

describe('Bid turn (vacation)', () => {
  it('reads the turn and shows my place, picks and the round rules', async () => {
    setTurn(vacationTurn({ MyPicks: [pickRow()], DaysPicked: 2, Me: me({ PicksMade: 1, PicksRemaining: 1 }) }));
    await render(<BidTurnScreen />);
    expect(store.fetchTurn).toHaveBeenCalledWith(ROUND_ID, { bypassCache: true });
    expect(screen.getByTestId('shift-bid-turn-now')).toHaveTextContent(/shift_bids\.your_turn_ends:/);
    expect(screen.getByTestId('shift-bid-fact-place')).toHaveTextContent(/3/);
    expect(screen.getByTestId('shift-bid-fact-picks')).toHaveTextContent('shift_bids.picks_madeshift_bids.count_of:1,2');
    expect(screen.getByTestId('shift-bid-fact-days-picked')).toHaveTextContent('shift_bids.days_pickedshift_bids.count_of:2,8');
    expect(screen.getByTestId('shift-bid-fact-per-pick')).toHaveTextContent('shift_bids.days_per_pickshift_bids.days_range:1,5');
    expect(screen.getByTestId('shift-bid-pick-pick-1')).toBeTruthy();
  });

  it('shows the places left per day and closes full days', async () => {
    setTurn(vacationTurn());
    await render(<BidTurnScreen />);
    expect(screen.getByTestId('shift-bid-day-2027-01-06-places')).toHaveTextContent('1');
    expect(screen.getByTestId('shift-bid-day-2027-01-07-places')).toHaveTextContent('shift_bids.full_short');
    expect(screen.getByTestId('shift-bid-day-2027-01-07')).toBeDisabled();
    // Before the period: not tappable.
    expect(screen.getByTestId('shift-bid-day-2027-01-03')).toBeDisabled();
  });

  it('picks a first and last day and sends them, then says it was recorded', async () => {
    setTurn(vacationTurn());
    await render(<BidTurnScreen />);
    expect(screen.getByTestId('shift-bid-pick-days')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('shift-bid-day-2027-01-05'));
    await fireEvent.press(screen.getByTestId('shift-bid-day-2027-01-06'));
    expect(screen.getByTestId('shift-bid-selection')).toHaveTextContent(/^shift_bids\.selection:.+,2$/);
    await fireEvent.press(screen.getByTestId('shift-bid-pick-days'));
    expect(store.pick).toHaveBeenCalledWith(ROUND_ID, { kind: 'days', startDate: '2027-01-05', endDate: '2027-01-06' });
    await waitFor(() => expect(toastsOf('success')).toEqual(['shift_bids.done.picked']));
    expect(screen.queryByTestId('shift-bid-selection')).toBeNull();
  });

  it('does not send a range over a full day or longer than the round allows, and says why', async () => {
    setTurn(vacationTurn());
    await render(<BidTurnScreen />);
    await fireEvent.press(screen.getByTestId('shift-bid-day-2027-01-06'));
    await fireEvent.press(screen.getByTestId('shift-bid-day-2027-01-08'));
    expect(screen.getByTestId('shift-bid-full-days')).toHaveTextContent(/shift_bids\.full_days:/);
    expect(screen.getByTestId('shift-bid-pick-days')).toBeDisabled();

    await fireEvent.press(screen.getByTestId('shift-bid-day-2027-01-11'));
    await fireEvent.press(screen.getByTestId('shift-bid-day-2027-01-16'));
    expect(screen.getByTestId('shift-bid-selection-problem')).toHaveTextContent('shift_bids.errors.TooLong');
    expect(screen.getByTestId('shift-bid-pick-days')).toBeDisabled();
    expect(store.pick).not.toHaveBeenCalled();
  });

  it('lists the full days a SlotsFull refusal names', async () => {
    setTurn(vacationTurn());
    store.pick.mockImplementationOnce(async () => ({ ok: false, code: 'SlotsFull', fullDays: ['2027-01-05'] }));
    await render(<BidTurnScreen />);
    await fireEvent.press(screen.getByTestId('shift-bid-day-2027-01-05'));
    await fireEvent.press(screen.getByTestId('shift-bid-pick-days'));
    await waitFor(() => expect(screen.getByTestId('shift-bid-full-days')).toHaveTextContent(/shift_bids\.full_days:/));
    expect(toastsOf('error')).toEqual([expect.stringMatching(/^shift_bids\.full_days:/)]);
  });

  it('reads the turn again when it is not my turn any more', async () => {
    setTurn(vacationTurn());
    store.pick.mockImplementationOnce(async () => ({ ok: false, code: 'NotYourTurn', fullDays: [] }));
    await render(<BidTurnScreen />);
    store.fetchTurn.mockClear();
    await fireEvent.press(screen.getByTestId('shift-bid-day-2027-01-05'));
    await fireEvent.press(screen.getByTestId('shift-bid-pick-days'));
    await waitFor(() => expect(toastsOf('error')).toEqual(['shift_bids.errors.NotYourTurn']));
    expect(store.fetchTurn).toHaveBeenCalledWith(ROUND_ID, { bypassCache: true });
  });

  it('finishes my turn only after the confirm step', async () => {
    setTurn(vacationTurn());
    await render(<BidTurnScreen />);
    await fireEvent.press(screen.getByTestId('shift-bid-finish'));
    expect(store.finishTurn).not.toHaveBeenCalled();
    expect(screen.getByTestId('shift-bid-finish-confirm-message')).toHaveTextContent('shift_bids.finish_confirm:2');
    await fireEvent.press(screen.getByTestId('shift-bid-finish-confirm-confirm'));
    expect(store.finishTurn).toHaveBeenCalledWith(ROUND_ID);
    await waitFor(() => expect(toastsOf('success')).toEqual(['shift_bids.done.finished']));
  });

  it('while waiting: my place, how many are ahead, who bids now, and nothing to pick', async () => {
    setTurn(vacationTurn({ MyTurn: false, AheadOfMe: 2, NowBidding: 'Alex Kim', Me: me({ State: ShiftBidderState.Waiting, TurnDueOn: null }) }));
    await render(<BidTurnScreen />);
    expect(screen.getByTestId('shift-bid-turn-waiting')).toHaveTextContent('shift_bids.wait_for_turn');
    expect(screen.getByTestId('shift-bid-fact-ahead')).toHaveTextContent(/2/);
    expect(screen.getByTestId('shift-bid-fact-now')).toHaveTextContent(/Alex Kim/);
    expect(screen.queryByTestId('shift-bid-day-picker')).toBeNull();
    expect(screen.queryByTestId('shift-bid-finish')).toBeNull();
  });

  it('offers no picks while read only', async () => {
    useShiftBidsStore.setState({ access: access({ Writable: false, ReadOnly: true }) });
    setTurn(vacationTurn({ Access: access({ Writable: false, ReadOnly: true }) }));
    await render(<BidTurnScreen />);
    expect(screen.getByTestId('shift-bids-read-only')).toBeTruthy();
    expect(screen.queryByTestId('shift-bid-pick-days')).toBeNull();
    expect(screen.queryByTestId('shift-bid-finish')).toBeNull();
  });
});

describe('Bid turn (shift, position and relief rounds)', () => {
  it('lists the choices with places left and offers Pick only where the server allows it', async () => {
    setTurn(shiftTurn());
    await render(<BidTurnScreen />);
    expect(screen.getByTestId('shift-bid-option-opt-a-places')).toHaveTextContent('shift_bids.places_left_count:2');
    expect(screen.getByTestId('shift-bid-option-opt-b-places')).toHaveTextContent('shift_bids.full');
    expect(screen.queryByTestId('shift-bid-option-opt-b-pick')).toBeNull();
    await fireEvent.press(screen.getByTestId('shift-bid-option-opt-a-pick'));
    expect(store.pick).toHaveBeenCalledWith(ROUND_ID, { kind: 'option', optionId: 'opt-a' });
    await waitFor(() => expect(toastsOf('success')).toEqual(['shift_bids.done.picked']));
  });

  it('names a relief group by its number', async () => {
    setTurn(shiftTurn({ Round: { ...shiftTurn().Round, Kind: ShiftBidRoundKind.ReliefDay }, Options: [option({ OptionId: 'relief-2', Label: null, ShiftId: null, ReliefGroup: 2 })] }));
    await render(<BidTurnScreen />);
    expect(screen.getByTestId('shift-bid-option-relief-2')).toHaveTextContent(/shift_bids\.relief_group:2/);
  });

  it('shows the choices without Pick when it is not my turn', async () => {
    setTurn(shiftTurn({ MyTurn: false, Me: me({ State: ShiftBidderState.Waiting }), Options: [option({ CanPick: false })] }));
    await render(<BidTurnScreen />);
    expect(screen.getByTestId('shift-bid-option-opt-a')).toBeTruthy();
    expect(screen.queryByTestId('shift-bid-option-opt-a-pick')).toBeNull();
  });
});

describe('Bid turn (route)', () => {
  it('refuses a route without a safe round id', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: '../x' });
    await render(<BidTurnScreen />);
    expect(screen.getByTestId('shift-bid-turn-invalid')).toBeTruthy();
    expect(store.fetchTurn).not.toHaveBeenCalled();
  });

  it('says the round was not found when the member is not in it, with a retry', async () => {
    useShiftBidsStore.setState({ missingRoundIds: { [ROUND_ID]: true }, errors: { turn: { code: 'not_found', status: 404, messageKey: 'errors.data.not_found' } } });
    await render(<BidTurnScreen />);
    expect(screen.getByTestId('shift-bid-turn-missing')).toBeTruthy();
  });

  it('offers a retry when the turn could not be read', async () => {
    useShiftBidsStore.setState({ errors: { turn: { code: 'server', status: 500, messageKey: 'errors.data.server' } } });
    await render(<BidTurnScreen />);
    expect(screen.getByTestId('shift-bid-turn-load-failed')).toBeTruthy();
  });
});
