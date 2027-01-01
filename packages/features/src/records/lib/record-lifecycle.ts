import { type RecordData, RmsLifecyclePreset, RmsRecordState } from '@resgrid/models';

export interface AuthorSteps {
  canSubmitForReview: boolean;
  canFinalize: boolean;
}

/**
 * The step the author may take next (Core `RmsLifecycle.Table`). A quick-entry record is finalized from its draft and never
 * reviewed; the other presets go to review and are finalized by the reviewer. Core answers any other step with a 409. A record
 * without a preset gets both, and the server decides.
 */
export function authorSteps(record: Pick<RecordData, 'State' | 'LifecyclePreset'>): AuthorSteps {
  if (record.State !== RmsRecordState.Draft && record.State !== RmsRecordState.Returned) return { canSubmitForReview: false, canFinalize: false };

  return {
    canSubmitForReview: record.LifecyclePreset !== RmsLifecyclePreset.QuickEntry,
    canFinalize: record.LifecyclePreset === undefined || record.LifecyclePreset === RmsLifecyclePreset.QuickEntry,
  };
}

/** A returned record only becomes a draft again, and so ready to submit, when it is saved. */
export const needsSaveBeforeSubmit = (record: Pick<RecordData, 'State'>): boolean => record.State === RmsRecordState.Returned;
