import { REDACTION_VALUE } from '@resgrid/auth';
import { normalizeDecimalText } from '@resgrid/core/utils/decimal-text';
import {
  type FieldRecordCatalogEntry,
  type RecordConditionSchema,
  type RecordDefinitionSchema,
  type RecordFieldSchema,
  type RecordOptionSchema,
  type RecordSectionSchema,
  type RecordValueCellData,
  type RecordValueInput,
  type RecordValuesData,
  RmsFieldClassification,
  RmsFieldType,
  RmsRuleEffect,
  RmsRuleOperator,
} from '@resgrid/models';

// Client-side schema helpers for the Field Records renderer (RMS plan RMS-1D; identical in the four legacy field apps).
// Rule evaluation must give the same answer as RecordTypedValuesService.EvaluateRules on the server: a rule inside a
// repeating section evaluates per row against that row's own cells, and the server revalidates everything on save.
// This is presentation, never authorization.

/** The controls this renderer can draw. A definition naming anything else fails closed. */
export const SUPPORTED_FIELD_TYPES: ReadonlySet<RmsFieldType> = new Set([
  RmsFieldType.ShortText,
  RmsFieldType.LongText,
  RmsFieldType.Integer,
  RmsFieldType.Decimal,
  RmsFieldType.Boolean,
  RmsFieldType.Date,
  RmsFieldType.DateTime,
  RmsFieldType.Duration,
  RmsFieldType.SingleSelect,
  RmsFieldType.MultiSelect,
  RmsFieldType.Address,
  RmsFieldType.Person,
  RmsFieldType.Unit,
  RmsFieldType.Group,
  RmsFieldType.Contact,
  RmsFieldType.Signature,
  RmsFieldType.ExternalReference,
  RmsFieldType.Currency,
  RmsFieldType.Quantity,
  RmsFieldType.CountrySubdivision,
  RmsFieldType.CallReference,
  RmsFieldType.Attachment,
  RmsFieldType.ActivityDigest,
]);

/** Computed by the server and refused when posted (`computed_field`): shown read-only, never validated or sent. */
const isComputedField = (field: RecordFieldSchema): boolean => field.Type === RmsFieldType.ActivityDigest;

export const isSupportedField = (field: RecordFieldSchema): boolean => SUPPORTED_FIELD_TYPES.has(field.Type);

/** Field keys the renderer cannot draw; a definition with any is refused for authoring. */
export const unsupportedFieldKeys = (schema: RecordDefinitionSchema | null | undefined): string[] =>
  (schema?.Sections ?? []).flatMap((section) => (section.Fields ?? []).filter((field) => !isSupportedField(field)).map((field) => field.Key));

/** A value keyed by section, field and (for repeating sections) row. */
export type ValueMap = Record<string, RecordValueInput>;

export const cellKey = (sectionKey: string, fieldKey: string, rowKey?: string | null): string => `${sectionKey}::${rowKey ?? ''}::${fieldKey}`;

/** A cell the server withheld (ADP sealed or Restricted without the right): shown as protected, never posted back. */
export const isWithheldCell = (cell: Pick<RecordValueCellData, 'Withheld' | 'IsWithheld' | 'Value'>): boolean => cell.Withheld === true || cell.IsWithheld === true || cell.Value === REDACTION_VALUE;

type RecordCells = RecordValuesData | RecordValueCellData[] | null | undefined;

function recordCells(data: RecordCells): RecordValueCellData[] {
  if (Array.isArray(data)) return data;

  if (!data?.Sections) return data?.Cells ?? [];

  return data.Sections.flatMap((section) => (section.Rows ?? []).flatMap((row) => (row.Cells ?? []).map((cell) => ({ ...cell, SectionKey: section.SectionKey, RowKey: row.RowKey, Ordinal: row.Ordinal }))));
}

const withheldFields = (data: RecordCells): Set<string> => new Set(Array.isArray(data) ? [] : (data?.WithheldFieldKeys ?? []));

