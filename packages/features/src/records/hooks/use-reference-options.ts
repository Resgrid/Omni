import { REDACTION_VALUE } from '@resgrid/auth';
import { useCallsStore, useContactsStore, usePersonnelStore, useUnitsStore } from '@resgrid/data';
import { revealedCallText } from '@resgrid/features/calls';
import { contactDisplayName } from '@resgrid/features/contacts/lib/contact-format';
import { personName } from '@resgrid/features/personnel';
import { type RecordDefinitionSchema, type RecordOptionSchema, RmsFieldType } from '@resgrid/models';
import { useEffect, useMemo } from 'react';

import type { ReferenceFieldType } from '../lib/record-schema';

export type ReferenceOptions = Record<ReferenceFieldType, RecordOptionSchema[]>;

/** Choices by name; one without a readable name (none given, or protected data not revealed) is left out. */
const named = (options: RecordOptionSchema[]): RecordOptionSchema[] => options.filter((option) => option.Label !== '' && option.Label !== REDACTION_VALUE).sort((a, b) => a.Label.localeCompare(b.Label));

/** What each kind of reference field can name, from the lists the app keeps. Only the lists this form uses are read again, and only to edit it. */
export function useReferenceOptions(schema: RecordDefinitionSchema, readOnly: boolean): ReferenceOptions {
  const personnel = usePersonnelStore((state) => state.personnel);
  const groups = usePersonnelStore((state) => state.groups);
  const units = useUnitsStore((state) => state.units);
  const contacts = useContactsStore((state) => state.contacts);
  const calls = useCallsStore((state) => state.calls);

  useEffect(() => {
    if (readOnly) return;
    const types = new Set((schema.Sections ?? []).flatMap((section) => (section.Fields ?? []).map((field) => field.Type)));

    if (types.has(RmsFieldType.Person)) void usePersonnelStore.getState().fetchPersonnel();

    if (types.has(RmsFieldType.Group)) void usePersonnelStore.getState().fetchGroups();

    if (types.has(RmsFieldType.Unit)) void useUnitsStore.getState().fetchUnits();

    if (types.has(RmsFieldType.Contact)) void useContactsStore.getState().fetchContacts();

    if (types.has(RmsFieldType.CallReference)) void useCallsStore.getState().fetchCalls();
  }, [schema, readOnly]);

  return useMemo(
    () => ({
      [RmsFieldType.Person]: named(personnel.map((person) => ({ Key: person.UserId, Label: personName(person) }))),
      [RmsFieldType.Group]: named(groups.map((group) => ({ Key: String(group.GroupId), Label: group.Name ?? '' }))),
      [RmsFieldType.Unit]: named(units.map((unit) => ({ Key: String(unit.UnitId), Label: unit.Name ?? '' }))),
      [RmsFieldType.Contact]: named(contacts.map((contact) => ({ Key: String(contact.ContactId), Label: contactDisplayName(contact) }))),
      [RmsFieldType.CallReference]: named(calls.map((call) => ({ Key: String(call.CallId), Label: [call.Number, revealedCallText(call, 'Name')].filter(Boolean).join(' ') }))),
    }),
    [personnel, groups, units, contacts, calls]
  );
}
