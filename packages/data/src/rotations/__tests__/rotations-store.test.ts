import * as api from '@resgrid/api';
import type { ReliefDayData, RotationAccessResultData, RotationCrewData, ShiftDayPositionsData, ShiftRotationDetailData } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, httpError, networkError, ok } from '../../__tests__/helpers';
import { rotationFailureCode, useRotationsStore } from '../rotations-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    getRotationAccess: jest.fn(),
    getRotationCrews: jest.fn(),
    getShiftDayPositions: jest.fn(),
    getReliefDays: jest.fn(),
    getShiftRotation: jest.fn(),
    overrideSeat: jest.fn(),
    removeSeatOverride: jest.fn(),
  };
});

const access = (overrides: Partial<RotationAccessResultData> = {}): RotationAccessResultData => ({ Enabled: true, CanManageDepartment: false, CanManage: false, LockedToGroup: false, ...overrides });

const crew = (overrides: Partial<RotationCrewData> = {}): RotationCrewData => ({
  Crew: 'A',
  ShiftId: 7,
  ShiftName: 'Station 1',
  PatternName: '24/48',
  WorksToday: true,
  OnDutyNow: true,
  NextWorkDay: '2026-12-07',
  MemberCount: 6,
  ...overrides,
});

const day = (overrides: Partial<ShiftDayPositionsData> = {}): ShiftDayPositionsData => ({
  ShiftId: 7,
  ShiftDayId: 812,
  RequiredShortfall: 0,
  Positions: [
    {
      Position: { ShiftPositionId: 1, ShiftId: 7, Name: 'Captain', RequiredRoleId: 3, MinimumCount: 1, IsRequired: true, QualificationMode: 0, SortOrder: 0 },
      RoleName: 'Captain',
      Active: true,
      Shortfall: 0,
      Seats: [{ UserId: 'user-a', Name: 'Alex Crew', Acting: true, ViaRoleName: 'Lieutenant', QualificationWarning: false }],
      BlockedCount: 0,
    },
  ],
  ...overrides,
});

const relief = (overrides: Partial<ReliefDayData> = {}): ReliefDayData => ({ ShiftReliefDayId: 5, ReliefRuleId: 2, ShiftId: 7, UserId: 'user-a', Name: 'Alex Crew', Day: '2026-12-20', Cancelled: false, ...overrides });

const reset = async () => defaultResetRegistry.getStoreResets().get('data.rotations')?.('logout');

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime({ variant: 'responder' });
  await reset();
});

describe('rotations store: access and crews', () => {
  it('is available once the access answers, and unavailable when the flag is off (404)', async () => {
    jest.mocked(api.getRotationAccess).mockResolvedValueOnce(ok(access({ CanManage: true })));
    await useRotationsStore.getState().fetchAccess();
    expect(useRotationsStore.getState()).toMatchObject({ availability: 'available', access: { CanManage: true } });

    jest.mocked(api.getRotationAccess).mockRejectedValueOnce(httpError(404));
    await useRotationsStore.getState().fetchAccess({ bypassCache: true });
    expect(useRotationsStore.getState()).toMatchObject({ availability: 'unavailable', access: null });
  });

  it('keeps the crews, and a failed read offline does not hide them', async () => {
    jest.mocked(api.getRotationCrews).mockResolvedValueOnce(ok([crew(), crew({ Crew: 'B', WorksToday: false, OnDutyNow: false })]));
    await useRotationsStore.getState().fetchCrews();
    expect(useRotationsStore.getState().crews).toHaveLength(2);

    expect(await useRotationsStore.getState().fetchCrews()).toHaveLength(2);
    expect(api.getRotationCrews).toHaveBeenCalledTimes(1);

    jest.mocked(api.getRotationCrews).mockRejectedValueOnce(networkError());
    await useRotationsStore.getState().fetchCrews({ bypassCache: true });
    expect(useRotationsStore.getState().crews).toHaveLength(2);
    expect(useRotationsStore.getState().errors.crews?.code).toBe('network');
    expect(useRotationsStore.getState().availability).not.toBe('unavailable');
  });

  it('hides everything when the crews answer 404 (rotations turned off)', async () => {
    jest.mocked(api.getRotationCrews).mockRejectedValueOnce(httpError(404));
    expect(await useRotationsStore.getState().fetchCrews()).toBeNull();
    expect(useRotationsStore.getState()).toMatchObject({ availability: 'unavailable', crews: null });
  });
});