export const toValueMap = (data: RecordCells): ValueMap => {
  const map: ValueMap = {};
  const withheld = withheldFields(data);

  for (const cell of recordCells(data)) {
    if (!cell?.FieldKey || !cell?.SectionKey || isWithheldCell(cell) || withheld.has(cell.FieldKey)) continue;
    map[cellKey(cell.SectionKey, cell.FieldKey, cell.RowKey)] = {
      SectionKey: cell.SectionKey,
      FieldKey: cell.FieldKey,
      RowKey: cell.RowKey ?? null,
      Ordinal: cell.Ordinal ?? 0,
      Value: cell.Value ?? null,
      Values: cell.Values ?? null,
      ReferenceType: cell.ReferenceType ?? null,
      ReferenceId: cell.ReferenceId ?? null,
      UnitCode: cell.UnitCode ?? null,
      CurrencyCode: cell.CurrencyCode ?? null,
      OffsetMinutes: cell.OffsetMinutes ?? null,
    };
  }

  return map;
};

/** Fields whose value is the id of something in the department: people read its name, never the id. */
export const REFERENCE_FIELD_TYPES = [RmsFieldType.Person, RmsFieldType.Unit, RmsFieldType.Group, RmsFieldType.Contact, RmsFieldType.CallReference] as const;

export type ReferenceFieldType = (typeof REFERENCE_FIELD_TYPES)[number];

/** The names the server recorded for the references of a record, by cell: who or what each id was when it was written. */
export const recordedReferences = (data: RecordCells): Map<string, RecordOptionSchema> => {
  const withheld = withheldFields(data);

  return new Map(
    recordCells(data).flatMap((cell): [string, RecordOptionSchema][] => {
      const isReadable = cell.SectionKey && cell.ReferenceId && cell.Display && cell.Display !== REDACTION_VALUE && cell.Display !== cell.ReferenceId;

      if (!isReadable || isWithheldCell(cell) || withheld.has(cell.FieldKey)) return [];

      return [[cellKey(cell.SectionKey ?? '', cell.FieldKey, cell.RowKey), { Key: cell.ReferenceId ?? '', Label: cell.Display ?? '' }]];
    })
  );
};

/**
 * Cell keys the server withheld. Core carries a sealed row forward when nothing is posted for it ("a sealed row the
 * editor could not reveal posts nothing back"), so these cells are rendered disabled and left out of every save —
 * posting the sentinel would overwrite the protected value with the word "REDACTED".
 */
export const withheldCellKeys = (data: RecordCells): Set<string> => {
  const keys = new Set<string>();
  const withheld = withheldFields(data);

  for (const cell of recordCells(data)) {
    if (cell?.FieldKey && cell.SectionKey && (isWithheldCell(cell) || withheld.has(cell.FieldKey))) {
      keys.add(cellKey(cell.SectionKey, cell.FieldKey, cell.RowKey));
    }
  }

  return keys;
};

export const isBlank = (value: RecordValueInput | undefined | null): boolean => {
  if (!value) return true;

  if (value.Values && value.Values.length > 0) return false;

  if (value.ReferenceId && value.ReferenceId.length > 0) return false;

  return value.Value === null || value.Value === undefined || value.Value.trim().length === 0;
};

const NUMERIC_TYPES: ReadonlySet<RmsFieldType> = new Set([RmsFieldType.Integer, RmsFieldType.Decimal, RmsFieldType.Currency, RmsFieldType.Quantity]);

const typedNumber = (field: Pick<RecordFieldSchema, 'Min' | 'Max'>, text: string | null | undefined): string | null => {
  // Both bounds known: a comma in a field that cannot reach a thousand is a decimal comma.
  const isBounded = field.Min !== null && field.Min !== undefined && field.Max !== null && field.Max !== undefined;
  const largest = isBounded ? Math.max(Math.abs(field.Min ?? 0), Math.abs(field.Max ?? 0)) : undefined;

  return normalizeDecimalText(text, { largest });
};

/**
 * The values with every number written the way the server reads it: Core parses with the invariant culture, where the comma
 * of "12,5" is a thousands separator and stores 125. Text that is not a number stays as typed, for `validate` to report.
 */
