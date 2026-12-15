import * as api from '@resgrid/api';
import { ApiError } from '@resgrid/api';
import { TimecardState, TimePunchKind, TimePunchSource, type WorkforcePayModuleAccess, type WorkforceTimecardDetailView } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, httpError, networkError, ok } from '../../__tests__/helpers';
import { toDataError } from '../../core/errors';
import { type DataStepUpRequirement, setDataStepUp } from '../../core/runtime';
import { isTimePayUnavailable, punchRangeKey, timePayErrorCode, useTimecardsStore } from '../timecards-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    getTimePayAccess: jest.fn(),
    getMyTimecard: jest.fn(),
    getTimecard: jest.fn(),
    getTimecardBoard: jest.fn(),
    getPunchStatus: jest.fn(),
    getPunches: jest.fn(),
    getTimePayBalances: jest.fn(),
    saveTimeEntry: jest.fn(),
    excludeTimeEntry: jest.fn(),
    setCompElection: jest.fn(),
    overrideFinding: jest.fn(),
    submitTimecard: jest.fn(),
    approveTimecard: jest.fn(),
    returnTimecard: jest.fn(),
    refreshTimecard: jest.fn(),
    punch: jest.fn(),
    generateTimecards: jest.fn(),
  };
});

const problem = (status: number, code: string) => new ApiError({ kind: 'http', status, problemType: `time_pay_${code}` });

const access = (overrides: Partial<WorkforcePayModuleAccess> = {}): WorkforcePayModuleAccess => ({
  Offered: true,
  Writable: true,
  ReadOnly: false,
  InDunningGrace: false,
  HoldsSeat: true,
  IsDepartmentAdmin: false,
  CanManagePay: false,
  CanApproveTimecards: false,
  CanExportPayroll: false,
  TimecardsEnabled: true,
  TimeClockEnabled: true,
  AccrualsEnabled: true,
  PayrollExportEnabled: false,
  ...overrides,
});

const detail = (overrides: Partial<WorkforceTimecardDetailView> = {}, revision = 3, id = 'card-1'): WorkforceTimecardDetailView => ({
  Timecard: {
    Id: id,
    UserId: 'user-a',
    PeriodStart: '2026-12-01T00:00:00',
    PeriodEnd: '2026-12-14T00:00:00',
    State: TimecardState.Open,
    TotalHours: 96,
    RegularHours: 80,
    OvertimeHours: 16,
    DoubleTimeHours: 0,
    LeaveHours: 0,
    OtherHours: 0,
    CompEarnedHours: 0,
    FindingCount: 0,
    BlockingCount: 0,
    CompElectionHours: 0,
    Revision: revision,
  },
  Entries: [
    { Entry: { Id: 'e1', TimecardId: id, UserId: 'user-a', WorkDate: '2026-12-02T00:00:00', Hours: 24, Source: 0, IsSystem: true, IsExcluded: false, SleepInterrupted: false, Revision: 1 }, Note: 'Covered Engine 2' },
  ],
  Lines: [],
  Findings: [],
  Events: [],
  PayCodes: [],
  Balances: [],
  Money: { Currency: 'USD', EstimatedLaborCost: 2400, NeedsReview: false },
  IsOwn: true,
  CanEdit: true,
  CanSubmit: true,
  CanApprove: false,
  CanReturn: false,
  CanLock: false,
  CanReopen: false,
  Withheld: false,
  ...overrides,
});

const reset = async () => defaultResetRegistry.getStoreResets().get('data.timecards')?.('logout');

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime({ variant: 'responder' });
  await reset();
});

