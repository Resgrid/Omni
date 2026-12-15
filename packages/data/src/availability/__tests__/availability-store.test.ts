import * as api from '@resgrid/api';
import { type AvailabilityAccessResultData, AvailabilityKind, type AvailabilityWindowData, type TeamAvailabilityDayData } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, httpError, networkError, ok } from '../../__tests__/helpers';
import { toAvailabilityOutcome, useAvailabilityStore } from '../availability-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    getAvailabilityAccess: jest.fn(),
    getMyAvailability: jest.fn(),
    getTeamAvailability: jest.fn(),
    saveAvailability: jest.fn(),
    deleteAvailability: jest.fn(),
  };
});

const access = (overrides: Partial<AvailabilityAccessResultData> = {}): AvailabilityAccessResultData => ({
  Enabled: true,
  IsDepartmentAdmin: false,
  CanSupervise: false,
  CanManageLaborClasses: false,
  AdminOfGroupIds: [],
  StaffingSchedulesToConvert: 0,
  ...overrides,
});

const weekly = (overrides: Partial<AvailabilityWindowData> = {}): AvailabilityWindowData => ({
  MemberAvailabilityId: 4,
  Kind: AvailabilityKind.Available,
  DaysOfWeek: 2 | 8,
  StartMinuteOfDay: 7 * 60,
  DurationMinutes: 10 * 60,
  ...overrides,
});

const teamDay = (overrides: Partial<TeamAvailabilityDayData> = {}): TeamAvailabilityDayData => ({
  Date: '2026-12-07',
  StartsOnUtc: '2026-12-07T08:00:00Z',
  EndsOnUtc: '2026-12-08T08:00:00Z',
  Available: 2,
  Unavailable: 1,
  Preferred: 0,
  Standby: 1,
  Windows: [],
  ...overrides,
});

const reset = async () => defaultResetRegistry.getStoreResets().get('data.availability')?.('logout');

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime({ variant: 'responder' });
  await reset();
});

describe('availability store: reads', () => {
  it('is available once the access answers, and unavailable when the flag is off (404)', async () => {
    jest.mocked(api.getAvailabilityAccess).mockResolvedValueOnce(ok(access({ CanSupervise: true })));
    await useAvailabilityStore.getState().fetchAccess();
    expect(useAvailabilityStore.getState()).toMatchObject({ status: 'available', access: { CanSupervise: true } });

    jest.mocked(api.getAvailabilityAccess).mockRejectedValueOnce(httpError(404));
    await useAvailabilityStore.getState().fetchAccess({ bypassCache: true });
    expect(useAvailabilityStore.getState()).toMatchObject({ status: 'unavailable', access: null });
  });

  it('keeps my windows, and a failed read offline does not hide them', async () => {
    jest.mocked(api.getMyAvailability).mockResolvedValueOnce(ok([weekly(), weekly({ MemberAvailabilityId: 5, Kind: AvailabilityKind.Standby })]));
    await useAvailabilityStore.getState().fetchMine();
    expect(useAvailabilityStore.getState().windows).toHaveLength(2);

    expect(await useAvailabilityStore.getState().fetchMine()).toHaveLength(2);
    expect(api.getMyAvailability).toHaveBeenCalledTimes(1);

    jest.mocked(api.getMyAvailability).mockRejectedValueOnce(networkError());
    expect(await useAvailabilityStore.getState().fetchMine({ bypassCache: true })).toBeNull();
    expect(useAvailabilityStore.getState()).toMatchObject({ status: 'unknown', errors: { mine: { code: 'network' } } });
    expect(useAvailabilityStore.getState().windows).toHaveLength(2);
  });

  it('reads the team view by range, and a 404 (supervises no one) asks the access again', async () => {
    jest.mocked(api.getTeamAvailability).mockResolvedValueOnce(ok([teamDay()]));
    await useAvailabilityStore.getState().fetchTeam({ from: '2026-12-07', to: '2026-12-20' });
    expect(api.getTeamAvailability).toHaveBeenCalledWith(expect.anything(), { from: '2026-12-07', to: '2026-12-20' });
    expect(useAvailabilityStore.getState()).toMatchObject({ teamDays: [{ Date: '2026-12-07' }], teamRange: { from: '2026-12-07', to: '2026-12-20' } });

    await useAvailabilityStore.getState().fetchTeam({ from: '2026-12-07', to: '2026-12-20' });
    expect(api.getTeamAvailability).toHaveBeenCalledTimes(1);

    jest.mocked(api.getTeamAvailability).mockRejectedValueOnce(httpError(404));
    jest.mocked(api.getAvailabilityAccess).mockResolvedValueOnce(ok(access()));
    expect(await useAvailabilityStore.getState().fetchTeam({ from: '2026-12-08', to: '2026-12-21' })).toBeNull();
    expect(useAvailabilityStore.getState()).toMatchObject({ teamDays: null, teamRange: null, errors: { team: { status: 404 } } });
    expect(api.getAvailabilityAccess).toHaveBeenCalledTimes(1);
  });
});

