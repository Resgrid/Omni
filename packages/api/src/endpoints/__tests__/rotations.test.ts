import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

const body = (config: { data?: unknown }) => JSON.parse(String(config.data));

describe('Shifts rotations and positions (Rotations v4)', () => {
  it('reads the access and the crews', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getRotationAccess(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Rotations/GetRotationAccess' });
    await api.getRotationCrews(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Rotations/GetCrews' });
  });

  it('reads a shift day’s seats and relief days by query', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getShiftDayPositions(ctx, { shiftDayId: 812 });
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Rotations/GetShiftDayPositions?shiftDayId=812' });
    await api.getReliefDays(ctx, { from: '2026-12-07', to: '2027-06-05' });
    expect(lastRequest(adapter).url).toBe('/Rotations/GetReliefDays?from=2026-12-07&to=2027-06-05');
  });

  it('asks for the seat suggestions only when told to, and reads a shift’s rotation by query', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getShiftDayPositions(ctx, { shiftDayId: 812, suggestions: true });
    expect(lastRequest(adapter).url).toBe('/Rotations/GetShiftDayPositions?shiftDayId=812&suggestions=true');
    await api.getShiftRotation(ctx, { shiftId: 7 });
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Rotations/GetShiftRotation?shiftId=7' });
  });

  it('posts a seat override as JSON and removes one by query', async () => {
    const { ctx, adapter } = createTestContext();

    await api.overrideSeat(ctx, { ShiftDayId: 812, ShiftPositionId: 2, UserId: 'user-b' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Rotations/OverrideSeat' });
    expect(body(lastRequest(adapter))).toEqual({ ShiftDayId: 812, ShiftPositionId: 2, UserId: 'user-b' });
    await api.removeSeatOverride(ctx, { shiftSeatOverrideId: 44 });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Rotations/RemoveSeatOverride?shiftSeatOverrideId=44' });
    expect(lastRequest(adapter).data).toBeUndefined();
  });
});