describe('timecards store: access and my timecard', () => {
  it('is available only while the module is offered and timecards are on', async () => {
    jest.mocked(api.getTimePayAccess).mockResolvedValueOnce(ok(access()));
    await useTimecardsStore.getState().fetchAccess();
    expect(useTimecardsStore.getState()).toMatchObject({ availability: 'available', access: { HoldsSeat: true } });

    jest.mocked(api.getTimePayAccess).mockResolvedValueOnce(ok(access({ TimecardsEnabled: false })));
    await useTimecardsStore.getState().fetchAccess({ bypassCache: true });
    expect(useTimecardsStore.getState().availability).toBe('unavailable');
  });

  it('reads my card for a period by date and keeps it by id', async () => {
    jest.mocked(api.getMyTimecard).mockResolvedValueOnce(ok(detail()));
    await useTimecardsStore.getState().fetchMyTimecard('2026-12-05');
    expect(api.getMyTimecard).toHaveBeenCalledWith(expect.anything(), { date: '2026-12-05' });
    expect(useTimecardsStore.getState()).toMatchObject({ myDate: '2026-12-05', myCardId: 'card-1', cardsById: { 'card-1': { Timecard: { Revision: 3 } } } });
  });

  it('shows no card without a seat, and hides the module when the server has no time and pay', async () => {
    jest.mocked(api.getMyTimecard).mockRejectedValueOnce(problem(403, 'SeatRequired'));
    await useTimecardsStore.getState().fetchMyTimecard(null);
    expect(useTimecardsStore.getState().myCardId).toBeNull();
    expect(timePayErrorCode(useTimecardsStore.getState().errors.mine)).toBe('SeatRequired');

    jest.mocked(api.getMyTimecard).mockResolvedValueOnce(ok(detail()));
    await useTimecardsStore.getState().fetchMyTimecard(null, { bypassCache: true });
    jest.mocked(api.getMyTimecard).mockRejectedValueOnce(problem(404, 'PayUnavailable'));
    await useTimecardsStore.getState().fetchMyTimecard(null, { bypassCache: true });
    expect(useTimecardsStore.getState()).toMatchObject({ availability: 'unavailable', cardsById: {}, myCardId: null });
  });

  it('marks a card that is not the caller’s to see as missing, and keeps a card through a network failure', async () => {
    jest.mocked(api.getTimecard).mockResolvedValueOnce(ok(detail({}, 3, 'card-2')));
    await useTimecardsStore.getState().fetchTimecard('card-2');
    jest.mocked(api.getTimecard).mockRejectedValueOnce(networkError());
    await useTimecardsStore.getState().fetchTimecard('card-2', { bypassCache: true });
    expect(useTimecardsStore.getState().cardsById['card-2']).toBeDefined();

    jest.mocked(api.getTimecard).mockRejectedValueOnce(problem(404, 'TimecardNotFound'));
    await useTimecardsStore.getState().fetchTimecard('card-2', { bypassCache: true });
    expect(useTimecardsStore.getState().cardsById['card-2']).toBeUndefined();
    expect(useTimecardsStore.getState().missingCardIds['card-2']).toBe(true);
  });

  it('keeps a write that lands while a read of the card is out (the older copy the read brings back is dropped)', async () => {
    jest.mocked(api.getMyTimecard).mockResolvedValueOnce(ok(detail()));
    await useTimecardsStore.getState().fetchMyTimecard(null);
    let answerRead: (value: { Data: WorkforceTimecardDetailView; Status: string }) => void = () => undefined;
    jest.mocked(api.getTimecard).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerRead = resolve;
        })
    );

    const read = useTimecardsStore.getState().fetchTimecard('card-1', { bypassCache: true });
    jest.mocked(api.submitTimecard).mockResolvedValueOnce(ok(detail({ Timecard: { ...detail().Timecard, State: TimecardState.Submitted, Revision: 4 } })));
    await expect(useTimecardsStore.getState().submit('card-1')).resolves.toBe(true);
    answerRead(ok(detail({}, 3)));
    await read;

    expect(useTimecardsStore.getState().cardsById['card-1']?.Timecard).toMatchObject({ State: TimecardState.Submitted, Revision: 4 });
  });
});

