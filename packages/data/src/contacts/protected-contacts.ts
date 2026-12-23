import type { ContactFileResultData, ContactHazardData, ContactNoteResultData, ContactPreplanData, ContactResultData } from '@resgrid/models';

import { concealRow, withhold } from '../core/protected-rows';

// What Core withholds from a contact without a grant (`ProtectedReadService`, contacts catalogue). The company name, the
// addresses and the social links are operational data and stay.

const NAME = 'contactattachments.name';

export const hideContactFile = (file: ContactFileResultData): ContactFileResultData => withhold(file, { Name: NAME, FileName: 'contactattachments.filename' });

export const hideContactNote = (note: ContactNoteResultData): ContactNoteResultData => withhold(note, { Note: 'contactnotes.note' });

export const hideHazard = (hazard: ContactHazardData): ContactHazardData =>
  withhold(hazard, {
    Title: 'contactpreplanhazards.title',
    Description: 'contactpreplanhazards.description',
    LocationDescription: 'contactpreplanhazards.locationdescription',
    GpsCoordinates: 'contactpreplanhazards.gpscoordinates',
  });

export const hidePreplan = (preplan: ContactPreplanData): ContactPreplanData => ({
  ...withhold(preplan, {
    OccupancyNotes: 'contactpreplans.occupancynotes',
    OccupancyHours: 'contactpreplans.occupancyhours',
    OccupantsNeedingAssistanceNotes: 'contactpreplans.occupantsneedingassistancenotes',
    GasShutoffLocation: 'contactpreplans.gasshutofflocation',
    ElectricShutoffLocation: 'contactpreplans.electricshutofflocation',
    WaterShutoffLocation: 'contactpreplans.watershutofflocation',
    UtilityNotes: 'contactpreplans.utilitynotes',
    KnoxBoxLocation: 'contactpreplans.knoxboxlocation',
    GateCode: 'contactpreplans.gatecode',
    AlarmPanelLocation: 'contactpreplans.alarmpanellocation',
    AlarmCompany: 'contactpreplans.alarmcompany',
    AlarmCompanyPhone: 'contactpreplans.alarmcompanyphone',
    AccessNotes: 'contactpreplans.accessnotes',
    NearestHydrantLocation: 'contactpreplans.nearesthydrantlocation',
    WaterSupplyNotes: 'contactpreplans.watersupplynotes',
    EmergencyContactName: 'contactpreplans.emergencycontactname',
    EmergencyContactPhone: 'contactpreplans.emergencycontactphone',
    SecondaryContactName: 'contactpreplans.secondarycontactname',
    SecondaryContactPhone: 'contactpreplans.secondarycontactphone',
    GeneralHazardNotes: 'contactpreplans.generalhazardnotes',
    TacticalSummary: 'contactpreplans.tacticalsummary',
  }),
  Hazards: (preplan.Hazards ?? []).map(hideHazard),
});

const hideContact = (contact: ContactResultData): ContactResultData => ({
  ...withhold(contact, {
    FirstName: 'contacts.firstname',
    MiddleName: 'contacts.middlename',
    LastName: 'contacts.lastname',
    OtherName: 'contacts.othername',
    Email: 'contacts.email',
    CountryIssuedIdNumber: 'contacts.countryissuedidnumber',
    CountryIdName: 'contacts.countryidname',
    StateIdNumber: 'contacts.stateidnumber',
    StateIdName: 'contacts.stateidname',
    StateIdCountryName: 'contacts.stateidcountryname',
    HomePhoneNumber: 'contacts.homephonenumber',
    CellPhoneNumber: 'contacts.cellphonenumber',
    FaxPhoneNumber: 'contacts.faxphonenumber',
    OfficePhoneNumber: 'contacts.officephonenumber',
    Description: 'contacts.description',
    OtherInfo: 'contacts.otherinfo',
    LocationGpsCoordinates: 'contacts.locationgpscoordinates',
    EntranceGpsCoordinates: 'contacts.entrancegpscoordinates',
    ExitGpsCoordinates: 'contacts.exitgpscoordinates',
    LocationGeofence: 'contacts.locationgeofence',
  }),
  CustomFields: contact.CustomFields?.map((field) => withhold(field, { Value: 'udffieldvalues.value', DisplayValue: 'udffieldvalues.value' })),
  UdfValues: contact.UdfValues?.map((field) => withhold(field, { Value: 'udffieldvalues.value' })),
});

export const concealContact = concealRow(hideContact);
export const concealContactNote = concealRow(hideContactNote);
export const concealPreplan = concealRow(hidePreplan);
export const concealHazard = concealRow(hideHazard);
export const concealContactFile = concealRow(hideContactFile);
