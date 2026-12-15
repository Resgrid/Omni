import * as api from '@resgrid/api';
import { ApiError } from '@resgrid/api';
import { type BidRoundSummaryView, type BidTurnView, ShiftBidderState, type ShiftBidModuleAccess, ShiftBidRoundKind, ShiftBidRoundStatus } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, httpError, networkError, ok } from '../../__tests__/helpers';
import { toDataError } from '../../core/errors';
import { setDataIdGenerator } from '../../core/runtime';
import { isShiftBidsUnavailable, shiftBidErrorCode, toBidLocalDay, useShiftBidsStore } from '../shift-bids-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    getShiftBidAccess: jest.fn(),
    getMyBidRounds: jest.fn(),
    getBidTurn: jest.fn(),
    pickShiftBid: jest.fn(),
    finishBidTurn: jest.fn(),
  };
});

const ROUND = '6f1c2a9e-0d4b-4e3a-9b7c-2f5d8e1a4c30';

const problem = (status: number, code: string, data?: Record<string, string[]>) => new ApiError({ kind: 'http', status, problemType: `shift_bids_${code}`, data: { type: `shift_bids_${code}`, code, ...data } });

const access = (overrides: Partial<ShiftBidModuleAccess> = {}): ShiftBidModuleAccess => ({
  Offered: true,
  Writable: true,
  ReadOnly: false,
  InDunningGrace: false,
  HoldsSeat: false,
  IsDepartmentAdmin: false,
  HoldsManagePermission: false,
  ...overrides,
});

const summary = (overrides: Partial<BidRoundSummaryView> = {}): BidRoundSummaryView => ({
  RoundId: ROUND,
  Name: '2027 vacation, round 1',
  Kind: ShiftBidRoundKind.Vacation,
  Status: ShiftBidRoundStatus.Running,
  Bidders: 12,
  Finished: 3,
  Picks: 4,
  IsBidder: true,
  MyTurn: true,
  MyTurnDueOn: '2027-01-10T18:00:00Z',
  MyPosition: 4,
  MyState: ShiftBidderState.OnTurn,
  ...overrides,
});

const turn = (overrides: Partial<BidTurnView> = {}): BidTurnView => ({
  Round: { Id: ROUND, Name: '2027 vacation, round 1', Kind: ShiftBidRoundKind.Vacation, Status: ShiftBidRoundStatus.Running, TurnMinutes: 1440, PicksPerMember: 2, MinDaysPerPick: 1, MaxDaysPerPick: 14 },
  Me: { BidderId: 'b4', UserId: 'user-a', Name: 'Sam Rivera', Position: 4, State: ShiftBidderState.OnTurn, PicksMade: 0, PicksRemaining: 2, LastReason: 0 },
  AheadOfMe: 0,
  MyTurn: true,
  Options: [],
  PlacesLeft: {},
  FullDays: [],
  MyPicks: [],
  DaysPicked: 0,
  ...overrides,
});

const pickResult = {
  Pick: {
    PickId: 'p1',
    Sequence: 5,
    BidderId: 'b4',
    UserId: 'user-a',
    Kind: 0,
    Reason: 0,
    StartDate: '2027-07-05T00:00:00',
    EndDate: '2027-07-09T00:00:00',
    OnBehalf: false,
    Voided: false,
    AppliedKind: 1,
    CreatedOn: '2027-01-10T12:00:00Z',
  },
  Bidder: { BidderId: 'b4', UserId: 'user-a', Position: 4, State: ShiftBidderState.OnTurn, PicksMade: 1, PicksRemaining: 1, LastReason: 0 },
  LaborWarnings: 0,
};

const reset = async () => defaultResetRegistry.getStoreResets().get('data.shift-bids')?.('logout');

let ids = 0;

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime({ variant: 'responder' });
  ids = 0;
  setDataIdGenerator(() => `req-${++ids}`);
  await reset();
  jest.mocked(api.getMyBidRounds).mockResolvedValue(ok([summary()]));
  jest.mocked(api.getBidTurn).mockResolvedValue(ok(turn()));
});

