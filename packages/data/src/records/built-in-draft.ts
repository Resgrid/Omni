import type { RecordParticipantInputData, RecordUnitResponseInputData, RecordValueInput, SaveRecordDraftInput } from '@resgrid/models';

/**
 * The built-in record types a form in the app authors (Core `RmsDefinitionKeys.LockedTypes`). They have no schema on the
 * server and are saved in fixed fields, not Values. Callback is not one of them: Core gives it a schema and takes its Values.
 */
export const BUILT_IN_RECORD_KEYS = ['system.run', 'system.training', 'system.work', 'system.meeting', 'system.coroner', 'system.unit-activity'] as const;

export type BuiltInRecordKey = (typeof BUILT_IN_RECORD_KEYS)[number];

/** The sections a built-in form keeps its values in; a field's key is the name of the server's property. */
export const BUILT_IN_SECTIONS = { details: 'details', participants: 'participants', units: 'units' } as const;

export const builtInRecordKey = (definitionKey: string | null | undefined): BuiltInRecordKey | null => BUILT_IN_RECORD_KEYS.find((key) => key === definitionKey) ?? null;

type Row = ReadonlyMap<string, string>;

/** Each row's texts by field key, in the order the form shows the rows. */
const rowsOf = (values: readonly RecordValueInput[], sectionKey: string): Row[] => {
  const rows = new Map<string, { ordinal: number; cells: Map<string, string> }>();

  for (const value of values) {
    if (value.SectionKey !== sectionKey || !value.Value?.trim()) continue;
    const rowKey = value.RowKey ?? '';
    const row = rows.get(rowKey) ?? { ordinal: value.Ordinal ?? rows.size, cells: new Map<string, string>() };

    row.cells.set(value.FieldKey, value.Value);
    rows.set(rowKey, row);
  }

  return [...rows.values()].sort((a, b) => a.ordinal - b.ordinal).map((row) => row.cells);
};

const idOf = (row: Row, key: string): number | null => {
  const id = Number(row.get(key));

  return Number.isInteger(id) && id > 0 ? id : null;
};

/** Core refuses a save that lists someone twice: a second row for a person only fills in what the first left empty. */
const participantsOf = (rows: Row[]): RecordParticipantInputData[] => {
  const people = new Map<string, RecordParticipantInputData>();

  for (const row of rows) {
    const userId = row.get('UserId');

    if (!userId) continue;
    const known = people.get(userId);
    people.set(userId, { UserId: userId, UnitId: known?.UnitId ?? idOf(row, 'UnitId'), Role: known?.Role ?? row.get('Role') ?? null });
  }

  return [...people.values()];
};

const unitsOf = (rows: Row[]): RecordUnitResponseInputData[] =>
  rows.flatMap((row) => {
    const unitId = idOf(row, 'UnitId');

    if (unitId === null) return [];

    return [
      {
        UnitId: unitId,
        Dispatched: row.get('Dispatched') ?? null,
        Enroute: row.get('Enroute') ?? null,
        OnScene: row.get('OnScene') ?? null,
        Released: row.get('Released') ?? null,
        InQuarters: row.get('InQuarters') ?? null,
      },
    ];
  });

export type BuiltInDraftBody = Pick<SaveRecordDraftInput, 'StartedOn' | 'EndedOn' | 'ExternalId' | 'Details' | 'Participants' | 'Units'>;

/** A built-in form's values as the fixed fields Core saves. A save replaces all of them, so an empty field is sent as null. */
export const builtInDraftBody = (values: readonly RecordValueInput[]): BuiltInDraftBody => {
  const details: Row = rowsOf(values, BUILT_IN_SECTIONS.details)[0] ?? new Map<string, string>();
  const text = (key: string): string | null => details.get(key) ?? null;

  return {
    StartedOn: text('StartedOn'),
    EndedOn: text('EndedOn'),
    ExternalId: text('ExternalId'),
    Details: {
      Narrative: text('Narrative'),
      InitialReport: text('InitialReport'),
      Type: text('Type'),
      Course: text('Course'),
      CourseCode: text('CourseCode'),
      Instructors: text('Instructors'),
      Cause: text('Cause'),
      InvestigatedByUserId: text('InvestigatedByUserId'),
      ContactName: text('ContactName'),
      ContactNumber: text('ContactNumber'),
      OtherPersonnel: text('OtherPersonnel'),
      Location: text('Location'),
      OtherAgencies: text('OtherAgencies'),
      OtherUnits: text('OtherUnits'),
      BodyLocation: text('BodyLocation'),
      PronouncedDeceasedBy: text('PronouncedDeceasedBy'),
      CaseNumber: text('CaseNumber'),
      Destination: text('Destination'),
      Facilitator: text('Facilitator'),
      UnitId: idOf(details, 'UnitId'),
      ActivityOn: text('ActivityOn'),
    },
    Participants: participantsOf(rowsOf(values, BUILT_IN_SECTIONS.participants)),
    Units: unitsOf(rowsOf(values, BUILT_IN_SECTIONS.units)),
  };
};
