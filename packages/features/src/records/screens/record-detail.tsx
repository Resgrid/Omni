import { isProtectedRead } from '@resgrid/api';
import { useTerm } from '@resgrid/auth';
import { isSafeRouteId } from '@resgrid/core/utils/route-ids';
import { builtInRecordKey, useRecordsStore } from '@resgrid/data';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useIsOnline } from '@resgrid/features/calls';
import { ProtectedRevealBar } from '@resgrid/features/data-protection';
import { useTranslation } from '@resgrid/i18n';
import { type RecordData, RmsRecordState, SHIFT_LOG_DEFINITION_KEY } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonText, Heading, KeyboardAwareScrollView, Loading, ScreenHeader, Text, ZeroState } from '@resgrid/ui';
import { useLocalSearchParams } from 'expo-router';
import { FileText } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RecordAttachments } from '../components/record-attachments';
import { RecordCallFacts, RecordFixedDetails } from '../components/record-fixed-details';
import { RecordForm } from '../components/record-form';
import { recordStateName } from '../components/record-list-item';
import { withRecordsGate } from '../components/records-gate';
import { CheckRow, ContentFrame } from '../components/records-layout';
import { ShiftLogNotice } from '../components/shift-log-notice';
import { useBuiltInForm } from '../hooks/use-built-in-form';
import { useRecord } from '../hooks/use-record';
import { builtInRecordValues, builtInStoredOf, builtInValuesToSend } from '../lib/built-in-form';
import { useDefinitionDisplayName } from '../lib/definition-name';
import { stageAndSendDraft } from '../lib/drafts';
import { isFixedLayoutRecord } from '../lib/fixed-layout-record';
import { authorSteps, needsSaveBeforeSubmit } from '../lib/record-lifecycle';
import { mergeEdits, recordedReferences, toValueList, toValueMap, unsupportedFieldKeys, validate, type ValidationIssue, type ValueMap, withheldCellKeys } from '../lib/record-schema';
import { recordRoutes } from '../routes';
import { type LegalCommandOutcome, runLegalCommand } from '../runtime';

export interface RecordDetailScreenProps {
  /** Defaults to the `id` route param. */
  recordId?: string;
  showHeader?: boolean;
}

const firstParam = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

/**
 * One record (IC baseline): edit while it is a draft or returned, then submit for review or finalize online. Amend,
 * void and approval stay web-first (RMS plan RMS-1D). Withheld (protected/restricted) cells render as protected and
 * are never posted back; the reveal bar re-reads the record with a grant.
 */
function RecordDetailScreen({ recordId: idProp, showHeader = true }: RecordDetailScreenProps) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const routeId = firstParam(params.id);
  const id = idProp ?? (routeId && isSafeRouteId(routeId) ? routeId : null);
  const recordsTitle = useTerm('module.records', t('records.title'));

  if (!id) return <ZeroState icon={FileText} isError heading={t('records.not_found')} testID="record-detail-invalid" />;

  return <RecordDetail id={id} showHeader={showHeader} recordsTitle={recordsTitle} />;
}

/** What the form's edits started from: the server's values and row version when nothing was unsaved. */
interface EditBase {
  values: ValueMap;
  rowVersion: number | null;
}

const NO_BASE: EditBase = { values: {}, rowVersion: null };

