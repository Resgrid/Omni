import { useTerm } from '@resgrid/auth';
import { type BuiltInRecordKey, usePersonnelStore, useUnitsStore } from '@resgrid/data';
import { personName } from '@resgrid/features/personnel';
import { useTranslation } from '@resgrid/i18n';
import type { RecordData, RecordDefinitionSchema, RecordOptionSchema } from '@resgrid/models';
import { useEffect, useMemo } from 'react';

import { builtInSchema } from '../lib/built-in-form';

/** The current choices plus the ones a record names that are gone from the roster (a member who left, a deleted unit). */
const withRecorded = (options: RecordOptionSchema[], recorded: RecordOptionSchema[]): RecordOptionSchema[] => {
  const known = new Set(options.map((option) => option.Key));

  return [...options, ...recorded.filter((option) => !known.has(option.Key))].sort((a, b) => a.Label.localeCompare(b.Label));
};

/** The app's form for a built-in record type, or null for any other definition (its schema comes from the server). */
export function useBuiltInForm(key: BuiltInRecordKey | null, title: string, record: RecordData | null = null): RecordDefinitionSchema | null {
  const { t } = useTranslation();
  const unitsTitle = useTerm('module.units', t('records.details.units'));
  const personnel = usePersonnelStore((state) => state.personnel);
  const fetchPersonnel = usePersonnelStore((state) => state.fetchPersonnel);
  const units = useUnitsStore((state) => state.units);
  const fetchUnits = useUnitsStore((state) => state.fetchUnits);

  useEffect(() => {
    if (!key) return;
    void fetchPersonnel();
    void fetchUnits();
  }, [key, fetchPersonnel, fetchUnits]);

  return useMemo(() => {
    if (!key) return null;

    const people = withRecorded(
      personnel.map((person) => ({ Key: person.UserId, Label: personName(person) || person.UserId })),
      (record?.Participants ?? []).flatMap((person) => (person.UserId ? [{ Key: person.UserId, Label: person.DisplayName ?? person.UserId }] : []))
    );

    const unitOptions = withRecorded(
      units.map((unit) => ({ Key: String(unit.UnitId), Label: unit.Name })),
      (record?.Units ?? []).map((unit) => ({ Key: String(unit.UnitId), Label: unit.UnitName ?? String(unit.UnitId) }))
    );

    return builtInSchema(key, { t: (labelKey) => t(labelKey), title, unitsTitle, people, units: unitOptions });
  }, [key, personnel, units, record, t, title, unitsTitle]);
}