export const withServerNumbers = (schema: RecordDefinitionSchema | null | undefined, values: ValueMap): ValueMap => {
  const numericFields = new Map((schema?.Sections ?? []).flatMap((section) => (section.Fields ?? []).filter((field) => NUMERIC_TYPES.has(field.Type)).map((field) => [cellKey(section.Key, field.Key), field] as const)));

  if (numericFields.size === 0) return values;

  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => {
      const field = numericFields.get(cellKey(value.SectionKey ?? '', value.FieldKey));
      const text = field ? typedNumber(field, value.Value) : null;

      return [key, text === null ? value : { ...value, Value: text }];
    })
  );
};

/** The values to post: numbers as the server reads them, blanks dropped, and never a computed or withheld cell or the redaction sentinel. */
export const toValueList = (schema: RecordDefinitionSchema | null | undefined, values: ValueMap, withheld: ReadonlySet<string> = new Set()): RecordValueInput[] => {
  const computed = new Set((schema?.Sections ?? []).flatMap((section) => (section.Fields ?? []).filter(isComputedField).map((field) => cellKey(section.Key, field.Key))));

  return Object.entries(withServerNumbers(schema, values))
    .filter(([key, value]) => !withheld.has(key) && !computed.has(cellKey(value.SectionKey ?? '', value.FieldKey)) && value.Value !== REDACTION_VALUE && !isBlank(value))
    .map(([, value]) => value);
};

