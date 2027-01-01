import { useTerm } from '@resgrid/auth';
import { usePersonnelStore } from '@resgrid/data';
import { DetailRow } from '@resgrid/features/calls';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { personName } from '@resgrid/features/personnel';
import { useTranslation } from '@resgrid/i18n';
import type { RecordData } from '@resgrid/models';
import { Heading, richTextToPlain, Text } from '@resgrid/ui';
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { formatWhen } from '../lib/deployment-format';
import { CALL_FIELDS, DETAIL_FIELDS, type FixedValue, fixedValues } from '../lib/fixed-layout-record';

export interface RecordFixedDetailsProps {
  record: RecordData;
  /** The record is still a draft or returned: the person is told where this type is edited. */
  editable: boolean;
}

/** Read-only view of a built-in record type (Run, Training, Work…), whose content is in fixed fields instead of a schema. */
export const RecordFixedDetails: React.FC<RecordFixedDetailsProps> = ({ record, editable }) => {
  const { t } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const unitsTitle = useTerm('module.units', t('records.details.units'));
  const personnel = usePersonnelStore((state) => state.personnel);

  const when = (value: string | null | undefined) => formatWhen(value, timeZone);
  const details = fixedValues(record, DETAIL_FIELDS);
  const participants = record.Participants ?? [];
  const units = record.Units ?? [];
  const investigatorId = record.Details?.InvestigatedByUserId;
  const investigator = investigatorId ? personnel.find((person) => person.UserId === investigatorId) : undefined;
  const needsRoster = Boolean(investigatorId) && !investigator;

  // The record carries only the investigator's id: opened first thing (a link), the roster may not be loaded yet.
  useEffect(() => {
    if (needsRoster) void usePersonnelStore.getState().fetchPersonnel();
  }, [needsRoster]);

  return (
    <View testID="record-fixed-details">
      {editable ? (
        <Text size="sm" className="mb-3 text-typography-700" testID="record-fixed-edit-on-web">
          {t('records.details.edit_on_web')}
        </Text>
      ) : null}

      <View style={styles.section}>
        <DetailRow label={t('records.details.created')} value={when(record.CreatedOn)} />
        <DetailRow label={t('records.details.started')} value={when(record.StartedOn)} testID="record-fixed-started" />
        <DetailRow label={t('records.details.ended')} value={when(record.EndedOn)} />
        <DetailRow label={t('records.details.finalized')} value={when(record.FinalizedOn)} />
        <DetailRow label={t('records.details.external_id')} value={record.ExternalId} />
        <DetailRow label={t('records.details.activity_time')} value={when(record.Details?.ActivityOn)} />
        <DetailRow label={t('records.details.investigator')} value={investigator ? personName(investigator) : null} />
        <FixedRows values={details} />
        {record.WithheldFields?.length ? (
          <Text size="sm" className="mt-1 text-typography-500" testID="record-fixed-restricted">
            {t('records.details.restricted_notice')}
          </Text>
        ) : null}
      </View>

      <RecordCallFacts record={record} />

      {participants.length > 0 ? (
        <Section title={t('records.details.participants')} testID="record-fixed-participants">
          {participants.map((participant, index) => (
            <DetailRow key={participant.UserId ?? index} label={[participant.Role, participant.GroupName].filter(Boolean).join(' · ')} value={participant.DisplayName ?? participant.UserId} />
          ))}
        </Section>
      ) : null}

      {units.length > 0 ? (
        <Section title={unitsTitle} testID="record-fixed-units">
          {units.map((unit) => (
            <View key={unit.UnitId} style={styles.unit}>
              <Text className="font-medium text-typography-900">{unit.UnitName ?? String(unit.UnitId)}</Text>
              <DetailRow label={t('records.details.dispatched')} value={when(unit.Dispatched)} />
              <DetailRow label={t('records.details.enroute')} value={when(unit.Enroute)} />
              <DetailRow label={t('records.details.on_scene')} value={when(unit.OnScene)} />
              <DetailRow label={t('records.details.released')} value={when(unit.Released)} />
              <DetailRow label={t('records.details.in_quarters')} value={when(unit.InQuarters)} />
            </View>
          ))}
        </Section>
      ) : null}
    </View>
  );
};

const FixedRows: React.FC<{ values: FixedValue[] }> = ({ values }) => {
  const { t } = useTranslation();

  return values.map(({ key, labelKey, value }) => <DetailRow key={key} label={t(labelKey)} value={value === null ? null : richTextToPlain(value)} isProtected={value === null} testID={`record-fixed-${key}`} />);
};

/** The call a built-in record is about, as the server copied it when the record was started; nothing without one. */
export const RecordCallFacts: React.FC<{ record: RecordData }> = ({ record }) => {
  const { t } = useTranslation();
  const call = fixedValues(record, CALL_FIELDS);

  return call.length > 0 ? (
    <Section title={t('records.details.call')} testID="record-fixed-call">
      <FixedRows values={call} />
    </Section>
  ) : null;
};

const Section: React.FC<{ title: string; children: React.ReactNode; testID?: string }> = ({ title, children, testID }) => (
  <View style={styles.section} testID={testID}>
    <Heading size="xs" className="mb-1" accessibilityRole="header">
      {title}
    </Heading>
    {children}
  </View>
);

const styles = StyleSheet.create({
  section: { marginBottom: 16 },
  unit: { paddingVertical: 6 },
});