function RecordDetail({ id, showHeader, recordsTitle }: { id: string; showHeader: boolean; recordsTitle: string }) {
  const { t } = useTranslation();
  const isOnline = useIsOnline();
  const { record, schema: loadedSchema, isLoading, errorKey, reload } = useRecord(id);
  const submitForReview = useRecordsStore((state) => state.submitForReview);
  const finalize = useRecordsStore((state) => state.finalize);
  const entry = useRecordsStore((state) => (record?.DefinitionKey ? state.entryFor(record.DefinitionKey, record.DefinitionVersion) : null));
  const typeName = useDefinitionDisplayName(record?.DefinitionKey, entry?.Name);

  const editable = record ? record.State === RmsRecordState.Draft || record.State === RmsRecordState.Returned : false;
  // A built-in type has no schema on the server: while it can be edited its fixed fields go through the app's own form.
  const builtInKey = record && editable && isFixedLayoutRecord(record) ? builtInRecordKey(record.DefinitionKey) : null;
  const builtInForm = useBuiltInForm(builtInKey, typeName, record);
  const schema = builtInForm ?? loadedSchema;
  const recordValues = useMemo(() => (record && builtInKey ? builtInRecordValues(record) : record?.Values), [record, builtInKey]);

  const [values, setValues] = useState<ValueMap>({});
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [attested, setAttested] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Edits made since the record was last loaded; they exist only here until saved.
  const [dirty, setDirty] = useState(false);

  const base = useRef<EditBase>(NO_BASE);
  // What the form holds right now, for a re-read that lands between renders.
  const form = useRef<{ values: ValueMap; dirty: boolean }>({ values: {}, dirty: false });

  const showValues = useCallback((next: ValueMap, isDirty: boolean) => {
    form.current = { values: next, dirty: isDirty };
    setValues(next);
    setDirty(isDirty);
  }, []);

  // A reveal, a conceal and the grant running out all re-read the record: unsaved edits are carried over. They keep the row
  // version they started from, so somebody else's save in between is still answered as a conflict.
  useEffect(() => {
    const fresh = toValueMap(recordValues);
    const keepEdits = record !== null && form.current.dirty;

    showValues(keepEdits ? mergeEdits(base.current.values, form.current.values, fresh) : fresh, keepEdits);
    base.current = { values: fresh, rowVersion: (keepEdits ? base.current.rowVersion : null) ?? record?.RowVersion ?? null };
  }, [record, recordValues, showValues]);

  const withheld = useMemo(() => withheldCellKeys(recordValues), [recordValues]);
  const recorded = useMemo(() => recordedReferences(recordValues), [recordValues]);
  // Edits of cells that were concealed again before they were saved: held here, neither shown nor posted until revealed.
  const hasConcealedEdits = useMemo(() => Object.keys(values).some((key) => withheld.has(key)), [values, withheld]);
  const unsupported = useMemo(() => unsupportedFieldKeys(schema), [schema]);
  // Core keeps shift logs out of the apps' Records forms (web-only surface): they are filled in through the shift log module.
  const isShiftLog = record?.DefinitionKey === SHIFT_LOG_DEFINITION_KEY;
  const canAct = editable && !isShiftLog && schema !== null && unsupported.length === 0;

  // The reveal bar re-reads after a reveal or conceal so withheld cells follow the grant.
  const refresh = useCallback(async (): Promise<void> => {
    await reload();
  }, [reload]);

  // Removing an attachment moves the record to its next row version: the screen's copy must follow, or the next save or submit is
  // refused as a conflict. Unsaved edits follow too, unless somebody else also changed the record (more than one step).
  const followAttachmentRemoval = useCallback(async (): Promise<void> => {
    const before = base.current.rowVersion;
    const fresh = await reload();

    if (fresh && before !== null && fresh.RowVersion === before + 1) base.current = { ...base.current, rowVersion: fresh.RowVersion };
  }, [reload]);

  const handleChange = useCallback((next: ValueMap) => showValues(next, true), [showValues]);

  const check = useCallback(
    (forFinalize: boolean): boolean => {
      if (!schema) return false;
      const found = validate(schema, values, forFinalize, withheld);
      setIssues(found);

      if (found.length > 0) setMessage(t('records.fix_fields'));

      return found.length === 0;
    },
    [schema, values, withheld, t]
  );

  /** Sends the edited values; resolves to the record as the server now holds it, or null when it was not saved. */
  const persist = useCallback(
    async (current: RecordData): Promise<RecordData | null> => {
      const rowVersion = base.current.rowVersion ?? current.RowVersion;
      const clientRecordId = `edit-${current.RecordId}-${rowVersion}`;

      const posted = toValueList(schema, values, withheld);

      const outcome = await stageAndSendDraft({
        // Deterministic per row version: the same edit of the same version replays once and never twice.
        clientRecordId,
        recordId: current.RecordId,
        definitionKey: current.DefinitionKey ?? '',
        definitionVersion: current.DefinitionVersion,
        name: current.RecordNumber ?? current.DraftReference ?? (typeName || t('records.untitled')),
        values: builtInKey ? builtInValuesToSend(posted, builtInStoredOf(current)) : posted,
        callId: current.CallId ?? null,
        stationGroupId: current.StationGroupId ?? null,
        rowVersion,
        updatedOn: new Date().toISOString(),
        // Read with the protected-data grant: the staged copy stays in memory.
        requiresProtectedGrant: isProtectedRead(current),
      });

      if (outcome.kind === 'sent') {
        // Saved: what was posted is the new base. Text typed while it was sent, and concealed edits, are still unsaved.
        base.current = { values: Object.fromEntries(Object.entries(values).filter(([key]) => !withheld.has(key))), rowVersion: null };
        showValues(form.current.values, form.current.values !== values || hasConcealedEdits);

        return reload();
      }

      if (outcome.kind === 'queued') {
        setMessage(t('records.saved_locally'));

        return null;
      }

      // A conflict is shown, never resolved by overwriting: the person reloads and decides.
      const refused = useRecordsStore.getState().pendingDrafts[clientRecordId];
      setMessage(refused?.conflict ? t(`records.conflict_${refused.conflict.replace('-', '_')}`) : t('records.save_failed'));

      return null;
    },
    [schema, values, withheld, builtInKey, hasConcealedEdits, typeName, reload, showValues, t]
  );

  const commandMessage = useCallback(
    (outcome: LegalCommandOutcome, sentKey: string): string => (outcome === 'sent' ? t(sentKey) : outcome === 'awaiting_confirmation' ? t('records.command_waiting') : t('records.save_failed')),
    [t]
  );

  const save = useCallback(async () => {
    if (!record || !check(false)) return;
    setIsBusy(true);

    try {
      if (await persist(record)) setMessage(t(hasConcealedEdits ? 'records.concealed_edits' : 'records.saved'));
    } finally {
      setIsBusy(false);
    }
  }, [record, check, persist, hasConcealedEdits, t]);

  const submit = useCallback(async () => {
    if (!record || !schema) return;

    if (hasConcealedEdits) {
      setMessage(t('records.concealed_edits'));

      return;
    }

    const mustSave = dirty || needsSaveBeforeSubmit(record);

    if (mustSave && !check(false)) return;
    setIsBusy(true);

    try {
      // Unsaved edits go first; otherwise the server's older copy is what would be put up for review.
      const current = mustSave ? await persist(record) : record;

      if (!current) return;
      const outcome = await runLegalCommand(() => submitForReview(current.RecordId, current.RowVersion), isOnline);
      setMessage(commandMessage(outcome, 'records.submitted'));

      if (outcome === 'sent') await reload();
    } finally {
      setIsBusy(false);
    }
  }, [record, schema, dirty, check, persist, submitForReview, isOnline, reload, commandMessage, hasConcealedEdits, t]);

  const complete = useCallback(async () => {
    if (!record || !check(true)) return;

    if (hasConcealedEdits) {
      setMessage(t('records.concealed_edits'));

      return;
    }

    setIsBusy(true);

    try {
      // The values just validated are the ones finalized, so unsaved edits are sent first.
      const current = dirty ? await persist(record) : record;

      if (!current) return;
      const outcome = await runLegalCommand(() => finalize(current.RecordId, current.RowVersion, attested), isOnline);
      setMessage(commandMessage(outcome, 'records.finalized'));

      if (outcome === 'sent') await reload();
    } finally {
      setIsBusy(false);
    }
  }, [record, dirty, check, persist, finalize, attested, isOnline, reload, commandMessage, hasConcealedEdits, t]);

  const header = (title: string) => (showHeader ? <ScreenHeader title={title} onBack={() => goBackOr(recordRoutes.recordsHome())} testID="record-detail-header" /> : null);

  if (!record) {
    return (
      <View style={styles.screen} className="bg-background-0" testID="record-detail-screen">
        {header(recordsTitle)}
        {isLoading ? <Loading /> : <ZeroState icon={FileText} isError={errorKey !== null} heading={errorKey ? t('records.load_failed') : t('records.not_found')} onRetry={refresh} testID="record-detail-missing" />}
      </View>
    );
  }

  const state = recordStateName(record);
  const steps = authorSteps(record);

  return (
    <View style={styles.screen} className="bg-background-0" testID="record-detail-screen">
      {header(record.RecordNumber ?? record.DraftReference ?? recordsTitle)}
      <ProtectedRevealBar onRefresh={refresh} testID="record-protected-bar" />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ContentFrame>
          <View style={styles.summary}>
            <Heading size="sm">{typeName || recordsTitle}</Heading>
            {state ? (
              <Badge action="muted" size="sm" className="mt-1 self-start">
                <BadgeText testID="record-detail-state">{state}</BadgeText>
              </Badge>
            ) : null}
          </View>

          {unsupported.length > 0 ? (
            <View className="mb-4 rounded-md border border-warning-300 bg-background-warning p-3" testID="record-detail-unsupported">
              <Heading size="xs">{t('records.update_required')}</Heading>
              <Text size="sm" className="mt-1 text-typography-700">
                {t('records.unsupported_definition')}
              </Text>
            </View>
          ) : null}

          {isShiftLog && editable ? <ShiftLogNotice /> : null}

          {message ? (
            <Text size="sm" className="mb-3 text-typography-700" accessibilityLiveRegion="polite" testID="record-detail-message">
              {message}
            </Text>
          ) : null}

          {builtInForm ? <RecordCallFacts record={record} /> : null}

          {isFixedLayoutRecord(record) && !builtInForm ? (
            <RecordFixedDetails record={record} editable={editable} />
          ) : schema ? (
            <RecordForm schema={schema} values={values} issues={issues} withheld={withheld} recorded={recorded} readOnly={!canAct} onChange={handleChange} />
          ) : isLoading ? (
            <Loading />
          ) : record.DefinitionKey ? (
            <View testID="record-detail-schema-error">
              <Text>{t('records.load_failed')}</Text>
              <Button variant="outline" onPress={() => void reload()}>
                <ButtonText>{t('common.retry')}</ButtonText>
              </Button>
            </View>
          ) : (
            // No definition to load a schema for, so a retry could never show the fields.
            <Text testID="record-detail-no-definition">{t('records.definition_missing')}</Text>
          )}

          <RecordAttachments recordId={record.RecordId} allowAttachments={isShiftLog ? false : entry?.AllowAttachments !== false} readOnly={!editable || isShiftLog} onRemoved={followAttachmentRemoval} />

          {canAct ? (
            <View style={styles.actions}>
              <Button isDisabled={isBusy} onPress={() => void save()} testID="record-save">
                <ButtonText>{t('records.save')}</ButtonText>
              </Button>
              {steps.canSubmitForReview ? (
                <Button variant="outline" className="mt-2" isDisabled={isBusy} onPress={() => void submit()} testID="record-submit">
                  <ButtonText>{t('records.submit_for_review')}</ButtonText>
                </Button>
              ) : null}
              {steps.canFinalize ? (
                <>
                  <CheckRow label={t('records.attestation')} checked={attested} onChange={setAttested} testID="record-attest" />
                  <Button variant="outline" isDisabled={isBusy || !attested} onPress={() => void complete()} testID="record-finalize">
                    <ButtonText>{t('records.finalize')}</ButtonText>
                  </Button>
                </>
              ) : null}
            </View>
          ) : null}
        </ContentFrame>
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 64 },
  summary: { marginBottom: 16 },
  actions: { marginTop: 16 },
});

export default withRecordsGate(RecordDetailScreen);
