// Workforce Pro SM11 Supervisor review (shifts-scheduling-modernization-plan §11.5) as the v4 Reviews controller returns it: the
// "My reviews" inbox (a read model over each module's own queue, every lane keeping that module's gate), a checklist run's review
// with its history and per-item action flags (`CanAcknowledge`, `CanApprove`, `CanReturn` gate every button), the reviewer's
// decisions, batch acknowledge, the submitter's correction run and a checklist's review policy. Each decision is a conditional
// write on the review's `Revision` (409 Conflict when it moved). A refusal is ProblemDetails `{ status, type:
// "department_task_<Code>", code, IsRedacted }` like Tasks: 404 ReviewsUnavailable hides the module, 402 WorkforceProRequired is
// read only after a lapse, 403 SeatRequired / SeparationOfDuties / SubmitterOnly, 409 Conflict / ReviewClosed / ReviewNotReturned.
// Values are ints on the wire and never renumber.

import type { DepartmentTaskTimelineEntry } from '../tasks';

/** None (nothing changes until a department turns it on), FailedOnly (runs with a failed item), All runs. */
export const ChecklistReviewPolicyKind = { None: 0, FailedOnly: 1, All: 2 } as const;

/** Who reviews: a personnel role, a group's admins, one named member, or the lead of an SM3 crew on duty (CrewLead, read at the moment of use). */
export const ChecklistReviewerKind = { Role: 1, GroupAdmins: 2, Person: 3, CrewLead: 4 } as const;

/** Pending (waiting on a reviewer), Acknowledged (clean run, noted), Returned (sent back for a correction run), Approved. */
export const ChecklistReviewState = { Pending: 1, Acknowledged: 2, Returned: 3, Approved: 4 } as const;

/** The review log (`ChecklistReviewView.Actions[].Kind`). */
export const ChecklistReviewActionKind = { Requested: 1, Acknowledged: 2, Returned: 3, Approved: 4, Reminded: 5, Escalated: 6, CorrectionLinked: 7, Overdue: 8 } as const;

/** One lane of the "My reviews" inbox. */
export const ReviewInboxLane = {
  ChecklistRuns: 1,
  TaskVerification: 2,
  RecordsReviews: 3,
  WorkOrdersAwaitingClose: 4,
  TrainingSubmissions: 5,
  ShiftLogs: 6,
  TradeApprovals: 7,
  ApprovalRequests: 8,
  /** Readiness Pro fire watches whose monitoring is over, waiting to be closed (items open the watch). */
  FireWatchCloseOuts: 9,
} as const;

/** The Reviews v4 envelope: the standard response fields, the payload and the contract version. */
export interface ReviewsApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
  ContractVersion?: number;
}

/** The review of one submitted completion (operational: ids, states, people, times, counts). */
export interface ChecklistReview {
  Id: string;
  DepartmentId?: number;
  CompletionId: string;
  DefinitionId?: string | null;
  VersionId?: string | null;
  OccurrenceId?: string | null;
  SubmitterUserId?: string | null;
  SubmittedOn?: string | null;
  FailedItemCount: number;
  Policy: number;
  ReviewerKind: number;
  ReviewerId?: string | null;
  AllowSubmitterReview?: boolean;
  /** Approve needs a signature at this level (null: none). */
  ApprovalSignatureLevel?: number | null;
  State: number;
  /** UTC; may arrive without "Z". */
  DueOn?: string | null;
  ReviewedByUserId?: string | null;
  ReviewedOn?: string | null;
  SignatureId?: string | null;
  /** This review's run corrects an earlier returned run (the returned completion's id). */
  CorrectsCompletionId?: string | null;
  /** On a Returned review: the correction run started for it. */
  CorrectedByCompletionId?: string | null;
  UpdatedOn?: string | null;
  Revision: number;
}

/** The review panel of a completion: the review, its log (notes redacted without the ADP grant) and what the member may do. */
export interface ChecklistReviewView {
  Review: ChecklistReview;
  ReviewedByName?: string | null;
  Actions: DepartmentTaskTimelineEntry[];
  CanAcknowledge: boolean;
  CanApprove: boolean;
  CanReturn: boolean;
  /** Protected department without a grant: the notes in `Actions` are the redaction placeholder. */
  PrivateRedacted: boolean;
}

export interface ReviewInboxItem {
  Lane: number;
  /** The lane's own id: the review id (checklist runs), the task, record, work order, trade or approval id. */
  Id: string;
  /** An operational label (checklist name and target, task number and title, record number). */
  Label?: string | null;
  SubmittedByUserId?: string | null;
  SubmittedByName?: string | null;
  SubmittedOn?: string | null;
  DueOn?: string | null;
  Overdue: boolean;
  FailedItemCount: number;
  /** The web page that handles the item (relative to the site root). */
  Path?: string | null;
}

export interface ReviewInboxLaneView {
  Lane: number;
  Count: number;
  Items: ReviewInboxItem[];
  /** The module's own full list on the web when the lane shows only the first items. */
  MorePath?: string | null;
}

export interface ReviewInbox {
  Lanes: ReviewInboxLaneView[];
}

/** A checklist's review policy (Revision 0 and Policy None when it has none). */
export interface ChecklistReviewPolicy {
  Id?: string | null;
  DefinitionId: string;
  Policy: number;
  ReviewerKind: number;
  ReviewerId?: string | null;
  DueMinutes: number;
  AllowSubmitterReview: boolean;
  ApprovalSignatureLevel?: number | null;
  Revision: number;
}

/** Acknowledge, approve or return one review at the revision read. `Note` is required to return (stored protected). */
export interface ReviewDecisionInput {
  ReviewId: string;
  Revision: number;
  Note?: string | null;
  /** The signature record made for this review when its policy asks for one (approve). */
  SignatureId?: string | null;
}

/** Acknowledge several clean runs at once (at most 200; runs with a failed item are skipped). */
export interface ReviewBatchInput {
  ReviewIds: string[];
}

export interface ReviewBatchResult {
  Acknowledged: number;
}

/** The submitter of a returned run starts (or reopens) its correction run. */
export interface ReviewCorrectionInput {
  ReviewId: string;
}

/** The correction run to open (a checklist completion id). */
export interface ReviewCorrectionResult {
  CompletionId: string;
}

/** Save a checklist's review policy. Revision 0 creates. */
export interface ReviewPolicySaveInput {
  DefinitionId: string;
  Policy: number;
  ReviewerKind: number;
  ReviewerId?: string | null;
  DueMinutes: number;
  AllowSubmitterReview: boolean;
  ApprovalSignatureLevel?: number | null;
  Revision: number;
}
