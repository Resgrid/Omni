import {
  type ApiContext,
  getAllPersonnelInfos,
  getAllUnits,
  getAllUnitsInfos,
  getAllUnitStatuses,
  getCalendarItem,
  getCurrentStaffing,
  getDepartmentCalendarItemsInRange,
  getInboxMessages,
  getMapDataAndMarkers,
  getMessage,
  getPersonnelInfo,
  getSetUnitStatusData,
  getStopContact,
  getUnitStatus,
  getUserCertifications,
  markProtectedRead,
  request,
} from '@resgrid/api';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, type DataTestRuntime, fakeApiContext, ok } from '../../__tests__/helpers';
import { useCalendarStore } from '../../calendar/calendar-store';
import { useArchivedCallsStore } from '../../call-queues/archived-calls-store';
import { useCertificationsStore } from '../../certifications/certifications-store';
import { useMapMarkersStore } from '../../map-markers/map-markers-store';
import { useMessagesStore } from '../../messages/messages-store';
import { usePersonnelStatusStore } from '../../personnel/personnel-status-store';
import { usePersonnelStore } from '../../personnel/personnel-store';
import { useRoutesStore } from '../../routes/routes-store';
import { useUnitStatusStore } from '../../units/unit-status-store';
import { useUnitsStore } from '../../units/units-store';
import { setDataApiContext } from '../runtime';

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  request: jest.fn(),
  getAllPersonnelInfos: jest.fn(),
  getAllUnitStatuses: jest.fn(),
  getDepartmentCalendarItemsInRange: jest.fn(),
  getPersonnelInfo: jest.fn(),
  getSetUnitStatusData: jest.fn(),
  getUnitStatus: jest.fn(),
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

const event = { CalendarItemId: 'c1', Title: 'Drill', Description: SECRET };
const person = { UserId: 'u', FirstName: 'Sam', IdentificationNumber: SECRET, UdfValues: [{ UdfFieldId: 'f', Value: SECRET }], Weight: 3 };
const call = { CallId: '7', Name: 'Call 7', Nature: SECRET };
const unitStatus = { UnitId: '5', State: 'Enroute', Note: SECRET };

const STORES = ['archived-calls', 'personnel', 'unit-status', 'calendar', 'certifications', 'map-markers', 'messages', 'personnel-status', 'routes', 'units'];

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
    await useCalendarStore.getState().fetchItemsForDateRange('2026-12-01', '2026-12-31');
    useArchivedCallsStore.setState({ selectedYear: '2026' });
    await useArchivedCallsStore.getState().fetchArchivedCalls();
    await usePersonnelStore.getState().fetchPersonnel();
    await usePersonnelStore.getState().fetchPersonnel({ activeFilter: 'g:1' });
    await usePersonnelStore.getState().fetchPerson('u');
    await useUnitStatusStore.getState().fetchDestinationData('5', { bypassCache: true });
    await useUnitStatusStore.getState().fetchCurrentStatus('5', { bypassCache: true });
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
    calendarRange: JSON.stringify(useCalendarStore.getState().rangeItems),
    archivedCalls: JSON.stringify(useArchivedCallsStore.getState()),
    personnel: JSON.stringify(usePersonnelStore.getState().personnel),
    filteredPersonnel: JSON.stringify(usePersonnelStore.getState().filteredPersonnel),
    unitDestinations: JSON.stringify(useUnitStatusStore.getState().destinationsByUnit),
    unitStatus: JSON.stringify(useUnitStatusStore.getState().currentStatusByUnit),
    unitStatuses: JSON.stringify(useUnitsStore.getState().unitCurrentStatuses),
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
    answers(jest.mocked(getCalendarItem), event);
    answers(jest.mocked(getDepartmentCalendarItemsInRange), [event]);
    answers(jest.mocked(request), [call]);
    answers(jest.mocked(getAllPersonnelInfos), [person]);
    answers(jest.mocked(getPersonnelInfo), person);
    answers(jest.mocked(getSetUnitStatusData), { UnitId: '5', Calls: [call], Stations: [], DestinationPois: [], PoiTypes: [], Statuses: [] });
    answers(jest.mocked(getUnitStatus), unitStatus);
    answers(jest.mocked(getAllUnitStatuses), [unitStatus]);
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
    expect(usePersonnelStore.getState().personnel[0]).toMatchObject({ FirstName: 'Sam', IdentificationNumber: 'REDACTED', Weight: 3 });
    expect(useUnitStatusStore.getState().destinationsByUnit['5'].calls[0]).toMatchObject({ Name: 'Call 7', Nature: 'REDACTED' });
    expect(useUnitsStore.getState().unitCurrentStatuses[0]).toMatchObject({ State: 'Enroute', Note: 'REDACTED' });
  });

  it('are saved as they came when no grant was used', async () => {
    grantHeld = false;
    await readEverything();
    expect(useUnitsStore.getState().units[0].Note).toBe(SECRET);
    expect(runtime.kv.getString('omni-units-storage')).toContain(SECRET);
  });
});
