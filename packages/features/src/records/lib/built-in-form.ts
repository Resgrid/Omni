import { isRedactedValue, REDACTION_VALUE } from '@resgrid/auth';
import { parseApiUtcDate } from '@resgrid/core/utils/dates';
import { BUILT_IN_SECTIONS, type BuiltInRecordKey } from '@resgrid/data';
import { revealedCallText } from '@resgrid/features/calls';
import {
  type CallSourceData,
  type FieldRecordContextInput,
  type FieldRecordPrefillData,
  type RecordData,
  type RecordDefinitionSchema,
  type RecordFieldSchema,
  type RecordOptionSchema,
  type RecordValueCellData,
  type RecordValueInput,
  type RecordValueRowData,
  type RecordValuesData,
  RmsFieldClassification,
  RmsFieldType,
} from '@resgrid/models';
import { richTextForSave, richTextToPlain } from '@resgrid/ui';

import { cellKey, toValueMap, type ValueMap } from './record-schema';

// The forms of the built-in record types. Core has no schema for them, so the app writes one over the same fixed fields the
// web edits: the form, its rules, unsaved edits and staged drafts then work as for any definition, and the records store
// turns the values into the fixed fields when it sends them (`builtInDraftBody`).

interface FormField {
  key: string;
  labelKey: string;
  type?: RmsFieldType;
  options?: 'people' | 'units';
  maxLength?: number;
  required?: boolean;
  requiredToFinalize?: boolean;
}

const STARTED: FormField = { key: 'StartedOn', labelKey: 'records.details.started', type: RmsFieldType.DateTime };
const ENDED: FormField = { key: 'EndedOn', labelKey: 'records.details.ended', type: RmsFieldType.DateTime };
const LOCATION: FormField = { key: 'Location', labelKey: 'records.details.location' };
const OTHER_PERSONNEL: FormField = { key: 'OtherPersonnel', labelKey: 'records.details.other_personnel' };
const NARRATIVE: FormField = { key: 'Narrative', labelKey: 'records.details.narrative', type: RmsFieldType.LongText, requiredToFinalize: true };

/** Each type's own fields, in the web form's order. */
const FORM_FIELDS: Record<BuiltInRecordKey, readonly FormField[]> = {
  'system.run': [
    STARTED,
    ENDED,
    { key: 'InitialReport', labelKey: 'records.details.initial_report', type: RmsFieldType.LongText },
    { key: 'Cause', labelKey: 'records.details.cause' },
    { key: 'InvestigatedByUserId', labelKey: 'records.details.investigator', type: RmsFieldType.SingleSelect, options: 'people' },
    { key: 'OtherAgencies', labelKey: 'records.details.other_agencies' },
    { key: 'OtherUnits', labelKey: 'records.details.other_units' },
    OTHER_PERSONNEL,
    LOCATION,
    NARRATIVE,
  ],
  'system.training': [
    STARTED,
    ENDED,
    { key: 'Course', labelKey: 'records.details.course', maxLength: 400 },
    { key: 'CourseCode', labelKey: 'records.details.course_code', maxLength: 100 },
    { key: 'Instructors', labelKey: 'records.details.instructors' },
    OTHER_PERSONNEL,
    LOCATION,
    NARRATIVE,
  ],
  'system.work': [STARTED, ENDED, OTHER_PERSONNEL, LOCATION, NARRATIVE],
  'system.meeting': [
    STARTED,
    ENDED,
    { key: 'Type', labelKey: 'records.details.meeting_type', maxLength: 200 },
    { key: 'Facilitator', labelKey: 'records.details.facilitator', maxLength: 400 },
    LOCATION,
    OTHER_PERSONNEL,
    NARRATIVE,
  ],
  'system.coroner': [
    STARTED,
    ENDED,
    { key: 'CaseNumber', labelKey: 'records.details.case_number' },
    { key: 'PronouncedDeceasedBy', labelKey: 'records.details.pronounced_deceased_by' },
    { key: 'BodyLocation', labelKey: 'records.details.body_location' },
    { key: 'Destination', labelKey: 'records.details.destination' },
    { key: 'ContactName', labelKey: 'records.details.contact_name' },
    { key: 'ContactNumber', labelKey: 'records.details.contact_number' },
    OTHER_PERSONNEL,
    NARRATIVE,
  ],
  'system.unit-activity': [
    { key: 'UnitId', labelKey: 'records.unit_code', type: RmsFieldType.SingleSelect, options: 'units', required: true },
    { key: 'ActivityOn', labelKey: 'records.details.activity_time', type: RmsFieldType.DateTime, requiredToFinalize: true },
    LOCATION,
    NARRATIVE,
  ],
};

const PARTICIPANT_FIELDS: readonly FormField[] = [
  { key: 'UserId', labelKey: 'records.details.participant', type: RmsFieldType.SingleSelect, options: 'people', required: true },
  { key: 'Role', labelKey: 'records.details.role', maxLength: 100 },
  { key: 'UnitId', labelKey: 'records.unit_code', type: RmsFieldType.SingleSelect, options: 'units' },
];

