import * as api from '@resgrid/api';
import { type TimeOffActionResultData, type TimeOffRequestDetailResultData, type TimeOffRequestResultData, TimeOffRequestState } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, deferred, httpError, networkError, ok } from '../../__tests__/helpers';
import { timeOffRefusalCode, toTimeOffOutcome, useTimeOffStore } from '../time-off-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    getTimeOffTypes: jest.fn(),
    getMyTimeOff: jest.fn(),
    previewTimeOff: jest.fn(),
    submitTimeOff: jest.fn(),
    attachTimeOffFile: jest.fn(),
    cancelTimeOff: jest.fn(),
    endTimeOffEarly: jest.fn(),
    getTimeOffRequest: jest.fn(),
    getTimeOffFile: jest.fn(),
    getTimeOffApprovalQueue: jest.fn(),
    decideTimeOff: jest.fn(),
    getEmployeesOff: jest.fn(),
  };
});

const row = (TimeOffRequestId = 1, overrides: Partial<TimeOffRequestResultData> = {}): TimeOffRequestResultData => ({
  TimeOffRequestId,
  TimeOffTypeId: 3,
  TypeName: 'Vacation',
  TypeColor: '#3366ff',
  StartsOnUtc: '2026-12-24T05:00:00Z',
  EndsOnUtc: '2026-12-26T05:00:00Z',
  FirstLocalDate: '2026-12-24',
  LastLocalDate: '2026-12-25',
  IsPartial: false,
  Hours: 24,
  ShiftDays: 1,
  State: TimeOffRequestState.Pending,
  HasDocument: false,
  SubmittedOn: '2026-12-01T10:00:00Z',
  CanCancel: false,
  CanWithdraw: true,
  CanEndEarly: false,
  ...overrides,
});

const detail = (TimeOffRequestId = 1, overrides: Partial<TimeOffRequestDetailResultData> = {}): TimeOffRequestDetailResultData => ({
  ...row(TimeOffRequestId),
  UserId: 'user-a',
  MemberName: 'Alex Crew',
  SeesDetails: true,
  Reason: 'Family trip',
  CanApprove: false,
  DecidesOutsideChain: false,
  CanAttach: true,
  History: [],
  Files: [],
  ...overrides,
});

const action = (overrides: Partial<TimeOffActionResultData> = {}): TimeOffActionResultData => ({ Success: true, Refusal: 0, TimeOffRequestId: 1, State: TimeOffRequestState.Pending, FullDates: [], ...overrides });

const store = () => useTimeOffStore.getState();

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime({ variant: 'responder' });
  defaultResetRegistry.getStoreResets().get('data.time-off')?.('logout');
});

describe('time off outcomes', () => {
  it('names a refusal by the name Core sent, else by its number', () => {
    expect(timeOffRefusalCode(7, 'SlotsFull')).toBe('SlotsFull');
    expect(timeOffRefusalCode(16, null)).toBe('DocumentRequired');
    expect(timeOffRefusalCode(17, 'SomethingNew')).toBe('ProtectedDataUnavailable');
    expect(timeOffRefusalCode(99, 'SomethingNew')).toBe('unknown');
  });

  it('reads a refused write from Data (HTTP 200, Status failure), with the full dates', () => {
    expect(toTimeOffOutcome({ Data: action({ Success: false, Refusal: 7, RefusalName: 'SlotsFull', FullDates: ['2026-12-24'], TimeOffRequestId: null, State: null }), Status: 'failure' })).toEqual({
      success: false,
      refusal: 'SlotsFull',
      fullDates: ['2026-12-24'],
      requestId: null,
      state: null,
    });
    expect(toTimeOffOutcome({ Data: action(), Status: 'success' })).toMatchObject({ success: true, refusal: null, requestId: 1 });
    expect(toTimeOffOutcome(null)).toMatchObject({ success: false, refusal: 'unknown' });
  });
});

