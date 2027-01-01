import { useAuthStore } from '@resgrid/auth';
import { type DataError, toDataError, useChecklistsStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { ChecklistReviewPanel } from '@resgrid/features/reviews/components/checklist-review-panel';
import { useTranslation } from '@resgrid/i18n';
import type { ChecklistAnswer, ChecklistInput, ChecklistItem, ChecklistRun } from '@resgrid/models';
import {
  Button,
  ButtonSpinner,
  ButtonText,
  DateTimeField,
  Image,
  ImageViewer,
  Input,
  InputField,
  KeyboardAwareScrollView,
  type KeyboardAwareScrollViewRef,
  NativeModal,
  NativeModalScreen,
  Pressable,
  Text,
  Textarea,
  TextareaInput,
  useFormFactor,
  useThemeColors,
} from '@resgrid/ui';
import { X } from 'lucide-react-native';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  answerChoices,
  applyAnswer,
  ChecklistAnswerStatus,
  checklistErrorKey,
  checklistFailed,
  ChecklistItemType,
  checklistProgress,
  ChecklistRunState,
  invalidNumberAnswers,
  isChecklistRequired,
  isInvalidNumberAnswer,
  missingAnswers,
  withServerNumbers,
} from '../lib/checklist-form';
import { fetchChecklistEvidence } from '../lib/checklists-api';
import { useChecklistRunWriter } from '../runtime';
import { ChecklistItemStatus, ChecklistProgressSteps, ChecklistRunNotice, ChecklistRunOutcome } from './checklist-run-status';

export interface ChecklistRunSheetProps {
  run: ChecklistRun | null;
  onClose: () => void;
  /** The run as the server now holds it (after save, submit or attest). */
  onSaved?: (run: ChecklistRun | null) => void;
  /** Opens another run by its completion id (a correction run started from this run's supervisor review). */
  onOpenRun?: (completionId: string) => void;
}

/** What the last press did, shown beside the buttons: saved, kept on the device, or submitted from the device (which ends editing). */
type RunNotice = 'saved' | 'queued' | 'submitQueued';

const NOTICE_KEYS: Record<RunNotice, string> = { saved: 'checklists.ui.progressSaved', queued: 'checklists.ui.queued', submitQueued: 'checklists.ui.submitQueued' };

/** An error shows where the person has to act: at the item it is about, or beside the buttons that were pressed. */
interface RunError {
  key: string;
  at: 'item' | 'actions';
}

const TEXT_TYPES: ReadonlySet<number> = new Set([ChecklistItemType.Number, ChecklistItemType.Quantity, ChecklistItemType.Text]);

/**
 * One checklist run, item by item (Responder run sheet; R/U identical). Answers live in memory only — runs can carry
 * protected answers — and hidden answers of a conditional form are dropped as the person answers. Saving goes through
 * the registered run writer (see `registerChecklistRunWriter`); a run awaiting a witness can be attested by a
 * different member. Photo and signature evidence can be viewed; capturing it needs the evidence upload in the data layer.
 */
export const ChecklistRunSheet: React.FC<ChecklistRunSheetProps> = ({ run, onClose, onSaved, onOpenRun }) => (
  <NativeModal visible={run !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} testID="checklist-run-sheet">
    {run ? <RunBody key={`${run.Id}:${run.State}`} run={run} onClose={onClose} onSaved={onSaved} onOpenRun={onOpenRun} /> : null}
  </NativeModal>
);

const inputOf = (run: ChecklistRun): ChecklistInput => ({ ...run.Input, Answers: [...run.Input.Answers] });