const UNIT_FIELDS: readonly FormField[] = [
  { key: 'UnitId', labelKey: 'records.unit_code', type: RmsFieldType.SingleSelect, options: 'units', required: true },
  { key: 'Dispatched', labelKey: 'records.details.dispatched', type: RmsFieldType.DateTime },
  { key: 'Enroute', labelKey: 'records.details.enroute', type: RmsFieldType.DateTime },
  { key: 'OnScene', labelKey: 'records.details.on_scene', type: RmsFieldType.DateTime },
  { key: 'Released', labelKey: 'records.details.released', type: RmsFieldType.DateTime },
  { key: 'InQuarters', labelKey: 'records.details.in_quarters', type: RmsFieldType.DateTime },
];

export interface BuiltInFormLabels {
  t: (key: string) => string;
  /** The department's word for the type, heading its own fields. */
  title: string;
  unitsTitle: string;
  people: RecordOptionSchema[];
  units: RecordOptionSchema[];
}

/** The form of a built-in type. Unit Activity is about one unit, so it lists neither people nor other units (as in Core). */
export const builtInSchema = (key: BuiltInRecordKey, { t, title, unitsTitle, people, units }: BuiltInFormLabels): RecordDefinitionSchema => {
  const choices = { people, units };

  const fields = (list: readonly FormField[]): RecordFieldSchema[] =>
    list.map((field) => ({
      Key: field.key,
      Label: t(field.labelKey),
      Type: field.type ?? RmsFieldType.ShortText,
      Classification: RmsFieldClassification.Standard,
      Required: field.required === true,
      RequiredToFinalize: field.requiredToFinalize === true,
      MaxLength: field.maxLength ?? null,
      Options: field.options ? choices[field.options] : null,
    }));

  const own = { Key: BUILT_IN_SECTIONS.details, Label: title, Fields: fields(FORM_FIELDS[key]) };

  if (key === 'system.unit-activity') return { Sections: [own] };

  return {
    Sections: [
      own,
      { Key: BUILT_IN_SECTIONS.participants, Label: t('records.details.participants'), Repeating: true, Fields: fields(PARTICIPANT_FIELDS) },
      { Key: BUILT_IN_SECTIONS.units, Label: unitsTitle, Repeating: true, Fields: fields(UNIT_FIELDS) },
    ],
  };
};

type Cell = string | number | null | undefined;

const cells = (texts: Record<string, Cell>): RecordValueCellData[] =>
  Object.entries(texts).flatMap(([FieldKey, value]) => (value === null || value === undefined || value === '' ? [] : [{ FieldKey, Value: String(value) }]));

/** A server time as the UTC instant the date field edits (some arrive without "Z"). */
const instant = (value: string | null | undefined): string | null => parseApiUtcDate(value)?.toISOString() ?? null;

const NARRATIVE_CELL = cellKey(BUILT_IN_SECTIONS.details, NARRATIVE.key);

/**
 * A built-in record's fixed fields as form values. Every field is carried, also the ones its form does not show: a save
 * replaces them all, so one left out would be erased. Withheld fields are marked, never shown.
 */
export const builtInRecordValues = (record: RecordData): RecordValuesData => {
  const { CallNumber: _number, CallName: _name, CallType: _type, CallPriority: _priority, CallLoggedOn: _logged, CallAddress: _address, CallNature: _nature, ...own } = record.Details ?? {};

  const details = cells({
    ...own,
    Narrative: richTextToPlain(own.Narrative ?? ''),
    ActivityOn: instant(own.ActivityOn),
    StartedOn: instant(record.StartedOn),
    EndedOn: instant(record.EndedOn),
    ExternalId: record.ExternalId,
  });

  const withheld = (record.WithheldFields ?? []).map((FieldKey) => ({ FieldKey, Withheld: true }));

  const participants = (record.Participants ?? []).map((person, Ordinal): RecordValueRowData => ({
    RowKey: `person-${Ordinal}`,
    Ordinal,
    Cells: cells({ UserId: person.UserId, Role: person.Role, UnitId: person.UnitId }),
  }));

  const units = (record.Units ?? []).map((unit, Ordinal): RecordValueRowData => ({
    RowKey: `unit-${Ordinal}`,
    Ordinal,
    Cells: cells({
      UnitId: unit.UnitId,
      Dispatched: instant(unit.Dispatched),
      Enroute: instant(unit.Enroute),
      OnScene: instant(unit.OnScene),
      Released: instant(unit.Released),
      InQuarters: instant(unit.InQuarters),
    }),
  }));

  return {
    Sections: [
      { SectionKey: BUILT_IN_SECTIONS.details, Rows: [{ Ordinal: 0, Cells: [...details, ...withheld] }] },
      { SectionKey: BUILT_IN_SECTIONS.participants, Rows: participants },
      { SectionKey: BUILT_IN_SECTIONS.units, Rows: units },
    ],
  };
};

/** What the server holds that the form cannot give back as it was: protected values it withheld, and the narrative's formatting. */
export interface BuiltInStored {
  redacted: RecordValueInput[];
  narrative: string | null;
}