describe('time off store', () => {
  it('reads my time off and says the feature is available; a 404 says it is off', async () => {
    jest.mocked(api.getMyTimeOff).mockResolvedValueOnce(ok([row(1), row(2)]));
    await store().fetchMine();
    expect(store().mine).toHaveLength(2);
    expect(store().availability).toBe('available');

    jest.mocked(api.getTimeOffApprovalQueue).mockRejectedValueOnce(httpError(404));
    await store().fetchQueue();
    expect(store().availability).toBe('unavailable');
    expect(store().errors.queue?.status).toBe(404);
  });

  it('remembers a request it may not see (404) and drops an earlier copy', async () => {
    jest.mocked(api.getTimeOffRequest).mockResolvedValueOnce(ok(detail(5)));
    expect(await store().fetchRequest(5)).toMatchObject({ TimeOffRequestId: 5 });
    expect(store().detailsById['5']).toBeDefined();

    jest.mocked(api.getTimeOffRequest).mockRejectedValueOnce(httpError(404));
    expect(await store().fetchRequest(5)).toBeNull();
    expect(store().detailsById['5']).toBeUndefined();
    expect(store().missingIds['5']).toBe(true);
    // A detail 404 alone does not hide the feature: it may only mean "not yours to see".
    expect(store().availability).toBe('unknown');
  });

  it('reads who is off for a range and keeps the range for the next refresh', async () => {
    jest.mocked(api.getEmployeesOff).mockResolvedValue(ok([]));
    await store().fetchEmployeesOff({ from: '2026-12-06', to: '2026-12-19' });
    expect(api.getEmployeesOff).toHaveBeenLastCalledWith(expect.anything(), { from: '2026-12-06', to: '2026-12-19' });
    await store().fetchEmployeesOff();
    expect(api.getEmployeesOff).toHaveBeenLastCalledWith(expect.anything(), { from: '2026-12-06', to: '2026-12-19' });
    expect(store().offRange).toEqual({ from: '2026-12-06', to: '2026-12-19' });
  });

  it('previews without saving; bad input (400) and no answer are refusals, not throws', async () => {
    const input = { TimeOffTypeId: 3, StartDate: '2026-12-24', EndDate: '2026-12-25', IsPartial: false };

    jest
      .mocked(api.previewTimeOff)
      .mockResolvedValueOnce(ok({ Refusal: 0, Hours: 24, ShiftDays: 1, AutoApproves: false, UsesApprovalChain: false, FullDates: [], PlacesLeft: [], RosteredDays: [], DocumentRequired: false }));
    expect(await store().preview(input)).toMatchObject({ ok: true, preview: { Hours: 24 } });
    jest.mocked(api.previewTimeOff).mockRejectedValueOnce(httpError(400));
    expect(await store().preview(input)).toEqual({ ok: false, refusal: 'InvalidRequest' });
    jest.mocked(api.previewTimeOff).mockRejectedValueOnce(networkError());
    expect(await store().preview(input)).toEqual({ ok: false, refusal: 'network' });
  });

  it('a preview that fails after the session changed does not turn time off unavailable for the next session', async () => {
    jest.mocked(api.previewTimeOff).mockImplementationOnce(async () => {
      defaultResetRegistry.getStoreResets().get('data.time-off')?.('logout');

      throw httpError(404);
    });

    expect(await store().preview({ TimeOffTypeId: 3, StartDate: '2026-12-24', EndDate: '2026-12-25', IsPartial: false })).toEqual({ ok: false, refusal: 'unknown' });
    expect(store().availability).toBe('unknown');
  });

  it('submits with the reason trimmed and reads my time off again', async () => {
    jest.mocked(api.submitTimeOff).mockResolvedValueOnce(ok(action({ TimeOffRequestId: 9 })));
    jest.mocked(api.getMyTimeOff).mockResolvedValue(ok([row(9)]));
    jest.mocked(api.getTimeOffRequest).mockResolvedValue(ok(detail(9)));

    const outcome = await store().submit({ TimeOffTypeId: 3, StartDate: '2026-12-24', IsPartial: false, Reason: '  ' });
    expect(outcome).toMatchObject({ success: true, requestId: 9 });
    expect(jest.mocked(api.submitTimeOff).mock.calls[0][1].Reason).toBeNull();
    expect(store().mine.map((x) => x.TimeOffRequestId)).toEqual([9]);
  });

  it('returns a SlotsFull refusal with its dates and changes nothing', async () => {
    jest.mocked(api.submitTimeOff).mockResolvedValueOnce({ Data: action({ Success: false, Refusal: 7, RefusalName: 'SlotsFull', FullDates: ['2026-12-25'], TimeOffRequestId: null, State: null }), Status: 'failure' });
    expect(await store().submit({ TimeOffTypeId: 3, StartDate: '2026-12-24', IsPartial: false })).toMatchObject({ success: false, refusal: 'SlotsFull', fullDates: ['2026-12-25'] });
    expect(api.getMyTimeOff).not.toHaveBeenCalled();
  });

  it('attaches a document as multipart with the upload timeout, then reads the request again', async () => {
    jest.mocked(api.attachTimeOffFile).mockResolvedValueOnce(ok(action({ TimeOffRequestId: 4 })));
    jest.mocked(api.getTimeOffRequest).mockResolvedValue(ok(detail(4, { HasDocument: true })));

    expect(await store().attachFile(4, { uri: 'file:///note.pdf', name: 'note.pdf', type: 'application/pdf' })).toMatchObject({ success: true });
    const [, form, options] = jest.mocked(api.attachTimeOffFile).mock.calls[0];
    expect(form.get('TimeOffRequestId')).toBe('4');
    expect(form.has('file')).toBe(true);
    expect(options).toEqual({ timeoutMs: 60_000 });
    expect(store().detailsById['4'].HasDocument).toBe(true);
  });

  it('decides with the note and reads the queue again; a refusal reads the request again', async () => {
    jest.mocked(api.decideTimeOff).mockResolvedValueOnce(ok(action({ TimeOffRequestId: 3, State: TimeOffRequestState.Approved })));
    jest.mocked(api.getTimeOffApprovalQueue).mockResolvedValue(ok([]));
    jest.mocked(api.getTimeOffRequest).mockResolvedValue(ok(detail(3, { State: TimeOffRequestState.Approved })));

    expect(await store().decide(3, true, ' Enjoy ')).toMatchObject({ success: true, state: TimeOffRequestState.Approved });
    expect(jest.mocked(api.decideTimeOff).mock.calls[0][1]).toEqual({ TimeOffRequestId: 3, Approve: true, Note: 'Enjoy' });
    expect(api.getTimeOffApprovalQueue).toHaveBeenCalledTimes(1);

    jest.mocked(api.decideTimeOff).mockResolvedValueOnce({ Data: action({ Success: false, Refusal: 11, RefusalName: 'NotPending' }), Status: 'failure' });
    expect(await store().decide(3, false)).toMatchObject({ success: false, refusal: 'NotPending' });
    expect(api.getTimeOffRequest).toHaveBeenCalledTimes(2);
  });

  it('hides the feature when a write answers 404, and calls no answer a network failure', async () => {
    jest.mocked(api.cancelTimeOff).mockRejectedValueOnce(networkError());
    expect(await store().cancel(1, 'x')).toMatchObject({ success: false, refusal: 'network' });
    jest.mocked(api.endTimeOffEarly).mockRejectedValueOnce(httpError(404));
    expect(await store().endEarly(1)).toMatchObject({ success: false, refusal: 'unavailable' });
    expect(store().availability).toBe('unavailable');
  });

  it('drops a read that lands after sign-out', async () => {
    const pending = deferred<unknown>();

    // SAFETY: the deferred is settled below with the envelope GetMyTimeOff answers (ok([...]))
    jest.mocked(api.getMyTimeOff).mockReturnValueOnce(pending.promise as never);
    const read = store().fetchMine();
    defaultResetRegistry.getStoreResets().get('data.time-off')?.('logout');
    pending.settle(ok([row(1)]));
    await read;
    expect(store().mine).toEqual([]);
    expect(store().availability).toBe('unknown');
  });
});