describe('timecards store: card commands', () => {
  beforeEach(async () => {
    jest.mocked(api.getMyTimecard).mockResolvedValueOnce(ok(detail()));
    await useTimecardsStore.getState().fetchMyTimecard(null);
  });

  it('signs with the Revision read and keeps the server’s copy', async () => {
    jest.mocked(api.submitTimecard).mockResolvedValueOnce(ok(detail({ Timecard: { ...detail().Timecard, State: TimecardState.Submitted, Revision: 4 }, CanSubmit: false })));

    await expect(useTimecardsStore.getState().submit('card-1')).resolves.toBe(true);
    expect(api.submitTimecard).toHaveBeenCalledWith(expect.anything(), { TimecardId: 'card-1', Revision: 3 });
    expect(useTimecardsStore.getState().cardsById['card-1']?.Timecard).toMatchObject({ State: TimecardState.Submitted, Revision: 4 });
  });

  it('reads the card again after a stale Revision and says why', async () => {
    jest.mocked(api.approveTimecard).mockRejectedValueOnce(problem(409, 'Conflict'));
    jest.mocked(api.getTimecard).mockResolvedValueOnce(ok(detail({}, 5)));

    await expect(useTimecardsStore.getState().approve('card-1')).resolves.toBe(false);
    expect(timePayErrorCode(useTimecardsStore.getState().actionError)).toBe('Conflict');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.getTimecard).toHaveBeenCalledWith(expect.anything(), { id: 'card-1' });
    expect(useTimecardsStore.getState().cardsById['card-1']?.Timecard.Revision).toBe(5);
  });

  describe('when the department asks for a step-up to approve', () => {
    const requirement: DataStepUpRequirement = { area: 'signatures', required: true, allowedMethods: ['mfa'], usableMethods: ['mfa'], mfaMethods: ['totp'], windowMinutes: 15, canComplete: true };
    const stepUpRefusal = () => new ApiError({ kind: 'http', status: 403, problemType: 'step_up_required' });
    const requestStepUp = jest.fn<Promise<boolean>, [DataStepUpRequirement, { interactive?: boolean }?]>();

    beforeEach(() => {
      requestStepUp.mockReset();
      setDataStepUp({
        requirementOf: (error) => (error instanceof ApiError && error.problemType === 'step_up_required' ? requirement : null),
        request: requestStepUp,
        onVerified: () => () => undefined,
      });
    });

    it('sends the same approval once more after the supervisor verifies', async () => {
      requestStepUp.mockResolvedValueOnce(true);
      jest.mocked(api.approveTimecard).mockRejectedValueOnce(stepUpRefusal());
      jest.mocked(api.approveTimecard).mockResolvedValueOnce(ok(detail({ Timecard: { ...detail().Timecard, State: TimecardState.Approved, Revision: 4 } })));

      await expect(useTimecardsStore.getState().approve('card-1')).resolves.toBe(true);
      expect(requestStepUp.mock.calls.map(([asked]) => asked)).toEqual([requirement]);
      expect(api.approveTimecard).toHaveBeenCalledTimes(2);
      expect(jest.mocked(api.approveTimecard).mock.calls.map(([, body]) => body)).toEqual([
        { TimecardId: 'card-1', Revision: 3 },
        { TimecardId: 'card-1', Revision: 3 },
      ]);
      expect(useTimecardsStore.getState()).toMatchObject({ actionError: null, cardsById: { 'card-1': { Timecard: { State: TimecardState.Approved, Revision: 4 } } } });
    });

    it('never sends the approval under the next session when the session changes while the check is open', async () => {
      requestStepUp.mockImplementationOnce(async () => {
        await reset();

        return true;
      });
      jest.mocked(api.approveTimecard).mockRejectedValueOnce(stepUpRefusal());

      await expect(useTimecardsStore.getState().approve('card-1')).resolves.toBe(false);
      expect(api.approveTimecard).toHaveBeenCalledTimes(1);
      expect(useTimecardsStore.getState()).toMatchObject({ actionError: null, cardsById: {} });
    });

    it('leaves the approval refused when the supervisor closes the check', async () => {
      requestStepUp.mockResolvedValueOnce(false);
      jest.mocked(api.approveTimecard).mockRejectedValueOnce(stepUpRefusal());

      await expect(useTimecardsStore.getState().approve('card-1')).resolves.toBe(false);
      expect(api.approveTimecard).toHaveBeenCalledTimes(1);
      expect(timePayErrorCode(useTimecardsStore.getState().actionError)).toBe('StepUpRequired');
    });
  });

  it('reads the card again when the approver’s own lines are on it, for its new flags', async () => {
    jest.mocked(api.approveTimecard).mockRejectedValueOnce(problem(403, 'ApproverHasLines'));
    jest.mocked(api.getTimecard).mockResolvedValueOnce(ok(detail({ CanApprove: false, ApproveBlockedReason: 'approver_has_lines' })));

    await expect(useTimecardsStore.getState().approve('card-1')).resolves.toBe(false);
    expect(timePayErrorCode(useTimecardsStore.getState().actionError)).toBe('ApproverHasLines');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.getTimecard).toHaveBeenCalledWith(expect.anything(), { id: 'card-1' });
    expect(useTimecardsStore.getState().cardsById['card-1']).toMatchObject({ CanApprove: false, ApproveBlockedReason: 'approver_has_lines' });
  });

  it('turns read only after a lapse (402) and sends a return’s reason trimmed', async () => {
    jest.mocked(api.getTimePayAccess).mockResolvedValueOnce(ok(access()));
    await useTimecardsStore.getState().fetchAccess();
    jest.mocked(api.returnTimecard).mockRejectedValueOnce(problem(402, 'WorkforceProRequired'));

    await expect(useTimecardsStore.getState().returnCard('card-1', '  Missing callback  ')).resolves.toBe(false);
    expect(api.returnTimecard).toHaveBeenCalledWith(expect.anything(), { TimecardId: 'card-1', Revision: 3, Reason: 'Missing callback' });
    expect(useTimecardsStore.getState().access).toMatchObject({ ReadOnly: true, Writable: false });
  });

  it('sends a line, a line taken off, the comp election and an override for the card', async () => {
    jest.mocked(api.saveTimeEntry).mockResolvedValue(ok(detail()));
    jest.mocked(api.excludeTimeEntry).mockResolvedValue(ok(detail()));
    jest.mocked(api.setCompElection).mockResolvedValue(ok(detail()));
    jest.mocked(api.overrideFinding).mockResolvedValue(ok(detail()));

    await useTimecardsStore.getState().saveEntry('card-1', { WorkDate: '2026-12-03', Hours: 2, Source: 3, Note: '  ', Revision: 0 });
    expect(api.saveTimeEntry).toHaveBeenCalledWith(expect.anything(), { TimecardId: 'card-1', Entry: { WorkDate: '2026-12-03', Hours: 2, Source: 3, Note: null, Revision: 0 } });
    await useTimecardsStore.getState().excludeEntry('card-1', 'e1', true, 'Twice');
    expect(api.excludeTimeEntry).toHaveBeenCalledWith(expect.anything(), { TimecardId: 'card-1', EntryId: 'e1', Excluded: true, Reason: 'Twice' });
    await useTimecardsStore.getState().setCompElection('card-1', 4);
    expect(api.setCompElection).toHaveBeenCalledWith(expect.anything(), { TimecardId: 'card-1', Hours: 4 });
    await useTimecardsStore.getState().overrideFinding('card-1', '102:20261204', ' Recall ');
    expect(api.overrideFinding).toHaveBeenCalledWith(expect.anything(), { TimecardId: 'card-1', FindingKey: '102:20261204', Reason: 'Recall' });
  });
});

