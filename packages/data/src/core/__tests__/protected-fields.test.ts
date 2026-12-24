import {
  type ApiContext,
  getAllUnits,
  getAllUnitsInfos,
  getCalendarItem,
  getCurrentStaffing,
  getInboxMessages,
  getMapDataAndMarkers,
  getMessage,
  getStopContact,
  getUserCertifications,
  markProtectedRead,
} from '@resgrid/api';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, type DataTestRuntime, fakeApiContext, ok } from '../../__tests__/helpers';
import { useCalendarStore } from '../../calendar/calendar-store';
import { useCertificationsStore } from '../../certifications/certifications-store';
import { useMapMarkersStore } from '../../map-markers/map-markers-store';
import { useMessagesStore } from '../../messages/messages-store';
import { usePersonnelStatusStore } from '../../personnel/personnel-status-store';
import { useRoutesStore } from '../../routes/routes-store';
import { useUnitsStore } from '../../units/units-store';
import { setDataApiContext } from '../runtime';

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  getAllUnits: jest.fn(),
  getCalendarItem: jest.fn(),
  getCurrentStaffing: jest.fn(),
  getInboxMessages: jest.fn(),
  getMapDataAndMarkers: jest.fn(),
  getMessage: jest.fn(),
  getStopContact: jest.fn(),
  getAllUnitsInfos: jest.fn(),
  getUserCertifications: jest.fn(),
}));

const SECRET = 'patient data';

const message = {
  MessageId: 'm1',
  Subject: SECRET,
  SendingName: 'Alex',
  SentOnUtc: '2026-12-20T10:00:00Z',
  Body: SECRET,
  Note: SECRET,
  Recipients: [{ MessageId: 'm1', UserId: 'u', Name: 'Sam', Response: SECRET, Note: SECRET }],
};

const unit = { UnitId: '5', Name: 'Engine 5', Note: SECRET, UdfValues: [{ UdfFieldId: 'f', Value: SECRET }] };

const STORES = ['calendar', 'certifications', 'map-markers', 'messages', 'personnel-status', 'routes', 'units'];

describe('protected values in the other saved stores', () => {
  let runtime: DataTestRuntime;
  let grantHeld = true;
  let grantEnded: () => void = () => undefined;

  const answers = <T>(mock: jest.Mock, data: T): void => {
    mock.mockImplementation(async () => {
      const body = ok(structuredClone(data));

      return grantHeld ? markProtectedRead(body) : body;
    });
  };

  const readEverything = async (): Promise<void> => {
    await useMessagesStore.getState().fetchInboxMessages({ bypassCache: true });
    await useMessagesStore.getState().fetchMessageDetails('m1', { bypassCache: true });
    await useCalendarStore.getState().fetchCalendarItem('c1', { bypassCache: true });
    await useCertificationsStore.getState().fetchCertifications();
    await usePersonnelStatusStore.getState().fetchCurrentStaffing({ bypassCache: true });
    await useUnitsStore.getState().fetchUnits({ bypassCache: true });
    await useUnitsStore.getState().fetchUnitInfos({ bypassCache: true });
    await useRoutesStore.getState().fetchStopContact('s1', { bypassCache: true });
    await useMapMarkersStore.getState().fetchMarkers({ bypassCache: true });
  };

  const inMemory = () => ({
    messages: JSON.stringify(useMessagesStore.getState()),
    calendar: JSON.stringify(useCalendarStore.getState()),
    certifications: JSON.stringify(useCertificationsStore.getState()),
    staffing: JSON.stringify(usePersonnelStatusStore.getState()),
    units: JSON.stringify(useUnitsStore.getState()),
    routes: JSON.stringify(useRoutesStore.getState()),
    markers: JSON.stringify(useMapMarkersStore.getState()),
  });

  const readable = (): string[] =>
    Object.entries(inMemory())
      .filter(([, text]) => text.includes(SECRET))
      .map(([store]) => store);

  beforeEach(async () => {
    runtime = await createDataTestRuntime({ variant: 'unit' });

    for (const name of STORES) await defaultResetRegistry.getStoreResets().get(`data.${name}`)?.('logout');
    grantHeld = true;

    const context: ApiContext = {
      ...fakeApiContext,
      protectedGrant: {
        isHeld: () => grantHeld,
        onEnd: (listener) => {
          grantEnded = listener;

          return () => undefined;
        },
      },
    };

    setDataApiContext(context);
    answers(jest.mocked(getInboxMessages), [message]);
    answers(jest.mocked(getMessage), message);
    answers(jest.mocked(getCalendarItem), { CalendarItemId: 'c1', Title: 'Drill', Description: SECRET });
    answers(jest.mocked(getUserCertifications), [{ Id: 1, UserId: 'u', Name: 'EMT', Number: SECRET, Status: 1, StatusReason: SECRET, HasFile: false, CreditHours: 0 }]);
    answers(jest.mocked(getCurrentStaffing), { UserId: 'u', StaffingType: 1, Note: SECRET });
    answers(jest.mocked(getAllUnits), [unit]);
    answers(jest.mocked(getAllUnitsInfos), [unit]);
    answers(jest.mocked(getStopContact), { ContactId: 'k', RouteStopId: 's1', StopName: 'Clinic', FirstName: SECRET, CellPhoneNumber: SECRET, Description: SECRET });
    answers(jest.mocked(getMapDataAndMarkers), { CenterLat: '1', CenterLon: '1', ZoomLevel: '9', MapMakerInfos: [{ Id: 'c7', Title: 'Call 7', Latitude: 1, Longitude: 1, InfoWindowContent: SECRET }] });
  });

  it('are shown while the grant lasts and never reach the disk', async () => {
    await readEverything();
    expect(readable()).toEqual(Object.keys(inMemory()));
    const saved = runtime.kv.keys().map((key) => runtime.kv.getString(key) ?? '');

    expect(saved.join('')).toContain('Engine 5');
    expect(saved.filter((text) => text.includes(SECRET))).toEqual([]);
  });

  it('leave memory when the grant ends, and the rows stay usable', async () => {
    await readEverything();
    grantHeld = false;
    grantEnded();
    expect(readable()).toEqual([]);
    expect(useMessagesStore.getState().inboxMessages[0]).toMatchObject({ SendingName: 'Alex', Body: 'REDACTED', Recipients: [{ Name: 'Sam', Note: 'REDACTED' }] });
    expect(useUnitsStore.getState().unitInfos[0]).toMatchObject({ Name: 'Engine 5', Note: 'REDACTED' });
    expect(useMapMarkersStore.getState().markers[0]).toMatchObject({ Title: 'Call 7', InfoWindowContent: '' });
  });

  it('are saved as they came when no grant was used', async () => {
    grantHeld = false;
    await readEverything();
    expect(useUnitsStore.getState().units[0].Note).toBe(SECRET);
    expect(runtime.kv.getString('omni-units-storage')).toContain(SECRET);
  });
});
