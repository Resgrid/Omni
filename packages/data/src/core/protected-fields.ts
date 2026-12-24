import type {
  CalendarItemResultData,
  Certification,
  GetCurrentStaffingResultData,
  MapMakerInfoData,
  MessageRecipientResultData,
  MessageResultData,
  PersonnelInfoResultData,
  RouteStopContactResultData,
  UdfFieldValueResultData,
  UnitInfoResultData,
  UnitResultData,
  UnitStatusResultData,
} from '@resgrid/models';

import { concealRow, withhold } from './protected-rows';

// What Core withholds without a grant (`ProtectedReadService`) from rows that are not a call or a contact of their own: those
// are in `calls/protected-calls.ts` and `contacts/protected-contacts.ts`.

const hideRecipient = (recipient: MessageRecipientResultData): MessageRecipientResultData => withhold(recipient, { Response: 'messagerecipients.response', Note: 'messagerecipients.note' });

export const concealMessage = concealRow<MessageResultData>((message) => ({
  ...withhold(message, { Subject: 'messages.subject', Body: 'messages.body', Note: 'messagerecipients.note' }),
  Recipients: (message.Recipients ?? []).map(hideRecipient),
}));

export const concealCalendarItem = concealRow<CalendarItemResultData>((item) => withhold(item, { Description: 'calendaritems.description' }));

export const concealCertification = concealRow<Certification>((certification) => withhold(certification, { Number: 'personnelcertifications.number', StatusReason: 'personnelcertifications.statusreason' }));

export const concealStaffing = concealRow<GetCurrentStaffingResultData>((staffing) => withhold(staffing, { Note: 'userstates.note' }));

const hideCustomFields = (values: UdfFieldValueResultData[]): UdfFieldValueResultData[] => values.map((value) => withhold(value, { Value: 'udffieldvalues.value' }));

export const concealUnit = concealRow<UnitResultData>((unit) => ({ ...withhold(unit, { Note: 'unitstates.note' }), ...(unit.UdfValues ? { UdfValues: hideCustomFields(unit.UdfValues) } : null) }));

export const concealUnitInfo = concealRow<UnitInfoResultData>((unit) => ({ ...withhold(unit, { Note: 'unitstates.note' }), UdfValues: hideCustomFields(unit.UdfValues ?? []) }));

export const concealUnitStatus = concealRow<UnitStatusResultData>((status) => withhold(status, { Note: 'unitstates.note' }));

export const concealPerson = concealRow<PersonnelInfoResultData>((person) => ({
  ...withhold(person, { IdentificationNumber: 'departmentmembersensitivedata.identificationnumber' }),
  UdfValues: hideCustomFields(person.UdfValues ?? []),
}));

export const concealStopContact = concealRow<RouteStopContactResultData>((contact) =>
  withhold(contact, {
    FirstName: 'contacts.firstname',
    LastName: 'contacts.lastname',
    Email: 'contacts.email',
    HomePhoneNumber: 'contacts.homephonenumber',
    CellPhoneNumber: 'contacts.cellphonenumber',
    OfficePhoneNumber: 'contacts.officephonenumber',
    LocationGpsCoordinates: 'contacts.locationgpscoordinates',
    EntranceGpsCoordinates: 'contacts.entrancegpscoordinates',
    ExitGpsCoordinates: 'contacts.exitgpscoordinates',
    LocationGeofence: 'contacts.locationgeofence',
    Description: 'contacts.description',
  })
);

/** A call's pin carries its nature in the info window; Core leaves that empty without a grant. */
export const concealMarker = concealRow<MapMakerInfoData>((marker) => ({ ...marker, InfoWindowContent: '' }));