function RunBody({ run, onClose, onSaved, onOpenRun }: { run: ChecklistRun; onClose: () => void; onSaved?: (run: ChecklistRun | null) => void; onOpenRun?: (completionId: string) => void }) {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const { isPhone } = useFormFactor();
  const writer = useChecklistRunWriter();
  const attestRun = useChecklistsStore((state) => state.attestRun);
  const userId = useAuthStore((state) => state.userId);
  const fetchRun = useChecklistsStore((state) => state.fetchRun);
  const [input, setInput] = useState<ChecklistInput>(() => inputOf(run));
  const [shownRun, setShownRun] = useState(run);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<'progress' | 'submit' | null>(null);
  const inFlight = useRef(false);
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const [error, setError] = useState<RunError | null>(null);
  const [notice, setNotice] = useState<RunNotice | null>(null);
  const [attestation, setAttestation] = useState('');
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const [viewingEvidence, setViewingEvidence] = useState<{ uri: string; name: string } | null>(null);
  const viewingEvidenceSource = useMemo(() => (viewingEvidence ? { uri: viewingEvidence.uri } : null), [viewingEvidence]);

  // The server's copy after a save (or the one chosen over a conflict) takes over in place: the person stays on their item and
  // keeps seeing what the save did.
  if (shownRun !== run) {
    setShownRun(run);
    setInput(inputOf(run));
  }

  const { states, done, isReady } = useMemo(() => checklistProgress(run.Form, input), [run.Form, input]);
  const items = useMemo(() => states.map((state) => state.item), [states]);
  const index = Math.min(step, Math.max(0, items.length - 1));
  const item: ChecklistItem | undefined = items[index];
  const answer = item ? input.Answers.find((candidate) => candidate.ItemId === item.Id) : undefined;
  const editable = run.CanEdit && run.State === ChecklistRunState.InProgress && notice !== 'submitQueued';
  const canWitness = run.State === ChecklistRunState.AwaitingWitness && !!userId && run.CreatedBy !== userId && !!run.SubmissionHash;

  /** An edit: what was saved is no longer all there is, so Save progress is offered again. */
  const edit = useCallback((update: (current: ChecklistInput) => ChecklistInput) => {
    setNotice(null);
    setInput(update);
  }, []);

  const change = useCallback(
    (patch: Partial<ChecklistAnswer>) => {
      if (!item || !editable) return;
      edit((current) => ({ ...current, Answers: applyAnswer(run.Form, current.Answers, item.Id, patch) }));
    },
    [item, editable, edit, run.Form]
  );

  const act = useCallback(async (at: RunError['at'], work: () => Promise<void>) => {
    // A second press before the buttons redraw as disabled must not send the same work twice.
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      await work();
    } catch (cause) {
      setError({ key: checklistErrorKey(toDataError(cause)) ?? 'retry', at });
    } finally {
      inFlight.current = false;
      setBusy(false);
      setSaving(null);
    }
  }, []);

  const refuse = (cause: DataError | null | undefined, fallback: string) => setError({ key: checklistErrorKey(cause) ?? fallback, at: 'actions' });

  const save = (submit: boolean) =>
    act('actions', async () => {
      if (!writer) return;

      const missing = submit ? missingAnswers(run.Form, input) : invalidNumberAnswers(run.Form, input);

      if (missing.length > 0) {
        const first = missing[0];
        setError({
          key: isInvalidNumberAnswer(
            first,
            input.Answers.find((candidate) => candidate.ItemId === first.Id)
          )
            ? 'number'
            : 'validation',
          at: 'item',
        });
        setStep(
          Math.max(
            0,
            items.findIndex((candidate) => candidate.Id === first.Id)
          )
        );
        // The buttons are below the item on a phone: bring the item to fix, and why, into view.
        scrollRef.current?.scrollTo?.({ y: 0, animated: true });

        return;
      }

      setSaving(submit ? 'submit' : 'progress');

      // The field keeps the text as typed; the server gets its decimal comma as a point.
      const posted = { ...input, Answers: withServerNumbers(run.Form, input.Answers) };
      const result = await writer.save({ run, input: submit ? { ...posted, ClientCompletedOn: posted.ClientCompletedOn ?? new Date().toISOString() } : posted, submit });

      if (result.outcome === 'rejected') {
        refuse(result.error, 'validation');

        return;
      }

      setNotice(result.outcome === 'queued' ? (submit ? 'submitQueued' : 'queued') : 'saved');
      onSaved?.(result.run ?? null);
    });

  /** The run changed elsewhere: take the server's copy over the local answers, since no save at the old revision can succeed. */
  const takeServerRun = () =>
    act('actions', async () => {
      const latest = await fetchRun(run.Id, undefined, { bypassCache: true });
      const failed = useChecklistsStore.getState().errors.run;

      // A failed read answers with the held copy: that is not the server's version, and would only lose the local answers.
      if (failed || !latest) {
        refuse(failed, 'denied');

        return;
      }

      setInput(inputOf(latest));
      onSaved?.(latest);
    });

  const attest = () =>
    act('actions', async () => {
      const updated = await attestRun({ Id: run.Id, SubmissionHash: run.SubmissionHash ?? null, Attestation: attestation.trim() });

      if (!updated) {
        refuse(useChecklistsStore.getState().actionError, 'retry');

        return;
      }

      setAttestation('');
      onSaved?.(updated);
    });

  const viewEvidence = (fileId: string) =>
    act('item', async () => {
      const uri = await fetchChecklistEvidence(fileId);
      setEvidence((current) => ({ ...current, [fileId]: uri }));
    });

  const errorText = (at: RunError['at']) =>
    error?.at === at ? (
      <Text accessibilityRole="alert" className="mt-3 text-error-600" testID="checklist-run-error">
        {t(`checklists.errors.${error.key}`)}
      </Text>
    ) : null;

  const choices = item ? answerChoices(item) : [];
  const files = item ? run.Files.filter((file) => file.ItemId === item.Id) : [];
  const needsCapture = item ? item.Type === ChecklistItemType.Photo || item.Type === ChecklistItemType.Signature || (item.RequirePhotoOnFail && checklistFailed(item, answer)) : false;

  return (
    <NativeModalScreen className="bg-background-0">
      <View style={styles.header} className="border-outline-100">
        <Text className="flex-1 text-lg font-bold text-typography-900" accessibilityRole="header">
          {run.Form.Name}
        </Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('checklists.ui.close')} className="p-2" testID="checklist-run-close">
          <X size={22} color={colors.token('typography-500')} />
        </Pressable>
      </View>
      <KeyboardAwareScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={isPhone ? styles.full : styles.framed}>
          <Text className="text-typography-600">{`${run.Target.Name} · ${t('checklists.labels.Version')} ${run.VersionNumber}`}</Text>
          {run.Form.Instructions ? <Text className="mt-1 text-typography-700">{run.Form.Instructions}</Text> : null}
          {editable ? (
            <Text size="sm" className="mt-1 text-typography-500">
              {t('checklists.labels.RunGuidance')}
            </Text>
          ) : null}
          {run.State > ChecklistRunState.InProgress ? <ChecklistRunOutcome run={run} /> : null}
          <ChecklistProgressSteps states={states} done={done} index={index} onSelect={setStep} />
          {errorText('item')}

          {item ? (
            <View className="mt-3 rounded-lg border border-outline-200 p-3" testID={`checklist-item-${item.Id}`}>
              <View style={styles.itemHeader}>
                <Text size="sm" className="text-typography-500">{`${index + 1} / ${items.length}`}</Text>
                <ChecklistItemStatus progress={states[index]?.progress ?? 'open'} />
              </View>
              <Text className="font-bold text-typography-900">{isChecklistRequired(item, withServerNumbers(run.Form, input.Answers)) ? `${item.Name} (${t('checklists.labels.Required')})` : item.Name}</Text>
              {item.Critical ? <Text className="text-error-600">{t('checklists.labels.Critical')}</Text> : null}
              {item.Instructions ? <Text className="text-typography-700">{item.Instructions}</Text> : null}

              {choices.length > 0 ? (
                <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel={item.Name}>
                  {choices.map((choice) => {
                    const selected = answer?.Status === ChecklistAnswerStatus.Answered && answer.Value === choice.value;

                    return (
                      <Button
                        key={choice.value}
                        size="sm"
                        className="mb-2 mr-2"
                        variant={selected ? 'solid' : 'outline'}
                        isDisabled={!editable || busy}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        onPress={() => change({ Status: ChecklistAnswerStatus.Answered, Value: choice.value })}
                        testID={`checklist-choice-${choice.value}`}
                      >
                        <ButtonText>{choice.labelKey ? t(choice.labelKey) : (choice.literal ?? choice.value)}</ButtonText>
                      </Button>
                    );
                  })}
                </View>
              ) : null}
              {item.Type === ChecklistItemType.Date ? (
                <DateTimeField
                  value={answer?.Value ?? ''}
                  onChange={(value: string) => change({ Status: value ? ChecklistAnswerStatus.Answered : ChecklistAnswerStatus.Unanswered, Value: value })}
                  label={item.Name}
                  disabled={!editable || busy}
                  timeZone={timeZone}
                  testID="checklist-answer-date"
                />
              ) : null}
              {TEXT_TYPES.has(item.Type) ? (
                <Input isDisabled={!editable || busy} className="mt-2">
                  <InputField
                    value={answer?.Value ?? ''}
                    keyboardType={item.Type === ChecklistItemType.Text ? 'default' : 'decimal-pad'}
                    placeholder={item.Units ?? ''}
                    onChangeText={(value: string) => change({ Status: value ? ChecklistAnswerStatus.Answered : ChecklistAnswerStatus.Unanswered, Value: value })}
                    accessibilityLabel={t('checklists.labels.Answer')}
                    testID="checklist-answer-text"
                  />
                </Input>
              ) : null}

              {item.Type === ChecklistItemType.Photo || item.Type === ChecklistItemType.Signature || item.RequirePhotoOnFail ? (
                <Text size="sm" className="mt-2 text-typography-600">{`${t('checklists.labels.Evidence')}: ${files.length}`}</Text>
              ) : null}
              {needsCapture && editable ? (
                <Text size="xs" className="text-typography-500" testID="checklist-capture-unavailable">
                  {t('checklists.capture_unavailable')}
                </Text>
              ) : null}
              {files.map((file) => (
                <View key={file.Id} className="mt-2">
                  <Button variant="outline" size="sm" isDisabled={busy} onPress={() => void viewEvidence(file.Id)} testID={`checklist-evidence-${file.Id}`}>
                    <ButtonText>{`${t('checklists.labels.Evidence')}: ${file.Name}`}</ButtonText>
                  </Button>
                  {evidence[file.Id] ? (
                    <Pressable
                      onPress={() => setViewingEvidence({ uri: evidence[file.Id] ?? '', name: file.Name })}
                      accessibilityRole="imagebutton"
                      accessibilityLabel={`${t('checklists.labels.Evidence')}: ${file.Name}`}
                      className="self-start"
                      testID={`checklist-evidence-open-${file.Id}`}
                    >
                      <Image source={{ uri: evidence[file.Id] }} accessibilityLabel={t('checklists.labels.Evidence')} style={styles.evidence} contentFit="contain" testID={`checklist-evidence-image-${file.Id}`} />
                    </Pressable>
                  ) : null}
                </View>
              ))}

              <Text size="sm" className="mt-3 text-typography-700">
                {t('checklists.labels.Note')}
              </Text>
              <Textarea isDisabled={!editable || busy}>
                <TextareaInput value={answer?.Note ?? ''} onChangeText={(Note: string) => change({ Note })} accessibilityLabel={t('checklists.labels.Note')} testID="checklist-answer-note" />
              </Textarea>
              {item.AllowNotApplicable ? (
                <View className="mt-2">
                  <Button
                    size="sm"
                    variant={answer?.Status === ChecklistAnswerStatus.NotApplicable ? 'solid' : 'outline'}
                    isDisabled={!editable || busy}
                    onPress={() => change({ Status: answer?.Status === ChecklistAnswerStatus.NotApplicable ? ChecklistAnswerStatus.Unanswered : ChecklistAnswerStatus.NotApplicable, Value: null })}
                    testID="checklist-answer-na"
                  >
                    <ButtonText>{t('checklists.ui.notApplicable')}</ButtonText>
                  </Button>
                  {answer?.Status === ChecklistAnswerStatus.NotApplicable ? (
                    <Input isDisabled={!editable || busy} className="mt-2">
                      <InputField
                        value={answer.NotApplicableReason ?? ''}
                        onChangeText={(NotApplicableReason: string) => change({ NotApplicableReason })}
                        accessibilityLabel={t('checklists.ui.reason')}
                        placeholder={t('checklists.ui.reason')}
                        testID="checklist-answer-na-reason"
                      />
                    </Input>
                  ) : null}
                </View>
              ) : null}
              <View style={styles.stepper}>
                <Button variant="outline" size="sm" isDisabled={index === 0} onPress={() => setStep(index - 1)} testID="checklist-previous">
                  <ButtonText>{t('checklists.labels.Previous')}</ButtonText>
                </Button>
                <Button variant="outline" size="sm" isDisabled={index >= items.length - 1} onPress={() => setStep(index + 1)} testID="checklist-next">
                  <ButtonText>{t('checklists.labels.Next')}</ButtonText>
                </Button>
              </View>
            </View>
          ) : null}

          <Text size="sm" className="mt-3 text-typography-700">
            {t('checklists.labels.Note')}
          </Text>
          <Textarea isDisabled={!editable || busy}>
            <TextareaInput value={input.Note ?? ''} onChangeText={(Note: string) => edit((current) => ({ ...current, Note }))} accessibilityLabel={t('checklists.labels.Note')} testID="checklist-run-note" />
          </Textarea>
          <Input isDisabled={!editable || busy} className="mt-2">
            <InputField
              value={input.LocationDescription ?? ''}
              onChangeText={(LocationDescription: string) => edit((current) => ({ ...current, LocationDescription }))}
              placeholder={t('checklists.labels.ReportedLocation')}
              accessibilityLabel={t('checklists.labels.ReportedLocation')}
              testID="checklist-run-location"
            />
          </Input>

          {errorText('actions')}
          {error?.key === 'conflict' && editable ? (
            <View className="mt-2" testID="checklist-run-conflict">
              <Text className="text-typography-700">{t('checklists.ui.replaceLocal')}</Text>
              <Button variant="outline" className="mt-2" isDisabled={busy} onPress={() => void takeServerRun()} testID="checklist-use-server">
                <ButtonText>{t('checklists.ui.useServer')}</ButtonText>
              </Button>
            </View>
          ) : null}
          {notice && run.State === ChecklistRunState.InProgress ? <ChecklistRunNotice text={t(NOTICE_KEYS[notice])} isWaiting={notice !== 'saved'} /> : null}
          {editable && isReady && !busy && !error ? (
            <Text className="mt-3 text-success-700" testID="checklist-run-ready">
              {t('checklists.ui.readyToSubmit')}
            </Text>
          ) : null}
          {editable ? (
            <View className="mt-3">
              {writer ? null : (
                <Text size="sm" className="mb-2 text-typography-500" testID="checklist-save-unavailable">
                  {t('checklists.save_unavailable')}
                </Text>
              )}
              {/* Nothing new to save until the next edit. */}
              <Button isDisabled={busy || !writer || notice !== null} onPress={() => void save(false)} testID="checklist-save-progress">
                {saving === 'progress' ? <ButtonSpinner /> : null}
                <ButtonText>{t(saving === 'progress' ? 'checklists.ui.saving' : 'checklists.labels.SaveProgress')}</ButtonText>
              </Button>
              <Button className="mt-2" action="positive" isDisabled={busy || !writer} onPress={() => void save(true)} testID="checklist-submit">
                {saving === 'submit' ? <ButtonSpinner /> : null}
                <ButtonText>{t(saving === 'submit' ? 'common.submitting' : 'checklists.labels.SubmitRun')}</ButtonText>
              </Button>
            </View>
          ) : null}

          {canWitness ? (
            <View className="mt-3" testID="checklist-witness">
              <Text className="text-typography-700">{t('checklists.labels.WitnessInstructions')}</Text>
              <Input className="mt-2">
                <InputField value={attestation} onChangeText={setAttestation} accessibilityLabel={t('checklists.labels.Attestation')} placeholder={t('checklists.labels.Attestation')} testID="checklist-attestation" />
              </Input>
              <Button className="mt-2" isDisabled={busy || !attestation.trim()} onPress={() => void attest()} testID="checklist-attest">
                <ButtonText>{t('checklists.labels.Attest')}</ButtonText>
              </Button>
            </View>
          ) : null}

          {/* Workforce Pro supervisor review of a submitted run (renders nothing without the module, its flags or a review). */}
          {run.IsPreview || run.State === ChecklistRunState.InProgress ? null : <ChecklistReviewPanel completionId={run.Id} onOpenRun={onOpenRun} />}
          <Button variant="outline" className="mt-3" onPress={onClose} testID="checklist-run-dismiss">
            <ButtonText>{t('checklists.ui.close')}</ButtonText>
          </Button>
        </View>
      </KeyboardAwareScrollView>
      <ImageViewer
        source={viewingEvidenceSource}
        caption={viewingEvidence?.name || undefined}
        label={viewingEvidence?.name || t('checklists.labels.Evidence')}
        onClose={() => setViewingEvidence(null)}
        testID="checklist-evidence-viewer"
      />
    </NativeModalScreen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, borderBottomWidth: 1 },
  content: { padding: 16, paddingBottom: 48 },
  full: { width: '100%' },
  framed: { width: '100%', maxWidth: 720, alignSelf: 'center' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  itemHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepper: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  evidence: { width: 240, height: 180 },
});
