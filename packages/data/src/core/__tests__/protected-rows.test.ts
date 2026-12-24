import {
  type ApiContext,
  getActiveCalls,
  getAllContacts,
  getCall,
  getCallExtraData,
  getCallNotes,
  getCallSiteInfo,
  getContact,
  getContactHazards,
  getContactNotes,
  getContactPreplan,
  isProtectedRead,
  markProtectedRead,
} from '@resgrid/api';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, type DataTestRuntime, deferred, fakeApiContext, ok } from '../../__tests__/helpers';
import { useCallDetailStore } from '../../calls/call-detail-store';
import { useCallsStore } from '../../calls/calls-store';
import { useContactsStore } from '../../contacts/contacts-store';
import { rehydrateDataStores } from '../persist';
import { setDataApiContext } from '../runtime';

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  getActiveCalls: jest.fn(),
  getAllContacts: jest.fn(),
  getCall: jest.fn(),
  getCallExtraData: jest.fn(),
  getCallNotes: jest.fn(),
  getCallSiteInfo: jest.fn(),
  getContact: jest.fn(),
  getContactHazards: jest.fn(),
  getContactNotes: jest.fn(),
  getContactPreplan: jest.fn(),
}));

const SECRET = 'patient data';

const call = {
  CallId: '1',
  Name: 'Structure fire',
  Address: '1 Main St',
  State: 0,
  Nature: SECRET,
  Note: '',
  ContactName: SECRET,
  ContactInfo: SECRET,
  LoggedOnUtc: '2026-10-31T11:00:00Z',
  RedactedFields: [],
  SubjectIdentifiers: { chart: SECRET },
  Contacts: [{ ContactId: 'c1', Name: SECRET, HazardCount: 2 }],
  UdfValues: [{ UdfFieldId: 'u', Value: SECRET }],
};

const extra = {
  CallFormData: SECRET,
  Dispatches: [{ Id: '5', Name: 'Engine 5', Note: '' }],
  Activity: [{ Id: '5', Name: 'Engine 5', Note: SECRET }],
  Protocols: [{ Id: 'p', Name: 'Chest pain', RecordedAnswers: [{ Answer: SECRET }], OverrideReason: SECRET }],
};

const hazard = { ContactPreplanHazardId: 'h', Severity: 2, Title: SECRET, Description: SECRET, RedactedFields: [] };
const preplan = { ContactPreplanId: 'pp', OccupantLoad: 40, GateCode: SECRET, RedactedFields: [], Hazards: [hazard] };

const contact = {
  ContactId: 'c1',
  CompanyName: 'Acme',
  FirstName: SECRET,
  CellPhoneNumber: SECRET,
  Email: '',
  RedactedFields: [],
  CustomFields: [{ UdfFieldId: 'u', Label: 'Alarm code', Value: SECRET, DisplayValue: SECRET, SortOrder: 1 }],
};

const site = {
  CallId: '1',
  IsProtected: true,
  Contacts: [{ ContactId: 'c1', Name: SECRET, PhoneNumber: SECRET, Preplan: preplan, Hazards: [hazard], AlertNotes: [{ ContactNoteId: 'n', Note: SECRET }], Attachments: [] }],
};