describe('rotations store: a shift day’s seats', () => {
  it('reads the seats by numeric shift day id and keeps them by day', async () => {
    jest.mocked(api.getShiftDayPositions).mockResolvedValueOnce(ok(day()));
    await useRotationsStore.getState().fetchDayPositions('812');

    expect(api.getShiftDayPositions).toHaveBeenCalledWith(expect.anything(), { shiftDayId: 812 });
    expect(useRotationsStore.getState().positionsByDayId['812']?.Positions[0]?.Seats[0]?.Acting).toBe(true);
  });

  it('asks nothing for an id that is not a shift day number (static shift days)', async () => {
    expect(await useRotationsStore.getState().fetchDayPositions('3f2a-guid')).toBeNull();
    expect(api.getShiftDayPositions).not.toHaveBeenCalled();
  });

  it('marks a day the server does not find as missing and reads the access again', async () => {
    jest.mocked(api.getShiftDayPositions).mockRejectedValueOnce(httpError(404));
    jest.mocked(api.getRotationAccess).mockResolvedValueOnce(ok(access()));
    expect(await useRotationsStore.getState().fetchDayPositions('99')).toBeNull();
    expect(useRotationsStore.getState().missingDayIds).toEqual({ '99': true });
    expect(api.getRotationAccess).toHaveBeenCalled();

    jest.mocked(api.getShiftDayPositions).mockResolvedValueOnce(ok(day({ ShiftDayId: 99 })));
    await useRotationsStore.getState().fetchDayPositions('99', { bypassCache: true });
    expect(useRotationsStore.getState().missingDayIds).toEqual({});
    expect(useRotationsStore.getState().positionsByDayId['99']?.ShiftDayId).toBe(99);
  });
});

describe('rotations store: relief days', () => {
  it('reads relief days for a range and reads again when the range changes', async () => {
    jest.mocked(api.getReliefDays).mockResolvedValue(ok([relief()]));
    await useRotationsStore.getState().fetchReliefDays({ from: '2026-12-07', to: '2027-06-04' });
    await useRotationsStore.getState().fetchReliefDays({ from: '2026-12-07', to: '2027-06-04' });
    expect(api.getReliefDays).toHaveBeenCalledTimes(1);
    expect(api.getReliefDays).toHaveBeenCalledWith(expect.anything(), { from: '2026-12-07', to: '2027-06-04' });

    await useRotationsStore.getState().fetchReliefDays({ from: '2026-12-08', to: '2027-06-05' });
    expect(api.getReliefDays).toHaveBeenCalledTimes(2);
    expect(useRotationsStore.getState()).toMatchObject({ reliefRange: { from: '2026-12-08', to: '2027-06-05' }, reliefDays: [{ ShiftReliefDayId: 5 }] });
  });

  it('keeps the relief days on a refused range (400) without hiding rotations', async () => {
    jest.mocked(api.getReliefDays).mockRejectedValueOnce(httpError(400));
    expect(await useRotationsStore.getState().fetchReliefDays({ from: '2026-12-07', to: '2028-12-07' })).toBeNull();
    expect(useRotationsStore.getState().errors.reliefDays).toBeTruthy();
    expect(useRotationsStore.getState().availability).toBe('unknown');
  });

  it('forgets everything on sign-out', async () => {
    jest.mocked(api.getRotationCrews).mockResolvedValueOnce(ok([crew()]));
    jest.mocked(api.getShiftDayPositions).mockResolvedValueOnce(ok(day()));
    await useRotationsStore.getState().fetchCrews();
    await useRotationsStore.getState().fetchDayPositions('812');
    await reset();
    expect(useRotationsStore.getState()).toMatchObject({ availability: 'unknown', crews: null, positionsByDayId: {}, reliefDays: null });
  });
});

const rotation = (overrides: Partial<ShiftRotationDetailData> = {}): ShiftRotationDetailData => ({
  Rotation: { ShiftId: 7, RotationPatternId: 3, Crew: 'A', AnchorDate: '2026-01-01', GenerateDaysAhead: 90, IsActive: true },
  Exceptions: [],
  ReliefRules: [{ ReliefRuleId: 2, ShiftId: 7, Name: 'Kelly', EveryNthTour: 3, TimeOffTypeId: 4, TimeOffTypeName: 'Kelly day', IsActive: true }],
  CanManage: false,
  ...overrides,
});