describe('availability store: writes', () => {
  it('saves a window as the caller and reads the windows (and a team view read before) again', async () => {
    jest.mocked(api.getTeamAvailability).mockResolvedValue(ok([teamDay()]));
    await useAvailabilityStore.getState().fetchTeam({ from: '2026-12-07', to: '2026-12-20' });
    jest.mocked(api.saveAvailability).mockResolvedValueOnce(ok({ Success: true, Id: 9 }));
    jest.mocked(api.getMyAvailability).mockResolvedValueOnce(ok([weekly({ MemberAvailabilityId: 9 })]));

    const outcome = await useAvailabilityStore.getState().saveWindow(weekly({ MemberAvailabilityId: 0, UserId: 'someone-else' }));

    expect(outcome).toEqual({ success: true, error: null, id: 9 });
    expect(api.saveAvailability).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ MemberAvailabilityId: 0, UserId: null, DaysOfWeek: 10 }));
    expect(useAvailabilityStore.getState().windows).toEqual([expect.objectContaining({ MemberAvailabilityId: 9 })]);
    expect(api.getTeamAvailability).toHaveBeenCalledTimes(2);
  });

  it('answers a refusal with its error name and reads nothing again', async () => {
    jest.mocked(api.saveAvailability).mockResolvedValueOnce(ok({ Success: false, Error: 'invalid_duration' }, 'failure'));

    expect(await useAvailabilityStore.getState().saveWindow(weekly({ DurationMinutes: 5 }))).toEqual({ success: false, error: 'invalid_duration', id: null });
    expect(api.getMyAvailability).not.toHaveBeenCalled();
  });

  it('deletes a window; no answer is network, 404 hides the feature', async () => {
    jest.mocked(api.deleteAvailability).mockResolvedValueOnce(ok({ Success: true }));
    jest.mocked(api.getMyAvailability).mockResolvedValueOnce(ok([]));
    expect(await useAvailabilityStore.getState().deleteWindow(4)).toMatchObject({ success: true });
    expect(api.deleteAvailability).toHaveBeenCalledWith(expect.anything(), { MemberAvailabilityId: 4 });

    jest.mocked(api.deleteAvailability).mockRejectedValueOnce(networkError());
    expect(await useAvailabilityStore.getState().deleteWindow(4)).toEqual({ success: false, error: 'network', id: null });

    jest.mocked(api.deleteAvailability).mockRejectedValueOnce(httpError(404));
    expect(await useAvailabilityStore.getState().deleteWindow(4)).toEqual({ success: false, error: 'unavailable', id: null });
    expect(useAvailabilityStore.getState()).toMatchObject({ status: 'unavailable', windows: null });
  });

  it('reads an unknown or missing error as unknown', () => {
    expect(toAvailabilityOutcome(ok({ Success: false, Error: 'Something_New' }, 'failure'))).toMatchObject({ error: 'unknown' });
    expect(toAvailabilityOutcome(ok({ Success: false, Error: ' NOT_ALLOWED ' }, 'failure'))).toMatchObject({ error: 'not_allowed' });
    expect(toAvailabilityOutcome(null)).toEqual({ success: false, error: 'unknown', id: null });
  });
});