describe('timecards store: time clock', () => {
  it('clocks in as a mobile punch with the rounded location and reads my card again', async () => {
    jest.mocked(api.getMyTimecard).mockResolvedValue(ok(detail()));
    await useTimecardsStore.getState().fetchMyTimecard(null);
    jest.mocked(api.getMyTimecard).mockClear();
    jest.mocked(api.punch).mockResolvedValueOnce(ok({ Enabled: true, ClockedIn: true, Today: [] }));

    await expect(useTimecardsStore.getState().punch(TimePunchKind.In, { latitude: 39.123456789, longitude: -119.987654321, accuracy: 12.345 })).resolves.toBe(true);
    expect(api.punch).toHaveBeenCalledWith(expect.anything(), { Kind: TimePunchKind.In, Source: TimePunchSource.Mobile, Latitude: 39.1234568, Longitude: -119.9876543, AccuracyMeters: 12.35 });
    expect(useTimecardsStore.getState().clock).toMatchObject({ ClockedIn: true });
    expect(api.getMyTimecard).toHaveBeenCalled();
  });

  it('reads the clock again when it moved on elsewhere', async () => {
    jest.mocked(api.punch).mockRejectedValueOnce(problem(409, 'AlreadyClockedIn'));
    jest.mocked(api.getPunchStatus).mockResolvedValueOnce(ok({ Enabled: true, ClockedIn: true, Today: [] }));

    await expect(useTimecardsStore.getState().punch(TimePunchKind.In, null)).resolves.toBe(false);
    expect(api.punch).toHaveBeenCalledWith(expect.anything(), { Kind: TimePunchKind.In, Source: TimePunchSource.Mobile, Latitude: null, Longitude: null, AccuracyMeters: null });
    expect(timePayErrorCode(useTimecardsStore.getState().actionError)).toBe('AlreadyClockedIn');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(useTimecardsStore.getState().clock).toMatchObject({ ClockedIn: true });
  });

  it('says why the department refused a punch for its location', async () => {
    jest.mocked(api.punch).mockRejectedValueOnce(problem(400, 'LocationRequired'));
    await expect(useTimecardsStore.getState().punch(TimePunchKind.In, null)).resolves.toBe(false);
    expect(timePayErrorCode(useTimecardsStore.getState().actionError)).toBe('LocationRequired');

    jest.mocked(api.punch).mockRejectedValueOnce(problem(403, 'OutsideGeofence'));
    await expect(useTimecardsStore.getState().punch(TimePunchKind.In, { latitude: 39.5, longitude: -119.8, accuracy: 12 })).resolves.toBe(false);
    expect(timePayErrorCode(useTimecardsStore.getState().actionError)).toBe('OutsideGeofence');
  });

  it('sends a supervisor’s correction with its reason and reads that member’s punches and card again', async () => {
    const range = { userId: 'user-b', from: '2026-12-01', to: '2026-12-14' };

    jest.mocked(api.getPunches).mockResolvedValueOnce(ok([]));
    await useTimecardsStore.getState().fetchPunches(range);
    jest.mocked(api.punch).mockResolvedValueOnce(ok({ Enabled: true, ClockedIn: false, Today: [] }));
    jest.mocked(api.getPunches).mockResolvedValueOnce(ok([{ Id: 'p2', UserId: 'user-b', Kind: 0, PunchedOn: '2026-12-02T15:00:00Z', Source: 3, IsVoid: false }]));
    jest.mocked(api.getTimecard).mockResolvedValueOnce(ok(detail({ IsOwn: false }, 2, 'card-b')));

    await expect(useTimecardsStore.getState().correctPunch({ userId: 'user-b', kind: TimePunchKind.In, punchedOnLocal: '2026-12-02T07:00:00', replacesPunchId: 'p1', reason: ' Forgot ' }, 'card-b')).resolves.toBe(true);
    expect(api.punch).toHaveBeenCalledWith(expect.anything(), { UserId: 'user-b', Kind: TimePunchKind.In, PunchedOnLocal: '2026-12-02T07:00:00', ReplacesPunchId: 'p1', Void: false, Reason: 'Forgot' });
    expect(useTimecardsStore.getState().punchesByRange[punchRangeKey(range)]).toHaveLength(1);
    expect(useTimecardsStore.getState().cardsById['card-b']).toBeDefined();
  });
});

describe('timecards store: errors and reset', () => {
  it('names a refusal by its code, a dropped connection as network', () => {
    expect(timePayErrorCode(toDataError(problem(409, 'TimecardNotOpen')))).toBe('TimecardNotOpen');
    expect(timePayErrorCode(toDataError(networkError()))).toBe('network');
    expect(timePayErrorCode(null)).toBe('unknown');
    expect(isTimePayUnavailable(toDataError(httpError(404)))).toBe(true);
    expect(isTimePayUnavailable(toDataError(problem(404, 'TimecardNotFound')))).toBe(false);
  });

  it('drops every card, note and figure on sign-out', async () => {
    jest.mocked(api.getMyTimecard).mockResolvedValueOnce(ok(detail()));
    await useTimecardsStore.getState().fetchMyTimecard(null);
    await reset();
    expect(useTimecardsStore.getState()).toMatchObject({ availability: 'unknown', cardsById: {}, myCardId: null, access: null });
  });
});