const sameCell = (a: RecordValueInput | undefined, b: RecordValueInput | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Unsaved edits carried onto a re-read of the record: `base` is what the edits started from, `edited` what the form holds.
 * Changed and added cells win, removed cells stay removed, and every other cell takes the server's fresh answer, so a value
 * the server now withholds leaves the form.
 */
export const mergeEdits = (base: ValueMap, edited: ValueMap, fresh: ValueMap): ValueMap => {
  const kept = Object.entries(fresh).filter(([key]) => !(key in base) || key in edited);
  const changed = Object.entries(edited).filter(([key, value]) => !sameCell(base[key], value));

  return Object.fromEntries([...kept, ...changed]);
};

/** Row keys present for a repeating section, in stored order. */
export const rowKeysFor = (values: ValueMap, sectionKey: string): string[] => {
  const seen = new Map<string, number>();

  for (const value of Object.values(values)) {
    if (value.SectionKey !== sectionKey || !value.RowKey) continue;

    if (!seen.has(value.RowKey)) seen.set(value.RowKey, value.Ordinal ?? seen.size);
  }

  return [...seen.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([key]) => key);
};

const scalarText = (value: RecordValueInput | undefined): string => {
  if (!value) return '';

  if (value.Values && value.Values.length > 0) return value.Values.join(',');

  return value.ReferenceId ?? value.Value ?? '';
};

const resolve = (values: ValueMap, schema: RecordDefinitionSchema, fieldKey: string, sectionKey: string, rowKey?: string | null): RecordValueInput | undefined => {
  // Inside a repeating row the row's own cell wins; otherwise fall back to the scalar value anywhere in the schema,
  // matching the server's Evaluate(condition, schema, values, depth, row).
  if (rowKey) {
    const own = values[cellKey(sectionKey, fieldKey, rowKey)];

    if (own) return own;
  }

  for (const section of schema.Sections ?? []) {
    if (section.Repeating) continue;
    const candidate = values[cellKey(section.Key, fieldKey, null)];

    if (candidate) return candidate;
  }

  return undefined;
};

const MAX_RULE_DEPTH = 5;

const sameText = (a: string, b: string): boolean => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;

export const evaluateCondition = (condition: RecordConditionSchema | null | undefined, schema: RecordDefinitionSchema, values: ValueMap, sectionKey: string, rowKey?: string | null, depth = 0): boolean => {
  if (!condition || depth > MAX_RULE_DEPTH) return true;

  if (condition.Operator === RmsRuleOperator.And || condition.Operator === RmsRuleOperator.Or) {
    const children = condition.Conditions ?? [];

    if (children.length === 0) return true;

    return condition.Operator === RmsRuleOperator.And
      ? children.every((child) => evaluateCondition(child, schema, values, sectionKey, rowKey, depth + 1))
      : children.some((child) => evaluateCondition(child, schema, values, sectionKey, rowKey, depth + 1));
  }

  if (!condition.FieldKey) return true;

  const value = resolve(values, schema, condition.FieldKey, sectionKey, rowKey);
  const text = scalarText(value);
  const blank = isBlank(value);

  switch (condition.Operator) {
    case RmsRuleOperator.Equals:
      return sameText(text, condition.Value ?? '');
    case RmsRuleOperator.NotEquals:
      return !sameText(text, condition.Value ?? '');
    case RmsRuleOperator.InSet:
      return (condition.Values ?? []).some((candidate) => sameText(candidate, text));
    case RmsRuleOperator.NotInSet:
      return !(condition.Values ?? []).some((candidate) => sameText(candidate, text));
    case RmsRuleOperator.IsEmpty:
      return blank;
    case RmsRuleOperator.IsNotEmpty:
      return !blank;
    case RmsRuleOperator.InRange: {
      const numeric = Number.parseFloat(text);

      if (Number.isNaN(numeric)) return false;

      if (condition.Min !== null && condition.Min !== undefined && numeric < condition.Min) return false;

      if (condition.Max !== null && condition.Max !== undefined && numeric > condition.Max) return false;

      return true;
    }

    default:
      return true;
  }
};

export interface RuleState {
  hiddenFieldKeys: Set<string>;
  requiredFieldKeys: Set<string>;
  hiddenSectionKeys: Set<string>;
}

const evaluateFieldRules = (field: RecordFieldSchema, schema: RecordDefinitionSchema, values: ValueMap, sectionKey: string, rowKey: string | null, state: RuleState): void => {
  for (const rule of field.Rules ?? []) {
    const met = evaluateCondition(rule.Condition, schema, values, sectionKey, rowKey);
    const key = cellKey(sectionKey, field.Key, rowKey);

    if (rule.Effect === RmsRuleEffect.Show && !met) state.hiddenFieldKeys.add(key);

    if (rule.Effect === RmsRuleEffect.Require && met) state.requiredFieldKeys.add(key);
  }
};

/** Which fields are shown and which are required right now. Repeating sections evaluate per row, as the server does. */
export const evaluateRules = (schema: RecordDefinitionSchema | null | undefined, typed: ValueMap): RuleState => {
  const state: RuleState = { hiddenFieldKeys: new Set(), requiredFieldKeys: new Set(), hiddenSectionKeys: new Set() };

  if (!schema) return state;
  // A rule compares the number the server will get, not its decimal comma.
  const values = withServerNumbers(schema, typed);

  for (const section of schema.Sections ?? []) {
    for (const rule of section.Rules ?? []) {
      if (rule.Effect === RmsRuleEffect.Show && !evaluateCondition(rule.Condition, schema, values, section.Key, null)) state.hiddenSectionKeys.add(section.Key);
    }

    if (state.hiddenSectionKeys.has(section.Key)) continue;

    if (section.Repeating) {
      for (const rowKey of rowKeysFor(values, section.Key)) {
        for (const field of section.Fields ?? []) evaluateFieldRules(field, schema, values, section.Key, rowKey, state);
      }

      continue;
    }

    for (const field of section.Fields ?? []) evaluateFieldRules(field, schema, values, section.Key, null, state);
  }

  return state;
};

export const isFieldHidden = (state: RuleState, sectionKey: string, fieldKey: string, rowKey?: string | null): boolean => state.hiddenFieldKeys.has(cellKey(sectionKey, fieldKey, rowKey ?? null));

export const isFieldRequired = (state: RuleState, field: RecordFieldSchema, sectionKey: string, rowKey?: string | null, forFinalize = false): boolean => {
  if (field.Required) return true;

  if (forFinalize && field.RequiredToFinalize) return true;

  return state.requiredFieldKeys.has(cellKey(sectionKey, field.Key, rowKey ?? null));
};

export interface ValidationIssue {
  sectionKey: string;
  fieldKey: string;
  rowKey: string | null;
  label: string;
  code: ValidationCode;
}

export type ValidationCode = 'required' | 'number' | 'range' | 'length';

/**
 * Local validation for immediate feedback; the server validates again and its answer wins. A withheld cell is never
 * reported as missing: its value exists on the server, the editor just cannot see it.
 */
export const validate = (schema: RecordDefinitionSchema | null | undefined, values: ValueMap, forFinalize: boolean, withheld: ReadonlySet<string> = new Set()): ValidationIssue[] => {
  const issues: ValidationIssue[] = [];

  if (!schema) return issues;
  const state = evaluateRules(schema, values);

  const checkField = (section: RecordSectionSchema, field: RecordFieldSchema, rowKey: string | null): void => {
    const key = cellKey(section.Key, field.Key, rowKey);

    if (isComputedField(field) || isFieldHidden(state, section.Key, field.Key, rowKey) || withheld.has(key)) return;
    const value = values[key];

    if (isBlank(value)) {
      if (isFieldRequired(state, field, section.Key, rowKey, forFinalize)) issues.push({ sectionKey: section.Key, fieldKey: field.Key, rowKey, label: field.Label, code: 'required' });

      return;
    }

    if (NUMERIC_TYPES.has(field.Type)) {
      const text = typedNumber(field, value?.Value);
      const numeric = Number(text);

      if (text === null || (field.Type === RmsFieldType.Integer && !/^-?\d+$/.test(text))) {
        issues.push({ sectionKey: section.Key, fieldKey: field.Key, rowKey, label: field.Label, code: 'number' });
      } else if ((field.Min !== null && field.Min !== undefined && numeric < field.Min) || (field.Max !== null && field.Max !== undefined && numeric > field.Max)) {
        issues.push({ sectionKey: section.Key, fieldKey: field.Key, rowKey, label: field.Label, code: 'range' });
      }
    }

    if (field.MaxLength && (value?.Value?.length ?? 0) > field.MaxLength) issues.push({ sectionKey: section.Key, fieldKey: field.Key, rowKey, label: field.Label, code: 'length' });
  };

  for (const section of schema.Sections ?? []) {
    if (state.hiddenSectionKeys.has(section.Key)) continue;

    if (section.Repeating) {
      for (const rowKey of rowKeysFor(values, section.Key)) {
        for (const field of section.Fields ?? []) checkField(section, field, rowKey);
      }

      continue;
    }

    for (const field of section.Fields ?? []) checkField(section, field, null);
  }

  return issues;
};

/** Restricted and Protected fields carry a badge; a Protected field is authored only with a live grant. */
export const isRestricted = (field: RecordFieldSchema): boolean => field.Classification !== RmsFieldClassification.Standard;

/** True when this catalog entry may be authored without a connection (never a definition that seals values). */
export const canAuthorOffline = (entry: FieldRecordCatalogEntry | null | undefined): boolean => !!entry?.AllowOffline && !entry.RequiresProtectedGrant;

/** Values prefilled by the server, keyed for the form. */
export const prefillToValueMap = (prefilled: { SectionKey?: string | null; FieldKey: string; Value?: string | null; ReferenceType?: string | null; ReferenceId?: string | null }[]): ValueMap => {
  const map: ValueMap = {};

  for (const value of prefilled) {
    if (!value.SectionKey) continue;
    map[cellKey(value.SectionKey, value.FieldKey, null)] = {
      SectionKey: value.SectionKey,
      FieldKey: value.FieldKey,
      RowKey: null,
      Value: value.Value ?? null,
      ReferenceType: value.ReferenceType ?? null,
      ReferenceId: value.ReferenceId ?? null,
    };
  }

  return map;
};

/** A staged draft's values keyed for the form. */
export const valueListToMap = (values: RecordValueInput[]): ValueMap => {
  const map: ValueMap = {};

  for (const value of values) map[cellKey(value.SectionKey, value.FieldKey, value.RowKey ?? null)] = value;

  return map;
};