describe('rotations store: suggestions and seat overrides', () => {
  it('reads the suggestions with suggestions=true and keeps them apart from the seats', async () => {
    jest
      .mocked(api.getShiftDayPositions)
      .mockResolvedValueOnce(ok(day()))
      .mockResolvedValueOnce(ok(day({ RequiredShortfall: 1 })));
    await useRotationsStore.getState().fetchDayPositions('812');
    await useRotationsStore.getState().fetchDaySuggestions('812');

    expect(api.getShiftDayPositions).toHaveBeenLastCalledWith(expect.anything(), { shiftDayId: 812, suggestions: true });
    expect(useRotationsStore.getState().positionsByDayId['812']?.RequiredShortfall).toBe(0);
    expect(useRotationsStore.getState().suggestionsByDayId['812']?.RequiredShortfall).toBe(1);
    expect(await useRotationsStore.getState().fetchDaySuggestions('static-guid')).toBeNull();
  });

  it('seats a blocked member anyway, then reads the day (and its suggestions) again', async () => {
    jest.mocked(api.getShiftDayPositions).mockResolvedValue(ok(day()));
    await useRotationsStore.getState().fetchDaySuggestions('812');
    jest.mocked(api.getShiftDayPositions).mockClear();
    jest.mocked(api.overrideSeat).mockResolvedValueOnce(ok({ Success: true, Id: 44 }));

    const outcome = await useRotationsStore.getState().overrideSeat({ ShiftDayId: 812, ShiftPositionId: 2, UserId: 'user-b' });

    expect(outcome).toEqual({ success: true, error: null, id: 44 });
    expect(api.overrideSeat).toHaveBeenCalledWith(expect.anything(), { ShiftDayId: 812, ShiftPositionId: 2, UserId: 'user-b' });
    expect(api.getShiftDayPositions).toHaveBeenCalledWith(expect.anything(), { shiftDayId: 812 });
    expect(api.getShiftDayPositions).toHaveBeenCalledWith(expect.anything(), { shiftDayId: 812, suggestions: true });
  });

  it('reads Core’s refusal as a known code and still reads the day again', async () => {
    jest.mocked(api.getShiftDayPositions).mockResolvedValue(ok(day()));
    jest.mocked(api.overrideSeat).mockResolvedValueOnce(ok({ Success: false, Error: 'not_blocked' }, 'Failure'));

    expect(await useRotationsStore.getState().overrideSeat({ ShiftDayId: 812, ShiftPositionId: 2, UserId: 'user-b' })).toEqual({ success: false, error: 'not_blocked', id: null });
    expect(api.getShiftDayPositions).toHaveBeenCalledTimes(1);
    expect(rotationFailureCode('invalid_time_off_type')).toBe('invalid_time_off_type');
    expect(rotationFailureCode('something_new')).toBe('unknown');
  });

  it('removes an override by its id; no connection is a network failure, and a 404 hides rotations', async () => {
    jest.mocked(api.getShiftDayPositions).mockResolvedValue(ok(day()));
    jest.mocked(api.removeSeatOverride).mockResolvedValueOnce(ok({ Success: true, Id: 44 }));
    expect(await useRotationsStore.getState().removeSeatOverride(812, 44)).toMatchObject({ success: true });
    expect(api.removeSeatOverride).toHaveBeenCalledWith(expect.anything(), { shiftSeatOverrideId: 44 });

    jest.mocked(api.removeSeatOverride).mockRejectedValueOnce(networkError());
    expect(await useRotationsStore.getState().removeSeatOverride(812, 44)).toEqual({ success: false, error: 'network', id: null });
    expect(useRotationsStore.getState().availability).not.toBe('unavailable');

    jest.mocked(api.removeSeatOverride).mockRejectedValueOnce(httpError(404));
    expect(await useRotationsStore.getState().removeSeatOverride(812, 44)).toMatchObject({ success: false, error: 'unavailable' });
    expect(useRotationsStore.getState().availability).toBe('unavailable');
  });

  it('sends nothing for ids that are not whole numbers', async () => {
    expect(await useRotationsStore.getState().overrideSeat({ ShiftDayId: 0, ShiftPositionId: 2, UserId: 'user-b' })).toMatchObject({ success: false, error: 'not_found' });
    expect(await useRotationsStore.getState().overrideSeat({ ShiftDayId: 812, ShiftPositionId: 2, UserId: ' ' })).toMatchObject({ success: false });
    expect(await useRotationsStore.getState().removeSeatOverride(812, Number.NaN)).toMatchObject({ success: false });
    expect(api.overrideSeat).not.toHaveBeenCalled();
    expect(api.removeSeatOverride).not.toHaveBeenCalled();
  });
});

describe('rotations store: a shift’s rotation', () => {
  it('reads a shift’s rotation once by id (its relief rules name their time-off type) and keeps it on a failed refresh', async () => {
    jest.mocked(api.getShiftRotation).mockResolvedValueOnce(ok(rotation()));
    await useRotationsStore.getState().fetchShiftRotation(7);
    await useRotationsStore.getState().fetchShiftRotation(7);
    expect(api.getShiftRotation).toHaveBeenCalledTimes(1);
    expect(api.getShiftRotation).toHaveBeenCalledWith(expect.anything(), { shiftId: 7 });
    expect(useRotationsStore.getState().shiftRotationsById['7']?.ReliefRules[0]?.TimeOffTypeName).toBe('Kelly day');

    jest.mocked(api.getShiftRotation).mockRejectedValueOnce(httpError(404));
    expect(await useRotationsStore.getState().fetchShiftRotation(7, { bypassCache: true })).toMatchObject({ Rotation: { Crew: 'A' } });
    // A missing shift is not rotations turned off.
    expect(useRotationsStore.getState().availability).not.toBe('unavailable');
    expect(await useRotationsStore.getState().fetchShiftRotation(-1)).toBeNull();
  });
});
