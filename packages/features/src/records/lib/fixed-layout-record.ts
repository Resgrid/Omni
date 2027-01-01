import { isRedactedValue } from '@resgrid/auth';
import type { RecordData, RecordDetailsData } from '@resgrid/models';

import { SYSTEM_DEFINITION_PREFIX } from './definition-name';

// The built-in types (Run, Training, Work, Meeting, Coroner, Unit Activity) are not schema-driven: Core has no definition
// version for them and sends their content in Details, Participants and Units with no Values. Callback is the exception:
// Core gives it a schema and Values, so it goes through the form like a department definition.

/** True when the record's content is in its fixed fields, so there is no schema to load or form to draw. */
export const isFixedLayoutRecord = (record: Pick<RecordData, 'DefinitionKey' | 'Values'>): boolean => record.DefinitionKey?.startsWith(SYSTEM_DEFINITION_PREFIX) === true && !record.Values;

type FixedFieldKey = Exclude<keyof RecordDetailsData, 'UnitId' | 'ActivityOn' | 'CallPriority' | 'CallLoggedOn' | 'InvestigatedByUserId'>;

export interface FixedField {
  key: FixedFieldKey;
  labelKey: string;
}

/** The linked call as it was when the record was written. */
export const CALL_FIELDS: readonly FixedField[] = [
  { key: 'CallNumber', labelKey: 'calls.call_number' },
  { key: 'CallName', labelKey: 'calls.name' },
  { key: 'CallType', labelKey: 'calls.type' },
  { key: 'CallAddress', labelKey: 'calls.address' },
  { key: 'CallNature', labelKey: 'calls.nature' },
];

/** Every type's own fields in the web's order; a type leaves the ones it does not use empty, and empty rows are not drawn. */
export const DETAIL_FIELDS: readonly FixedField[] = [
  { key: 'Course', labelKey: 'records.details.course' },
  { key: 'CourseCode', labelKey: 'records.details.course_code' },
  { key: 'Instructors', labelKey: 'records.details.instructors' },
  { key: 'Type', labelKey: 'records.details.meeting_type' },
  { key: 'Facilitator', labelKey: 'records.details.facilitator' },
  { key: 'InitialReport', labelKey: 'records.details.initial_report' },
  { key: 'Cause', labelKey: 'records.details.cause' },
  { key: 'OtherAgencies', labelKey: 'records.details.other_agencies' },
  { key: 'OtherUnits', labelKey: 'records.details.other_units' },
  { key: 'CaseNumber', labelKey: 'records.details.case_number' },
  { key: 'PronouncedDeceasedBy', labelKey: 'records.details.pronounced_deceased_by' },
  { key: 'BodyLocation', labelKey: 'records.details.body_location' },
  { key: 'Location', labelKey: 'records.details.location' },
  { key: 'Destination', labelKey: 'records.details.destination' },
  { key: 'OtherPersonnel', labelKey: 'records.details.other_personnel' },
  { key: 'ContactName', labelKey: 'records.details.contact_name' },
  { key: 'ContactNumber', labelKey: 'records.details.contact_number' },
  { key: 'Narrative', labelKey: 'records.details.narrative' },
];

export interface FixedValue extends FixedField {
  /** Null when withheld; never the server's sentinel. */
  value: string | null;
}

/** The fields that hold something, or whose value the server withheld (protected data, or a restricted section). */
export const fixedValues = (record: Pick<RecordData, 'Details' | 'WithheldFields'>, fields: readonly FixedField[]): FixedValue[] =>
  fields.flatMap((field): FixedValue[] => {
    const value = record.Details?.[field.key];

    if (isRedactedValue(value) || record.WithheldFields?.includes(field.key)) return [{ ...field, value: null }];

    return value?.trim() ? [{ ...field, value }] : [];
  });