describe('shift bids store: access, rounds and turns', () => {
  it('is available only while GetAccess says offered, and hides on a server without bids', async () => {
    jest.mocked(api.getShiftBidAccess).mockResolvedValueOnce(ok(access()));
    await useShiftBidsStore.getState().fetchAccess();
    expect(useShiftBidsStore.getState()).toMatchObject({ availability: 'available', access: { Writable: true } });

    jest.mocked(api.getShiftBidAccess).mockResolvedValueOnce(ok(access({ Offered: false, Writable: false })));
    await useShiftBidsStore.getState().fetchAccess({ bypassCache: true });
    expect(useShiftBidsStore.getState().availability).toBe('unavailable');

    await reset();
    jest.mocked(api.getShiftBidAccess).mockRejectedValueOnce(httpError(404));
    await useShiftBidsStore.getState().fetchAccess();
    expect(useShiftBidsStore.getState().availability).toBe('unavailable');
  });

  it('reads my rounds and a round’s turn, and remembers a round the member is not in', async () => {
    await useShiftBidsStore.getState().fetchMyRounds();
    expect(useShiftBidsStore.getState().rounds).toHaveLength(1);

    await useShiftBidsStore.getState().fetchTurn(ROUND);
    expect(api.getBidTurn).toHaveBeenCalledWith(expect.anything(), { roundId: ROUND });
    expect(useShiftBidsStore.getState().turnsByRound[ROUND]).toMatchObject({ MyTurn: true });

    jest.mocked(api.getBidTurn).mockRejectedValueOnce(problem(404, 'NotFound'));
    await useShiftBidsStore.getState().fetchTurn(ROUND, { bypassCache: true });
    expect(useShiftBidsStore.getState().turnsByRound[ROUND]).toBeUndefined();
    expect(useShiftBidsStore.getState().missingRoundIds[ROUND]).toBe(true);
    expect(useShiftBidsStore.getState().availability).not.toBe('unavailable');
  });

  it('hides the module when a read answers 404 BidsUnavailable', async () => {
    await useShiftBidsStore.getState().fetchMyRounds();
    jest.mocked(api.getMyBidRounds).mockRejectedValueOnce(problem(404, 'BidsUnavailable'));
    await useShiftBidsStore.getState().fetchMyRounds({ bypassCache: true });
    expect(useShiftBidsStore.getState()).toMatchObject({ availability: 'unavailable', rounds: null });
  });

  it('reads codes, unavailability and local days', () => {
    expect(shiftBidErrorCode(toDataError(problem(409, 'NotYourTurn')))).toBe('NotYourTurn');
    expect(shiftBidErrorCode(toDataError(problem(409, 'SomethingNew')))).toBe('unknown');
    expect(shiftBidErrorCode(toDataError(networkError()))).toBe('network');
    expect(shiftBidErrorCode(toDataError(httpError(402)))).toBe('WorkforceProRequired');
    expect(shiftBidErrorCode(null)).toBe('unknown');
    expect(isShiftBidsUnavailable(toDataError(problem(404, 'NotFound')))).toBe(false);
    expect(isShiftBidsUnavailable(toDataError(httpError(404)))).toBe(true);
    expect(toBidLocalDay('2027-07-05T00:00:00')).toBe('2027-07-05');
    expect(toBidLocalDay('2027-07-05')).toBe('2027-07-05');
    expect(toBidLocalDay('July 5')).toBeNull();
  });
});

