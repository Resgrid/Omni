import * as api from '@resgrid/api';
import type { ShiftBoardData } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, httpError, networkError, ok } from '../../__tests__/helpers';
import { refreshBadgeCountsSoon } from '../../badge-counts/badge-counts-store';
import { shiftBoardFailureCode, toShiftBoardOutcome, useShiftBoardStore } from '../shift-board-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return { ...actual, getShiftBoardDay: jest.fn(), assignBoardMember: jest.fn(), moveBoardMember: jest.fn(), removeBoardMember: jest.fn() };
});

jest.mock('../../badge-counts/badge-counts-store', () => ({ ...jest.requireActual('../../badge-counts/badge-counts-store'), refreshBadgeCountsSoon: jest.fn() }));

const board = (overrides: Partial<ShiftBoardData> = {}): ShiftBoardData => ({
  Start: '2030-12-08',
  End: '2030-12-08',
  TimeZone: 'America/Chicago',
  CanManage: true,
  StaticCrewsOnDuty: false,
  Shifts: [{ ShiftId: 3, Name: 'A Shift', StartMinuteOfDay: 420, DurationMinutes: 720, AssignmentType: 0, CanManage: true, Groups: [] }],
  Roles: [],
  Groups: [],
  Members: [],
  Days: [
    {
      ShiftDayId: 41,
      ShiftId: 3,
      Date: '2030-12-08',
      StartsOnUtc: '2030-12-08T13:00:00Z',
      EndsOnUtc: '2030-12-09T01:00:00Z',
      IsActive: true,
      IsPast: false,
      LeaveUnavailable: false,
      OpenSlots: 1,
      RequiredShortfall: 0,
      Groups: [],
      Positions: [],
    },
  ],
  ...overrides,
});

const reset = async () => defaultResetRegistry.getStoreResets().get('data.shift-board')?.('logout');

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime({ variant: 'responder' });
  await reset();
});

describe('shift board store: outcomes', () => {
  it('reads a write answer: success, a Core refusal with its code, a reason request and an unknown code', () => {
    expect(toShiftBoardOutcome({ Status: 'success', Data: null })).toEqual({ success: true, error: null, requiresReason: false, laborRuleFindings: [] });
    expect(toShiftBoardOutcome({ Status: 'Failure', ErrorCode: 'day_in_past' })).toMatchObject({ success: false, error: 'day_in_past' });
    expect(toShiftBoardOutcome({ Status: 'Failure', ErrorCode: 'requires_reason', RequiresReason: true })).toMatchObject({ success: false, error: 'requires_reason', requiresReason: true });
    expect(toShiftBoardOutcome({ Status: 'Failure', ErrorCode: 'something_new' })).toMatchObject({ success: false, error: 'unknown' });
    // A failure status without a code, and no answer at all, are refusals too.
    expect(toShiftBoardOutcome({ Status: 'Failure' })).toMatchObject({ success: false, error: 'unknown' });
    expect(toShiftBoardOutcome(null)).toMatchObject({ success: false, error: 'unknown' });
    expect(shiftBoardFailureCode('labor_rule_blocked')).toBe('labor_rule_blocked');
    expect(shiftBoardFailureCode(undefined)).toBe('unknown');
  });

  it('reads the roster-change reasons "From this day on" answers with (Core RosterChangeReasons) as the board codes they mean', () => {
    // Exactly what Core's ShiftBoardController answers: Status "failure" (lower case) and the item's reason as ErrorCode.
    expect(toShiftBoardOutcome({ Status: 'failure', ErrorCode: 'not_assigned_shift', RequiresReason: false, LaborRuleFindings: [], Id: '' })).toMatchObject({
      success: false,
      error: 'scope_not_available',
    });
    expect(shiftBoardFailureCode('already_on')).toBe('already_on_roster');
    expect(shiftBoardFailureCode('not_on')).toBe('not_on_shift');
    expect(shiftBoardFailureCode('not_member')).toBe('not_found');
    expect(shiftBoardFailureCode('no_shift_day')).toBe('not_found');
    // Codes without a board meaning stay unknown (never an inherited object key).
    expect(shiftBoardFailureCode('invalid_request')).toBe('unknown');
    expect(shiftBoardFailureCode('toString')).toBe('unknown');
    // Core's success answer: ErrorCode "" and Status "success".
    expect(toShiftBoardOutcome({ Status: 'success', ErrorCode: '', RequiresReason: false, LaborRuleFindings: [], Id: '901' })).toMatchObject({ success: true, error: null });
  });

  it('turns a thrown write into network, unavailable (404), not allowed (403) or unknown', async () => {
    const input = { ShiftDayId: 41, UserId: 'u1', Scope: 0 as const };

    jest.mocked(api.removeBoardMember).mockRejectedValueOnce(networkError());
    expect(await useShiftBoardStore.getState().removeMember(input)).toMatchObject({ success: false, error: 'network' });
    jest.mocked(api.removeBoardMember).mockRejectedValueOnce(httpError(404));
    expect(await useShiftBoardStore.getState().removeMember(input)).toMatchObject({ success: false, error: 'unavailable' });
    jest.mocked(api.removeBoardMember).mockRejectedValueOnce(httpError(403));
    expect(await useShiftBoardStore.getState().removeMember(input)).toMatchObject({ success: false, error: 'not_allowed' });
    jest.mocked(api.removeBoardMember).mockRejectedValueOnce(httpError(500));
    expect(await useShiftBoardStore.getState().removeMember(input)).toMatchObject({ success: false, error: 'unknown' });
    expect(api.getShiftBoardDay).not.toHaveBeenCalled();
    expect(useShiftBoardStore.getState().busyDayIds).toEqual({});
  });
});

