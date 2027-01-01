import { normalizeDecimalText, parseDecimalText } from '@resgrid/core/utils/decimal-text';
import type { DataError } from '@resgrid/data';
import type { ChecklistAnswer, ChecklistDefinition, ChecklistForm, ChecklistInput, ChecklistItem, ChecklistRun, ChecklistTarget } from '@resgrid/models';

// Checklist run form helpers (Responder baseline, identical in Unit). Presentation only: the server scores and
// validates every submission again.

/** ChecklistItem.Type values. */
export const ChecklistItemType = {
  PassFail: 0,
  YesNo: 1,
  Checkbox: 2,
  Number: 3,
  Quantity: 4,
  Text: 5,
  Choice: 6,
  Date: 7,
  Photo: 8,
  Signature: 9,
} as const;

/** ChecklistAnswer.Status values. */
export const ChecklistAnswerStatus = { Unanswered: 0, Answered: 1, NotApplicable: 2 } as const;

/** ChecklistRun.State values. */
export const ChecklistRunState = { InProgress: 0, AwaitingWitness: 1, Submitted: 2 } as const;

const isNumberItem = (item: ChecklistItem): boolean => item.Type === ChecklistItemType.Number || item.Type === ChecklistItemType.Quantity;

/** Both limits known: in an item that cannot reach a thousand, a comma is a decimal comma. */
const numberOptions = (item: ChecklistItem) => ({ largest: item.Minimum != null && item.Maximum != null ? Math.max(Math.abs(item.Minimum), Math.abs(item.Maximum)) : undefined });

/** An answered number item whose text is not a number the server accepts (a quantity is never negative). */
export const isInvalidNumberAnswer = (item: ChecklistItem, answer?: ChecklistAnswer): boolean => {
  if (!isNumberItem(item) || answer?.Status !== ChecklistAnswerStatus.Answered) return false;
  const value = parseDecimalText(answer.Value, numberOptions(item));

  return value === null || (item.Type === ChecklistItemType.Quantity && value < 0);
};

/** The answers with every number written the way the server reads it ("7,5" → "7.5"); other answers are as they were. */
export const withServerNumbers = (form: ChecklistForm, answers: ChecklistAnswer[]): ChecklistAnswer[] => {
  const numberItems = new Map(form.Sections.flatMap((section) => section.Items.filter(isNumberItem).map((item) => [item.Id, item] as const)));

  return answers.map((answer) => {
    const item = numberItems.get(answer.ItemId);
    const value = item && answer.Status === ChecklistAnswerStatus.Answered ? normalizeDecimalText(answer.Value, numberOptions(item)) : null;

    return value === null ? answer : { ...answer, Value: value };
  });
};

/** Items shown for the current answers: a conditional item appears only when its controlling item is shown and answered with the value. */
export const visibleChecklistItems = (form: ChecklistForm, typed: ChecklistAnswer[]): ChecklistItem[] => {
  const answers = withServerNumbers(form, typed);
  const visible = new Set<string>();

  return form.Sections.flatMap((section) => section.Items).filter((item) => {
    const condition = item.VisibleWhen;
    const answer = condition ? answers.find((candidate) => candidate.ItemId === condition.ItemId) : undefined;
    const show = !condition || (visible.has(condition.ItemId) && answer?.Status === ChecklistAnswerStatus.Answered && answer.Value === condition.EqualsValue);

    if (show) visible.add(item.Id);

    return show;
  });
};

export const isChecklistRequired = (item: ChecklistItem, answers: ChecklistAnswer[]): boolean =>
  item.Required || (!!item.RequiredWhen && answers.some((answer) => answer.ItemId === item.RequiredWhen?.ItemId && answer.Status === ChecklistAnswerStatus.Answered && answer.Value === item.RequiredWhen.EqualsValue));

export const checklistFailed = (item: ChecklistItem, answer?: ChecklistAnswer): boolean => {
  if (answer?.Status !== ChecklistAnswerStatus.Answered) return false;

  if (item.Type === ChecklistItemType.PassFail) return answer.Value === 'fail';

  if (item.Type === ChecklistItemType.YesNo || item.Type === ChecklistItemType.Checkbox || item.Type === ChecklistItemType.Choice) return answer.Value !== item.PassingValue;

  if (isNumberItem(item)) {
    const n = parseDecimalText(answer.Value, numberOptions(item));

    return n === null || (item.Minimum != null && n < item.Minimum) || (item.Maximum != null && n > item.Maximum);
  }

  return false;
};

/** Choice buttons for an item: `[value, translation key | literal option]`; `literal` marks department option text. */
export const answerChoices = (item: ChecklistItem): { value: string; labelKey: string | null; literal: string | null }[] => {
  switch (item.Type) {
    case ChecklistItemType.PassFail:
      return [
        { value: 'pass', labelKey: 'checklists.labels.Pass', literal: null },
        { value: 'fail', labelKey: 'checklists.labels.Fail', literal: null },
      ];
    case ChecklistItemType.YesNo:
      return [
        { value: 'true', labelKey: 'checklists.labels.Yes', literal: null },
        { value: 'false', labelKey: 'checklists.labels.No', literal: null },
      ];
    case ChecklistItemType.Checkbox:
      return [
        { value: 'true', labelKey: 'checklists.labels.Checked', literal: null },
        { value: 'false', labelKey: 'checklists.labels.Unchecked', literal: null },
      ];
    case ChecklistItemType.Choice:
      return item.Options.map((option) => ({ value: option, labelKey: null, literal: option }));
    default:
      return [];
  }
};

/**
 * The answers after one change: hidden answers are dropped so a stale branch of a conditional form is never submitted.
 */