describe('shift bids store: picks and finishing a turn', () => {
  it('posts a vacation pick with a fresh request id and reads the turn and my rounds again', async () => {
    jest.mocked(api.pickShiftBid).mockResolvedValueOnce(ok(pickResult));
    const outcome = await useShiftBidsStore.getState().pick(ROUND, { kind: 'days', startDate: '2027-07-05', endDate: '2027-07-09' });

    expect(outcome).toMatchObject({ ok: true, value: { LaborWarnings: 0 } });
    expect(api.pickShiftBid).toHaveBeenCalledWith(expect.anything(), { RoundId: ROUND, StartDate: '2027-07-05', EndDate: '2027-07-09', RequestId: 'req-1' });
    expect(api.getBidTurn).toHaveBeenCalledTimes(1);
    expect(api.getMyBidRounds).toHaveBeenCalledTimes(1);
  });

  it('re-sends the same request id when a pick got no answer, and a new one for the next attempt', async () => {
    jest.mocked(api.pickShiftBid).mockRejectedValueOnce(networkError()).mockResolvedValueOnce(ok(pickResult)).mockResolvedValueOnce(ok(pickResult));
    const choice = { kind: 'option', optionId: 'o2' } as const;

    expect(await useShiftBidsStore.getState().pick(ROUND, choice)).toEqual({ ok: false, code: 'network', fullDays: [] });
    await useShiftBidsStore.getState().pick(ROUND, choice);
    await useShiftBidsStore.getState().pick(ROUND, choice);

    const sent = jest.mocked(api.pickShiftBid).mock.calls.map(([, body]) => body.RequestId);

    expect(sent).toEqual(['req-1', 'req-1', 'req-2']);
    expect(jest.mocked(api.pickShiftBid).mock.calls[0][1]).toEqual({ RoundId: ROUND, OptionId: 'o2', RequestId: 'req-1' });
  });

  it('gives a different choice after no answer its own request id', async () => {
    jest.mocked(api.pickShiftBid).mockRejectedValueOnce(networkError()).mockResolvedValueOnce(ok(pickResult));
    await useShiftBidsStore.getState().pick(ROUND, { kind: 'option', optionId: 'o2' });
    await useShiftBidsStore.getState().pick(ROUND, { kind: 'option', optionId: 'o3' });

    expect(jest.mocked(api.pickShiftBid).mock.calls.map(([, body]) => body.RequestId)).toEqual(['req-1', 'req-2']);
  });

  it('names the full days of a SlotsFull refusal and reads the turn again', async () => {
    jest.mocked(api.pickShiftBid).mockRejectedValueOnce(problem(409, 'SlotsFull', { fullDays: ['2027-07-07', '2027-07-06T00:00:00', 'junk'] }));
    const outcome = await useShiftBidsStore.getState().pick(ROUND, { kind: 'days', startDate: '2027-07-05', endDate: '2027-07-09' });

    expect(outcome).toEqual({ ok: false, code: 'SlotsFull', fullDays: ['2027-07-06', '2027-07-07'] });
    expect(useShiftBidsStore.getState().actionError).toMatchObject({ status: 409 });
    expect(api.getBidTurn).toHaveBeenCalledWith(expect.anything(), { roundId: ROUND });
  });

  it('turns read only after a 402, and hides the module on 404 BidsUnavailable', async () => {
    jest.mocked(api.getShiftBidAccess).mockResolvedValueOnce(ok(access()));
    await useShiftBidsStore.getState().fetchAccess();
    jest.mocked(api.finishBidTurn).mockRejectedValueOnce(problem(402, 'WorkforceProRequired'));
    expect(await useShiftBidsStore.getState().finishTurn(ROUND)).toEqual({ ok: false, code: 'WorkforceProRequired', fullDays: [] });
    expect(useShiftBidsStore.getState().access).toMatchObject({ Writable: false, ReadOnly: true });

    jest.mocked(api.finishBidTurn).mockRejectedValueOnce(problem(404, 'BidsUnavailable'));
    expect(await useShiftBidsStore.getState().finishTurn(ROUND)).toMatchObject({ ok: false, code: 'BidsUnavailable' });
    expect(useShiftBidsStore.getState().availability).toBe('unavailable');
  });

  it('finishes a turn and reads the turn again', async () => {
    jest.mocked(api.finishBidTurn).mockResolvedValueOnce(ok(pickResult.Bidder));
    expect(await useShiftBidsStore.getState().finishTurn(ROUND)).toMatchObject({ ok: true, value: { PicksMade: 1 } });
    expect(api.finishBidTurn).toHaveBeenCalledWith(expect.anything(), { RoundId: ROUND });
    expect(api.getBidTurn).toHaveBeenCalledTimes(1);
  });

  it('drops what it held on sign-out', async () => {
    await useShiftBidsStore.getState().fetchMyRounds();
    await useShiftBidsStore.getState().fetchTurn(ROUND);
    await reset();
    expect(useShiftBidsStore.getState()).toMatchObject({ availability: 'unknown', rounds: null, turnsByRound: {}, missingRoundIds: {} });
  });
});