describe('shift board store: reads and writes', () => {
  it('reads a day, marks a day the board does not have, and asks nothing for an id that is not a whole number', async () => {
    jest.mocked(api.getShiftBoardDay).mockResolvedValueOnce(ok(board()));
    expect(await useShiftBoardStore.getState().fetchDay('41')).toMatchObject({ Days: [{ ShiftDayId: 41 }] });
    expect(api.getShiftBoardDay).toHaveBeenLastCalledWith(expect.anything(), { shiftDayId: 41 });

    jest.mocked(api.getShiftBoardDay).mockResolvedValueOnce(ok(board({ Days: [] })));
    expect(await useShiftBoardStore.getState().fetchDay('41', { bypassCache: true })).toBeNull();
    expect(useShiftBoardStore.getState().missingDayIds).toEqual({ '41': true });
    expect(useShiftBoardStore.getState().daysById['41']).toBeUndefined();

    jest.mocked(api.getShiftBoardDay).mockRejectedValueOnce(httpError(404));
    expect(await useShiftBoardStore.getState().fetchDay('52')).toBeNull();
    expect(useShiftBoardStore.getState().missingDayIds['52']).toBe(true);

    expect(await useShiftBoardStore.getState().fetchDay('../41')).toBeNull();
    expect(await useShiftBoardStore.getState().fetchDay('0')).toBeNull();
    expect(api.getShiftBoardDay).toHaveBeenCalledTimes(3);
  });

  it('keeps the loaded day when a refresh fails offline', async () => {
    jest.mocked(api.getShiftBoardDay).mockResolvedValueOnce(ok(board()));
    await useShiftBoardStore.getState().fetchDay('41');
    jest.mocked(api.getShiftBoardDay).mockRejectedValueOnce(networkError());
    expect(await useShiftBoardStore.getState().fetchDay('41', { bypassCache: true })).toMatchObject({ Days: [{ ShiftDayId: 41 }] });
    expect(useShiftBoardStore.getState().errors.day?.code).toBe('network');
  });

  it('assigns with the trimmed reason, reads the day again and refreshes the badges', async () => {
    jest.mocked(api.assignBoardMember).mockResolvedValueOnce({ Status: 'success', Data: null });
    jest.mocked(api.getShiftBoardDay).mockResolvedValueOnce(ok(board()));
    const outcome = await useShiftBoardStore.getState().assignMember({ ShiftDayId: 41, UserId: 'u1', GroupId: 7, Scope: 1, LaborRuleReason: '  covering  ' });

    expect(outcome.success).toBe(true);
    expect(api.assignBoardMember).toHaveBeenCalledWith(expect.anything(), { ShiftDayId: 41, UserId: 'u1', GroupId: 7, Scope: 1, LaborRuleReason: 'covering' });
    expect(api.getShiftBoardDay).toHaveBeenCalledTimes(1);
    expect(refreshBadgeCountsSoon).toHaveBeenCalledTimes(1);
  });

  it('reads nothing for the next session when the session changes while a write is out', async () => {
    jest.mocked(api.assignBoardMember).mockImplementationOnce(async () => {
      await reset();
      // The next session's own write on the same day is in flight: the late answer must not clear its busy flag.
      useShiftBoardStore.setState({ busyDayIds: { '41': true } });

      return { Status: 'success', Data: null };
    });

    await expect(useShiftBoardStore.getState().assignMember({ ShiftDayId: 41, UserId: 'u1', GroupId: 7, Scope: 1 })).resolves.toMatchObject({ success: true });
    expect(api.getShiftBoardDay).not.toHaveBeenCalled();
    expect(refreshBadgeCountsSoon).not.toHaveBeenCalled();
    expect(useShiftBoardStore.getState().busyDayIds).toEqual({ '41': true });
  });

  it('does not read the day again after a refusal, and passes the labor rule findings on', async () => {
    const finding = { LaborRuleSetId: 1, RuleSetVersion: 1, LaborRuleId: 2, Kind: 1, Severity: 2, Measured: 60, Limit: 56, Message: 'Over 56 hours' };

    jest.mocked(api.moveBoardMember).mockResolvedValueOnce({ Status: 'Failure', ErrorCode: 'labor_rule_blocked', LaborRuleFindings: [finding] });
    const outcome = await useShiftBoardStore.getState().moveMember({ ShiftDayId: 41, UserId: 'u1', FromGroupId: 7, ToGroupId: 8, Scope: 0 });

    expect(outcome).toEqual({ success: false, error: 'labor_rule_blocked', requiresReason: false, laborRuleFindings: [finding] });
    expect(api.getShiftBoardDay).not.toHaveBeenCalled();
    expect(refreshBadgeCountsSoon).not.toHaveBeenCalled();
  });
});
