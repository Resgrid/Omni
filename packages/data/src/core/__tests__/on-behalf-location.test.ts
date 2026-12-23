import { getCurrentStatus, getTimersForCall, getTimerStatuses, getUnitStatus, performCheckIn, savePersonStatus, saveUnitStatus } from '@resgrid/api';

import { createDataTestRuntime, ok, scopeA } from '../../__tests__/helpers';
import { useCheckInTimersStore } from '../../calls/check-in-timers-store';
import { usePersonnelStatusStore } from '../../personnel/personnel-status-store';
import { useUnitStatusStore } from '../../units/unit-status-store';
import { setDataLocationProvider } from '../runtime';
import { gpsFields } from '../status-fields';

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  getCurrentStatus: jest.fn(),
  getTimersForCall: jest.fn(),
  getTimerStatuses: jest.fn(),
  getUnitStatus: jest.fn(),
  performCheckIn: jest.fn(),
  savePersonStatus: jest.fn(),
  saveUnitStatus: jest.fn(),
}));

/** This device's position; a write made for someone else must never carry it. */
const HERE = { latitude: 39.5, longitude: -104.9 };

// SAFETY: v4 envelopes; the stores read only `Data`, `Id` and `Status` from them here.
const SAVED = { Id: '1', Status: 'success' } as never;

// SAFETY: as above.
const NOTHING = ok(null) as never;

// SAFETY: as above.
const NONE = ok([]) as never;

beforeEach(async () => {
  await createDataTestRuntime({ variant: 'unit' });
  setDataLocationProvider(() => HERE);
  jest.mocked(savePersonStatus).mockResolvedValue(SAVED);
  jest.mocked(saveUnitStatus).mockResolvedValue(SAVED);
  jest.mocked(performCheckIn).mockResolvedValue(SAVED);
  jest.mocked(getCurrentStatus).mockResolvedValue(NOTHING);
  jest.mocked(getUnitStatus).mockResolvedValue(NOTHING);
  jest.mocked(getTimersForCall).mockResolvedValue(NONE);
  jest.mocked(getTimerStatuses).mockResolvedValue(NONE);
});

afterEach(() => setDataLocationProvider(null));

describe('the position a write carries', () => {
  it('falls back to the device position only when the caller said nothing', () => {
    expect(gpsFields().Latitude).toBe('39.5');
    expect(gpsFields(null).Latitude).toBe('');
  });

  it('is this device for the member’s own status, none for another person’s', async () => {
    await createDataTestRuntime({ variant: 'responder' });
    setDataLocationProvider(() => HERE);
    await usePersonnelStatusStore.getState().setStatus({ statusType: '2' });
    await usePersonnelStatusStore.getState().setStatus({ statusType: '2', userId: 'user-z' });

    expect(jest.mocked(savePersonStatus).mock.calls.map(([, body]) => [body.UserId, body.Latitude])).toEqual([
      ['user-a', '39.5'],
      ['user-z', ''],
    ]);
  });

  it('is none for a unit status sent on behalf of the unit', async () => {
    await useUnitStatusStore.getState().saveUnitStatus({ unitId: '10', statusType: '3' });
    await useUnitStatusStore.getState().saveUnitStatus({ unitId: '22', statusType: '3', location: null });

    expect(jest.mocked(saveUnitStatus).mock.calls.map(([, body]) => [body.Id, body.Latitude])).toEqual([
      ['10', '39.5'],
      ['22', ''],
    ]);
  });

  it('is this device for the member and the device’s unit checking in, none for others', async () => {
    const { performCheckIn: checkIn } = useCheckInTimersStore.getState();
    await checkIn({ callId: 5, checkInType: 0 });
    await checkIn({ callId: 5, checkInType: 0, userId: 'user-a', unitId: 99 });
    await checkIn({ callId: 5, checkInType: 1, unitId: scopeA.unitId });
    await checkIn({ callId: 5, checkInType: 0, userId: 'user-z' });
    await checkIn({ callId: 5, checkInType: 1, unitId: 22 });

    expect(jest.mocked(performCheckIn).mock.calls.map(([, body]) => body.Latitude)).toEqual(['39.5', '39.5', '39.5', null, null]);
  });
});
