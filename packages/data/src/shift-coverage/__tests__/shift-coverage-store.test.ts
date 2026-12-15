import * as api from '@resgrid/api';
import { type CoverageAccessResultData, type CoverageLookAheadResultData, CoverageNeedKind } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, httpError, networkError, ok } from '../../__tests__/helpers';
import { coverageDays, useShiftCoverageStore } from '../shift-coverage-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return { ...actual, getCoverageAccess: jest.fn(), getCoverageLookAhead: jest.fn() };
});

const access = (overrides: Partial<CoverageAccessResultData> = {}): CoverageAccessResultData => ({ Enabled: true, CanView: true, AllGroups: true, GroupIds: [], ...overrides });

const lookAhead = (overrides: Partial<CoverageLookAheadResultData> = {}): CoverageLookAheadResultData => ({
  FromDate: '2026-12-07',
  ToDate: '2026-12-20',
  Needs: [
    {
      ShiftId: 7,
      ShiftName: 'Station 1',
      ShiftDayId: 812,
      Day: '2026-12-08',
      StartsOn: '2026-12-08T15:00:00Z',
      EndsOn: '2026-12-09T15:00:00Z',
      Kind: CoverageNeedKind.GroupRole,
      GroupId: 3,
      GroupName: 'Engine 1',
      RoleId: 2,
      RoleName: 'Driver',
      Required: 2,
      Filled: 1,
      Shortfall: 1,
      AvailableCount: 3,
    },
  ],
  OpenAlerts: [],
  ...overrides,
});

const reset = async () => defaultResetRegistry.getStoreResets().get('data.shift-coverage')?.('logout');

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime({ variant: 'responder' });
  await reset();
});

describe('shift coverage store', () => {
  it('is available once the access answers, and unavailable when the flag is off (404)', async () => {
    jest.mocked(api.getCoverageAccess).mockResolvedValueOnce(ok(access({ CanView: false })));
    await useShiftCoverageStore.getState().fetchAccess();
    expect(useShiftCoverageStore.getState()).toMatchObject({ status: 'available', access: { CanView: false } });

    jest.mocked(api.getCoverageAccess).mockRejectedValueOnce(httpError(404));
    await useShiftCoverageStore.getState().fetchAccess({ bypassCache: true });
    expect(useShiftCoverageStore.getState()).toMatchObject({ status: 'unavailable', access: null });
  });

  it('keeps the look-ahead by its days, reads another length, and keeps it through a failed read offline', async () => {
    jest.mocked(api.getCoverageLookAhead).mockResolvedValue(ok(lookAhead()));
    await useShiftCoverageStore.getState().fetchLookAhead(14);
    expect(api.getCoverageLookAhead).toHaveBeenLastCalledWith(expect.anything(), { days: 14 });
    expect(useShiftCoverageStore.getState()).toMatchObject({ lookAheadDays: 14, lookAhead: { Needs: [{ RoleName: 'Driver', Shortfall: 1 }] } });

    await useShiftCoverageStore.getState().fetchLookAhead(14);
    expect(api.getCoverageLookAhead).toHaveBeenCalledTimes(1);

    await useShiftCoverageStore.getState().fetchLookAhead(31);
    expect(api.getCoverageLookAhead).toHaveBeenLastCalledWith(expect.anything(), { days: 31 });

    jest.mocked(api.getCoverageLookAhead).mockRejectedValueOnce(networkError());
    expect(await useShiftCoverageStore.getState().fetchLookAhead(31, { bypassCache: true })).toBeNull();
    expect(useShiftCoverageStore.getState()).toMatchObject({ lookAheadDays: 31, errors: { lookAhead: { code: 'network' } } });
  });

  it('drops the look-ahead on 403 and asks the access again; 404 hides the feature', async () => {
    jest.mocked(api.getCoverageLookAhead).mockResolvedValueOnce(ok(lookAhead()));
    await useShiftCoverageStore.getState().fetchLookAhead(7);
    jest.mocked(api.getCoverageLookAhead).mockRejectedValueOnce(httpError(403));
    jest.mocked(api.getCoverageAccess).mockResolvedValueOnce(ok(access({ CanView: false })));

    expect(await useShiftCoverageStore.getState().fetchLookAhead(7, { bypassCache: true })).toBeNull();
    expect(useShiftCoverageStore.getState()).toMatchObject({ lookAhead: null, lookAheadDays: null, errors: { lookAhead: { status: 403 } } });
    expect(api.getCoverageAccess).toHaveBeenCalledTimes(1);

    jest.mocked(api.getCoverageLookAhead).mockRejectedValueOnce(httpError(404));
    await useShiftCoverageStore.getState().fetchLookAhead(7);
    expect(useShiftCoverageStore.getState().status).toBe('unavailable');
  });

  it('asks only for a length Core accepts', () => {
    expect([coverageDays(1), coverageDays(31), coverageDays(0), coverageDays(32), coverageDays(2.5)]).toEqual([1, 31, 14, 14, 14]);
  });
});
