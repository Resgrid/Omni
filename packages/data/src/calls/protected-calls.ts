import type {
  CallExtraDataResultData,
  CallFileResultData,
  CallNoteResultData,
  CallProtocolsResultData,
  CallResultData,
  CallSiteContactData,
  CallSiteInfoData,
  LocationHistoryData,
  UdfFieldValueResultData,
} from '@resgrid/models';

import { hideContactFile, hideContactNote, hideHazard, hidePreplan } from '../contacts/protected-contacts';
import { concealRow, withhold } from '../core/protected-rows';

// What Core withholds from a call without a grant (`ProtectedReadService`, calls catalogue). A call's name, type, address,
// position and identifiers are operational data (2026-10-17) and stay, so a concealed call is still a usable call offline.

/** Protected parts of a call Core sends that no screen reads yet; they are in the row, so they are withheld with it. */
interface CallWireExtras {
  SubjectIdentifiers?: Record<string, string> | null;
}

const hideCall = (call: CallResultData & CallWireExtras): CallResultData => {
  const concealed: CallResultData & CallWireExtras = {
    ...withhold<CallResultData>(call, { Nature: 'calls.natureofcall', Note: 'calls.notes', ContactName: 'calls.contactname', ContactInfo: 'calls.contactnumber' }),
    Contacts: call.Contacts?.map((contact) => withhold(contact, { Name: 'contacts.lastname' })),
    // SAFETY: Core's CallResult.UdfValues is a list of UdfFieldValueResultData; the model leaves the rows untyped.
    UdfValues: (call.UdfValues as UdfFieldValueResultData[] | undefined)?.map((value) => withhold(value, { Value: 'udffieldvalues.value' })) ?? [],
  };

  delete concealed.SubjectIdentifiers;

  return concealed;
};

/** The case record of a protocol on a call (Core P4): the caller's answers in words and the free-text reasons. */
interface ProtocolWireExtras {
  RecordedAnswers?: readonly object[] | null;
  OverrideReason?: string | null;
  Case?: object | null;
}

const hideCallProtocol = (protocol: CallProtocolsResultData & ProtocolWireExtras): CallProtocolsResultData => {
  const { RecordedAnswers: _answers, OverrideReason: _reason, Case: _case, ...rest } = protocol;

  return rest;
};

const hideExtraData = (extra: CallExtraDataResultData): CallExtraDataResultData => ({
  ...withhold(extra, { CallFormData: 'calls.callformdata' }),
  Activity: (extra.Activity ?? []).map((entry) => withhold(entry, { Note: 'unitstates.note' })),
  Protocols: (extra.Protocols ?? []).map(hideCallProtocol),
});

const hideCallNote = (note: CallNoteResultData): CallNoteResultData => withhold(note, { Note: 'callnotes.note' });

const hideCallFile = (file: CallFileResultData): CallFileResultData => ({
  ...withhold(file, { Name: 'callattachments.name', FileName: 'callattachments.filename' }),
  Data: '',
});

const hideSiteContact = (contact: CallSiteContactData): CallSiteContactData => ({
  ...withhold(contact, {
    Name: 'contacts.lastname',
    PhoneNumber: 'contacts.cellphonenumber',
    LocationGpsCoordinates: 'contacts.locationgpscoordinates',
    EntranceGpsCoordinates: 'contacts.entrancegpscoordinates',
  }),
  Preplan: contact.Preplan ? hidePreplan(contact.Preplan) : null,
  Hazards: (contact.Hazards ?? []).map(hideHazard),
  AlertNotes: (contact.AlertNotes ?? []).map(hideContactNote),
  Attachments: (contact.Attachments ?? []).map(hideContactFile),
});

const hideSiteInfo = (site: CallSiteInfoData): CallSiteInfoData => ({ ...site, Contacts: (site.Contacts ?? []).map(hideSiteContact) });

const hideLocationHistory = (history: LocationHistoryData): LocationHistoryData => ({
  ...history,
  Calls: (history.Calls ?? []).map((call) => ({
    ...withhold(call, { Nature: 'calls.natureofcall', CompletedNotes: 'calls.completednotes' }),
    Notes: (call.Notes ?? []).map((note) => withhold(note, { Note: 'callnotes.note' })),
  })),
});

export const concealCall = concealRow(hideCall);
export const concealExtraData = concealRow(hideExtraData);
export const concealCallNote = concealRow(hideCallNote);
export const concealCallFile = concealRow(hideCallFile);
export const concealSiteInfo = concealRow(hideSiteInfo);
export const concealLocationHistory = concealRow(hideLocationHistory);