export const applyAnswer = (form: ChecklistForm, answers: ChecklistAnswer[], itemId: string, patch: Partial<ChecklistAnswer>): ChecklistAnswer[] => {
  const current = answers.find((answer) => answer.ItemId === itemId);
  const changed = [...answers.filter((answer) => answer.ItemId !== itemId), { ...current, ItemId: itemId, Status: current?.Status ?? ChecklistAnswerStatus.Answered, ...patch }];
  const visible = new Set(visibleChecklistItems(form, changed).map((item) => item.Id));

  return changed.filter((answer) => visible.has(answer.ItemId));
};

/** Shown number items whose text is not a number: the server refuses the whole run for one, saved or submitted. */
export const invalidNumberAnswers = (form: ChecklistForm, input: ChecklistInput): ChecklistItem[] =>
  visibleChecklistItems(form, input.Answers).filter((item) =>
    isInvalidNumberAnswer(
      item,
      input.Answers.find((candidate) => candidate.ItemId === item.Id)
    )
  );

/** Required, visible items still unanswered (and N/A without a reason, failures without a required note, and text that is not a number). */
export const missingAnswers = (form: ChecklistForm, typed: ChecklistInput): ChecklistItem[] => {
  const input = { ...typed, Answers: withServerNumbers(form, typed.Answers) };

  return visibleChecklistItems(form, input.Answers).filter((item) => {
    const answer = input.Answers.find((candidate) => candidate.ItemId === item.Id);

    if (isInvalidNumberAnswer(item, answer)) return true;

    if (answer?.Status === ChecklistAnswerStatus.NotApplicable) return !answer.NotApplicableReason?.trim();

    if (item.RequireNoteOnFail && checklistFailed(item, answer) && !answer?.Note?.trim()) return true;

    return isChecklistRequired(item, input.Answers) && answer?.Status !== ChecklistAnswerStatus.Answered;
  });
};

/**
 * Where one item stands while the run is filled in: `open` (not answered), `attention` (answered, but the run cannot be submitted
 * with it: text that is not a number, N/A without a reason, a failure without its note), `passed` / `failed` (the answer checked
 * against the item's passing value or limits), `answered` (nothing to check it against) or `notApplicable`.
 */
export type ChecklistItemProgress = 'open' | 'attention' | 'passed' | 'failed' | 'answered' | 'notApplicable';

const UNCHECKED_TYPES: ReadonlySet<number> = new Set([ChecklistItemType.Text, ChecklistItemType.Date, ChecklistItemType.Photo, ChecklistItemType.Signature]);

export const checklistItemProgress = (item: ChecklistItem, answer: ChecklistAnswer | undefined, missing: ReadonlySet<string>): ChecklistItemProgress => {
  const isAnswered = answer?.Status === ChecklistAnswerStatus.Answered;
  const isNotApplicable = answer?.Status === ChecklistAnswerStatus.NotApplicable;

  if (!isAnswered && !isNotApplicable) return 'open';

  if (missing.has(item.Id)) return 'attention';

  if (isNotApplicable) return 'notApplicable';

  if (UNCHECKED_TYPES.has(item.Type)) return 'answered';

  return checklistFailed(item, answer) ? 'failed' : 'passed';
};

export interface ChecklistItemState {
  item: ChecklistItem;
  progress: ChecklistItemProgress;
}

export interface ChecklistProgressSummary {
  states: ChecklistItemState[];
  /** Items answered (or N/A) with nothing left to fix. */
  done: number;
  /** Nothing required is missing: the run can be submitted. */
  isReady: boolean;
}

/** Every shown item with where it stands, and whether the run can be submitted as it is. */
export const checklistProgress = (form: ChecklistForm, input: ChecklistInput): ChecklistProgressSummary => {
  const missing = new Set(missingAnswers(form, input).map((item) => item.Id));

  const states = visibleChecklistItems(form, input.Answers).map((item) => ({
    item,
    progress: checklistItemProgress(
      item,
      input.Answers.find((answer) => answer.ItemId === item.Id),
      missing
    ),
  }));

  return { states, done: states.filter(({ progress }) => progress !== 'open' && progress !== 'attention').length, isReady: states.length > 0 && missing.size === 0 };
};

/**
 * A local, not-yet-started run for an on-demand definition (legacy `startDefinition`): the client GUID is the run id
 * the server adopts when the run is first saved, so a retried start never creates a second run.
 */
export const localRunForDefinition = (definition: ChecklistDefinition, target: ChecklistTarget, id: string, userId: string, isProtected: boolean, now: string): ChecklistRun => ({
  Id: id,
  DefinitionId: definition.Id,
  OccurrenceId: null,
  VersionId: definition.VersionId,
  VersionNumber: definition.VersionNumber,
  Revision: 0,
  State: ChecklistRunState.InProgress,
  IsProtected: isProtected,
  IsPreview: true,
  CanEdit: true,
  CreatedBy: userId,
  UpdatedOn: now,
  Form: definition.PublishedForm,
  Target: target,
  Input: { Revision: 0, Answers: [] },
  Files: [],
});

/** The `checklists.errors.<key>` for a data-layer failure (legacy `checklistError`). */
export const checklistErrorKey = (error: DataError | null | undefined): string | null => {
  if (!error) return null;

  if (error.problemType === 'step_up_required' || error.problemType === 'grant_expired' || error.problemType === 'protected_data_required') return 'locked';

  switch (error.code) {
    case 'unauthorized':
    case 'forbidden':
    case 'not_found':
      return 'denied';
    case 'conflict':
      return 'conflict';
    case 'rejected':
      return 'validation';
    case 'network':
    case 'timeout':
      return 'offline';
    default:
      return 'retry';
  }
};