export const builtInStoredOf = (record: RecordData): BuiltInStored => ({
  redacted: Object.entries(record.Details ?? {}).flatMap(([FieldKey, value]) =>
    value === REDACTION_VALUE && !FieldKey.startsWith('Call') ? [{ SectionKey: BUILT_IN_SECTIONS.details, FieldKey, RowKey: null, Value: REDACTION_VALUE }] : []
  ),
  narrative: record.Details?.Narrative ?? null,
});

/** The same for a draft staged on this device, whose values are already as they are sent. */
export const builtInStoredOfDraft = (values: readonly RecordValueInput[]): BuiltInStored => ({
  redacted: values.filter((value) => isRedactedValue(value.Value)),
  narrative: values.find((value) => cellKey(value.SectionKey, value.FieldKey, value.RowKey) === NARRATIVE_CELL)?.Value ?? null,
});

/** A staged draft's values for the form: no redaction sentinel, and the narrative as plain text. */
export const builtInDraftValues = (values: ValueMap): ValueMap =>
  Object.fromEntries(
    Object.entries(values).flatMap(([key, value]): [string, RecordValueInput][] => {
      if (isRedactedValue(value.Value)) return [];

      return [[key, key === NARRATIVE_CELL ? { ...value, Value: richTextToPlain(value.Value ?? '') } : value]];
    })
  );

export const redactedKeys = (stored: BuiltInStored): Set<string> => new Set(stored.redacted.map((value) => cellKey(value.SectionKey, value.FieldKey, value.RowKey)));

/**
 * The values to send. Unlike typed values, a fixed field left out of a save is cleared, so each protected value the server
 * withheld goes back as its sentinel, for which Core keeps the stored one. An unchanged narrative keeps its formatting.
 */
export const builtInValuesToSend = (values: RecordValueInput[], stored: BuiltInStored): RecordValueInput[] => {
  const concealed = redactedKeys(stored);
  const keyOf = (value: RecordValueInput) => cellKey(value.SectionKey, value.FieldKey, value.RowKey);

  return [
    ...values.flatMap((value) => {
      const key = keyOf(value);

      if (concealed.has(key)) return [];

      return [key === NARRATIVE_CELL ? { ...value, Value: richTextForSave(value.Value ?? '', stored.narrative) } : value];
    }),
    ...stored.redacted,
  ];
};

/** The types about a call. A meeting or training started while a call is active is not a record of that call. */
export const isBuiltInCallRecord = (key: BuiltInRecordKey): boolean => key === 'system.run' || key === 'system.coroner';

export interface BuiltInPrefillInput {
  key: BuiltInRecordKey;
  context: FieldRecordContextInput;
  prefill: FieldRecordPrefillData | null;
  /** The call's times, units and people; null without a call or when they could not be read. */
  sources: CallSourceData | null;
  now: Date;
}

/**
 * What a new built-in record starts with. A Run on a call takes the call's times, units and people (the rule of Core's
 * `AddLockedCallPrefillAsync`); any other record starts with its author, and with the unit it is started from.
 */
export const builtInPrefill = ({ key, context, prefill, sources, now }: BuiltInPrefillInput): ValueMap => {
  const unitId = prefill?.UnitId ?? context.UnitId ?? null;

  if (key === 'system.unit-activity') {
    return toValueMap(builtInRecordValues({ RecordId: '', DefinitionVersion: 1, State: 0, RowVersion: 0, Details: { UnitId: unitId, ActivityOn: now.toISOString() } }));
  }

  const call = key === 'system.run' ? sources : null;
  const engaged = (call?.Personnel ?? []).filter((person) => person.Engaged);
  const suggested = (prefill?.SuggestedParticipantUserIds ?? []).filter((userId) => !engaged.some((person) => person.UserId.toLowerCase() === userId.toLowerCase()));
  const responding = (call?.Units ?? []).filter((unit) => unit.WasDispatched || unit.AssignedByCommand || !!unit.EnrouteOn || !!unit.OnSceneOn);
  const suggestedUnits = [...(prefill?.SuggestedUnitIds ?? []), ...(unitId ? [unitId] : [])].filter((id, index, ids) => ids.indexOf(id) === index && !responding.some((unit) => unit.UnitId === id));

  return toValueMap(
    builtInRecordValues({
      RecordId: '',
      DefinitionVersion: 1,
      State: 0,
      RowVersion: 0,
      StartedOn: call?.LoggedOn,
      EndedOn: call?.ClosedOn,
      Details: { Location: call ? revealedCallText(call, 'Address') : null, InitialReport: call ? richTextToPlain(revealedCallText(call, 'Nature') ?? '') : null },
      Participants: [...engaged.map((person) => ({ UserId: person.UserId, UnitId: person.UnitId, Role: person.Role })), ...suggested.map((UserId) => ({ UserId }))],
      Units: [
        ...responding.map((unit) => ({ UnitId: unit.UnitId, Dispatched: unit.DispatchedOn, Enroute: unit.EnrouteOn, OnScene: unit.OnSceneOn, Released: unit.ClearedOn, InQuarters: unit.InServiceOn })),
        ...suggestedUnits.map((UnitId) => ({ UnitId })),
      ],
    })
  );
};