describe('what a protected-data grant revealed', () => {
  let runtime: DataTestRuntime;
  let grantHeld = false;
  let grantEnded: () => void = () => undefined;

  const endGrant = (): void => {
    grantHeld = false;
    grantEnded();
  };

  /** Everything this device stores, and everything the three stores hold. */
  const onDisk = (): string => ['calls-storage', 'omni-call-detail-storage', 'omni-contacts-storage'].map((name) => runtime.kv.getString(name) ?? '').join('\n');
  const inMemory = (): string => JSON.stringify([useCallsStore.getState(), useCallDetailStore.getState(), useContactsStore.getState()]);

  /** The server's answer to a request that carried the grant (or did not). */
  const answers = <T>(mock: jest.Mock, data: T): void => {
    mock.mockImplementation(async () => {
      // A new object per answer, as from the network: the mark belongs to the object that was read.
      const body = ok(structuredClone(data));

      return grantHeld ? markProtectedRead(body) : body;
    });
  };

  const readEverything = async (): Promise<void> => {
    await useCallsStore.getState().fetchCalls({ bypassCache: true });
    await useCallsStore.getState().fetchCallExtraData('1', { bypassCache: true });
    await useCallDetailStore.getState().fetchCallDetail('1', { bypassCache: true });
    await useCallDetailStore.getState().fetchCallNotes('1', { bypassCache: true });
    await useCallDetailStore.getState().fetchCallSiteInfo('1', { bypassCache: true });
    await useContactsStore.getState().fetchContacts({ bypassCache: true });
    await useContactsStore.getState().fetchContactDetails('c1', { bypassCache: true });
    await useContactsStore.getState().fetchContactNotes('c1', { bypassCache: true });
    await useContactsStore.getState().fetchPreplan('c1', { bypassCache: true });
    await useContactsStore.getState().fetchHazards('c1', { bypassCache: true });
  };

  beforeEach(async () => {
    runtime = await createDataTestRuntime({ variant: 'unit' });

    for (const name of ['data.calls', 'data.call-detail', 'data.contacts']) await defaultResetRegistry.getStoreResets().get(name)?.('logout');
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
    answers(jest.mocked(getActiveCalls), [call]);
    answers(jest.mocked(getCall), call);
    answers(jest.mocked(getCallExtraData), extra);
    answers(jest.mocked(getCallNotes), [{ CallNoteId: 'n1', FullName: 'Alex', Note: SECRET }]);
    answers(jest.mocked(getCallSiteInfo), site);
    answers(jest.mocked(getAllContacts), [contact]);
    answers(jest.mocked(getContact), contact);
    answers(jest.mocked(getContactNotes), [{ ContactNoteId: 'n', Note: SECRET }]);
    answers(jest.mocked(getContactPreplan), preplan);
    answers(jest.mocked(getContactHazards), [hazard]);
  });

  it('is shown while the grant lasts and never stored; the rows are stored with placeholders', async () => {
    await readEverything();
    expect(useCallsStore.getState().calls[0].Nature).toBe(SECRET);
    expect(useContactsStore.getState().preplansByContact.c1?.GateCode).toBe(SECRET);
    expect(onDisk()).not.toContain(SECRET);

    const calls = runtime.kv.getJSON<{ state: { calls: (typeof call)[] } }>('calls-storage')?.state.calls;
    expect(calls).toHaveLength(1);
    expect(calls?.[0]).toMatchObject({ CallId: '1', Name: 'Structure fire', Address: '1 Main St', Nature: 'REDACTED', Note: '', ContactName: 'REDACTED' });
    expect(calls?.[0].RedactedFields).toEqual(['calls.natureofcall', 'calls.contactname', 'calls.contactnumber']);
    expect(calls?.[0].Contacts[0]).toMatchObject({ Name: 'REDACTED', HazardCount: 2 });
  });

  it('leaves memory when the grant ends, and an offline restart opens the same rows with placeholders', async () => {
    await readEverything();
    endGrant();
    expect(inMemory()).not.toContain(SECRET);
    expect(useCallsStore.getState().calls[0]).toMatchObject({ Name: 'Structure fire', Nature: 'REDACTED' });
    expect(useCallsStore.getState().callExtrasById['1']).toMatchObject({ Dispatches: [{ Name: 'Engine 5' }], Activity: [{ Note: 'REDACTED' }], Protocols: [{ Name: 'Chest pain' }] });
    expect(useCallDetailStore.getState().details['1'].notes[0]).toMatchObject({ FullName: 'Alex', Note: 'REDACTED' });
    expect(useContactsStore.getState().preplansByContact.c1).toMatchObject({ OccupantLoad: 40, GateCode: 'REDACTED', Hazards: [{ Severity: 2, Title: 'REDACTED' }] });

    await rehydrateDataStores();
    expect(useCallsStore.getState().calls[0]).toMatchObject({ CallId: '1', Name: 'Structure fire', Nature: 'REDACTED' });
    expect(useCallDetailStore.getState().details['1'].call?.Address).toBe('1 Main St');
    expect(useContactsStore.getState().contacts[0]).toMatchObject({ CompanyName: 'Acme', FirstName: 'REDACTED', Email: '' });
  });

  it('is concealed as it lands when the grant ended while the read was out', async () => {
    const answer = deferred<ReturnType<typeof ok>>();
    // SAFETY: a GetCallNotes envelope with only the fields under test.
    jest.mocked(getCallNotes).mockReturnValue(answer.promise as never);
    const reading = useCallDetailStore.getState().fetchCallNotes('1');
    endGrant();
    answer.settle(markProtectedRead(ok([{ CallNoteId: 'n1', Note: SECRET }])));
    await reading;
    expect(useCallDetailStore.getState().details['1'].notes[0]).toMatchObject({ CallNoteId: 'n1', Note: 'REDACTED' });
    expect(onDisk()).not.toContain(SECRET);
  });

  it('reads a contact again when it is revealed while a read without the grant is still out', async () => {
    const answer = deferred<ReturnType<typeof ok>>();
    // SAFETY: a GetContact envelope with only the fields under test.
    jest.mocked(getContact).mockReturnValueOnce(answer.promise as never);
    const opening = useContactsStore.getState().fetchContactDetails('c1');
    const revealing = useContactsStore.getState().fetchContactDetails('c1', { bypassCache: true });
    answer.settle(ok({ ...contact, FirstName: 'REDACTED' }));
    await Promise.all([opening, revealing]);
    expect(useContactsStore.getState().detailsById.c1.FirstName).toBe(SECRET);
  });

  it('changes nothing for reads without a grant: they are stored as they came', async () => {
    grantHeld = false;
    await readEverything();
    const { calls } = useCallsStore.getState();
    expect(calls[0].Nature).toBe(SECRET);
    expect(isProtectedRead(calls[0])).toBe(false);
    expect(runtime.kv.getJSON<{ state: { calls: (typeof call)[] } }>('calls-storage')?.state.calls[0].Nature).toBe(SECRET);
    grantEnded();
    expect(useCallsStore.getState().calls).toBe(calls);
  });

  it('does not store a store again when only a loading flag changed, revealed rows included', async () => {
    await readEverything();
    const write = jest.spyOn(runtime.kv, 'setJSON');
    useCallsStore.setState({ loading: { calls: true } });
    useCallDetailStore.setState({ loading: { notes: true } });
    useContactsStore.setState({ loading: { notes: true } });
    expect(write).not.toHaveBeenCalled();
    write.mockRestore();
  });
});
