// Workforce Pro Tasks (shifts-scheduling-modernization-plan §11.4, SM10a) as the v4 Tasks controller returns them: the module
// access, my tasks by lane, the supervisor board and its counts, one task with its timeline and per-item action flags (`Can`,
// which gate every button — never local role logic, §12.4 rule 7), categories and the member's record work. Every step is a
// conditional write on `Revision` (a stale revision is refused with 409 Conflict) and bumps it by one. A refusal is
// ProblemDetails `{ status, type: "department_task_<Code>", code, IsRedacted }`: 404 TasksUnavailable hides the module, 402
// WorkforceProRequired is read-only after a lapse, 403 ProtectedDataRequired (type `protected_data_required`) needs the ADP
// grant. Values are ints on the wire and never renumber.

/** Open → InProgress (claim or start) → Done → Verified (when the category requires it); Blocked and back; Cancelled. */
export const DepartmentTaskState = { Open: 1, InProgress: 2, Blocked: 3, Done: 4, Verified: 5, Cancelled: 6 } as const;

export const DepartmentTaskPriority = { Low: 1, Normal: 2, High: 3, Urgent: 4 } as const;

/**
 * Who a task is for: one member, or a shared audience any member of which claims it. Crew (an SM3 crew label, e.g. "A") and OnDutyCrew
 * ("*": whoever is on duty for any crew) are read through the rotations at the moment of use.
 */
export const DepartmentTaskAudienceKind = { Person: 1, Role: 2, Group: 3, Unit: 4, Crew: 5, OnDutyCrew: 6 } as const;

/** The OnDutyCrew audience id: whoever is on duty for any crew. */
export const DEPARTMENT_TASK_ANY_CREW = '*';

export const DepartmentTaskSourceKind = { Manual: 0, ChecklistItem: 1, RecordRow: 2, InspectionViolation: 3, Call: 4, Recurrence: 5, FireWatch: 6, Impairment: 7, WellnessFollowUp: 8 } as const;

export const DepartmentTaskCancelKind = { Cancelled: 1, Skipped: 2, Promoted: 3 } as const;

/** The append-only timeline (DepartmentTaskEvents). */
export const DepartmentTaskEventKind = {
  Created: 1,
  Assigned: 2,
  Claimed: 3,
  Released: 4,
  Started: 5,
  Blocked: 6,
  Unblocked: 7,
  Commented: 8,
  FileAdded: 9,
  Completed: 10,
  Returned: 11,
  Verified: 12,
  Cancelled: 13,
  Reopened: 14,
  DueChanged: 15,
  ReminderSent: 16,
  Escalated: 17,
  Promoted: 18,
  OwnerInactive: 19,
} as const;

/** `GetMyTasks?lane=`: assigned to me or claimed by me, unclaimed in my roles / groups / units, created by me. The board is its own route. */
export const DepartmentTaskLane = { Mine: 1, MyAudiences: 2, CreatedByMe: 3 } as const;

/** Why a file is on a task (SM10b): attached to its timeline, or the completion photo. */
export const DepartmentTaskFilePurpose = { Attachment: 1, Completion: 2 } as const;

/** A completion signature level (Core `SignatureLevels`): Attest (1) or StepUp (2). Omni cannot sign: such a task is completed on the web. */
export const DepartmentTaskSignatureLevel = { Attest: 1, StepUp: 2 } as const;

/** Largest task file Core accepts (PNG, JPEG or PDF). */
export const DEPARTMENT_TASK_MAX_FILE_BYTES = 10 * 1024 * 1024;

/** The Tasks v4 envelope: the standard response fields, the payload and the contract version. */
export interface TasksApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
  ContractVersion?: number;
}

/** A list row: operational fields only (no description), so lists never need an ADP grant. */
export interface DepartmentTaskSummary {
  Id: string;
  DisplayNumber?: string | null;
  Title: string;
  CategoryId?: string | null;
  CategoryName?: string | null;
  CategoryColor?: string | null;
  Priority: number;
  State: number;
  /** UTC; may arrive without "Z" (parse with the shared parser). */
  DueOn?: string | null;
  Overdue: boolean;
  AudienceKind: number;
  AudienceId?: string | null;
  AudienceLabel?: string | null;
  ClaimedByUserId?: string | null;
  ClaimedByName?: string | null;
  CreatedBy?: string | null;
  CreatedOn: string;
  SourceKind: number;
  SourceLabel?: string | null;
  /** The only owner became inactive: the board shows "Needs an owner". */
  OwnerInactive: boolean;
  AwaitingVerification: boolean;
  Revision: number;
}

export interface DepartmentTaskTimelineEntry {
  Id: string;
  Kind: number;
  Step: number;
  FromState?: number | null;
  ToState?: number | null;
  ActorUserId?: string | null;
  ActorName?: string | null;
  SubjectUserId?: string | null;
  /** Private text (a comment, a reason): the redaction placeholder when `NoteRedacted`. */
  Note?: string | null;
  NoteRedacted: boolean;
  On: string;
}

/** What the member may do with this task right now (the server's per-item flags). */
export interface DepartmentTaskPermissions {
  CanClaim: boolean;
  CanRelease: boolean;
  CanStart: boolean;
  CanBlock: boolean;
  CanUnblock: boolean;
  CanComplete: boolean;
  CanVerify: boolean;
  CanReturn: boolean;
  CanCancel: boolean;
  CanReopen: boolean;
  CanReassign: boolean;
  CanEdit: boolean;
  CanComment: boolean;
  /** SM10b: attach a file to the timeline. Undefined from servers that predate it. */
  CanAttach?: boolean;
  /** SM10b: promote open work to a Readiness Pro work order (seated manager; web only in Omni). */
  CanPromote?: boolean;
  /** SM10b: skip a recurrence occurrence (seated manager; web only in Omni). */
  CanSkip?: boolean;
}

/** The detail: the summary, the private text (or the redaction placeholder with `PrivateRedacted`), the timeline and `Can`. */
export interface DepartmentTaskDetail {
  Task: DepartmentTaskSummary;
  Description?: string | null;
  CompletionNote?: string | null;
  BlockReason?: string | null;
  CancelNote?: string | null;
  /** Protected department without a grant: the private text above is the redaction placeholder. */
  PrivateRedacted: boolean;
  RequiresVerification: boolean;
  CompletionNoteRequired: boolean;
  CompletedByUserId?: string | null;
  CompletedOn?: string | null;
  VerifiedByUserId?: string | null;
  VerifiedOn?: string | null;
  CancelKind?: number | null;
  PromotedWorkOrderId?: string | null;
  CallId?: number | null;
  /** SM10b: the category asks for a completion photo (Complete then goes as `CompleteWithFile`). */
  CompletionPhotoRequired?: boolean;
  /** SM10b: null, or the signature the category asks for at completion (`DepartmentTaskSignatureLevel`). */
  CompletionSignatureLevel?: number | null;
  CompletionSignatureId?: string | null;
  /** SM10b: files on the task (attachments and the completion photo). */
  Files?: DepartmentTaskFileView[];
  Timeline: DepartmentTaskTimelineEntry[];
  Can: DepartmentTaskPermissions;
}

/** A file on a task (operational metadata; the name is private text and withheld without the ADP grant). */
export interface DepartmentTaskFileView {
  Id: string;
  TaskId: string;
  EventId?: string | null;
  /** `DepartmentTaskFilePurpose`. */
  Purpose: number;
  ContentType: string;
  Size: number;
  ScanState: number;
  /** Scanning is off for the department: stored and marked "Not scanned". */
  NotScanned: boolean;
  FileName?: string | null;
  NameRedacted: boolean;
  CreatedBy?: string | null;
  CreatedOn: string;
}

/** What the member may do in the module. Not offered: every flag false (GetAccess never answers 404). */
export interface DepartmentTaskModuleAccess {
  /** Workforce.Pro and Workforce.Tasks on: the module is visible. */
  Offered: boolean;
  /** Licensed: writes allowed. */
  Writable: boolean;
  /** Read-only after a lapse (reads and export still work). */
  ReadOnly: boolean;
  InDunningGrace: boolean;
  HoldsSeat: boolean;
  HasManagePermission: boolean;
  /** Writable, seated and Manage tasks: the board, assigning to others, verifying. */
  CanManage: boolean;
  IsDepartmentAdmin: boolean;
}

/** The board tiles. */
export interface DepartmentTaskBoardCounts {
  Open: number;
  Overdue: number;
  Blocked: number;
  NeedsOwner: number;
  AwaitingVerification: number;
}

export interface DepartmentTaskPage {
  Items: DepartmentTaskSummary[];
  Total: number;
  Skip: number;
  Take: number;
}

/** An SM3 crew a task can be for (`GET /Tasks/GetCrews`): its label, the shifts it is bound to, and when it works. */
export interface DepartmentTaskCrewChoice {
  Crew: string;
  ShiftNames?: string[] | null;
  OnDutyNow: boolean;
  NextWorkDay?: string | null;
}

/** A Records work assignment shown read only in My tasks (D36): open the record to work on it. */
export interface DepartmentTaskRecordWorkItem {
  AssignmentId: string;
  RecordId: string;
  Purpose?: string | null;
  State: number;
  DueOn?: string | null;
  Label?: string | null;
}

/** A department-defined category with its completion policy (configuration, never protected). */
export interface DepartmentTaskCategory {
  Id: string;
  Name: string;
  Color?: string | null;
  SortOrder: number;
  IsArchived: boolean;
  DefaultPriority: number;
  RequiresVerification: boolean;
  VerifierMustDiffer?: boolean;
  CompletionNoteRequired: boolean;
  CompletionPhotoRequired?: boolean;
  CompletionSignatureLevel?: number | null;
  DueSoonMinutes?: number;
  Revision?: number;
}

/**
 * Create a task. No audience (or Person without an id) is the member's own task (no seat needed); anyone else needs Manage tasks
 * and a seat. `RequestId` (GUID): a resent create returns the task already stored.
 */
export interface TaskCreateInput {
  Title: string;
  Description?: string | null;
  CategoryId?: string | null;
  /** DepartmentTaskPriority; null takes the category's default. */
  Priority?: number | null;
  /** UTC instant. */
  DueOn?: string | null;
  /** DepartmentTaskAudienceKind; null is Person. */
  AudienceKind?: number | null;
  /** The member's user id (Person), or the role, group or unit id as text. */
  AudienceId?: string | null;
  SourceKind?: number | null;
  SourceRef?: string | null;
  SourceLabel?: string | null;
  CallId?: number | null;
  RequestId?: string | null;
}

/** Edit an open task's operational fields and description (its creator or a manager). */
export interface TaskEditInput {
  TaskId: string;
  Title: string;
  Description?: string | null;
  CategoryId?: string | null;
  Priority: number;
  DueOn?: string | null;
  Revision: number;
}

/** One step on a task. `Note` is the block reason, the completion note, the return / cancel / reopen reason. */
export interface TaskCommandInput {
  TaskId: string;
  Revision: number;
  Note?: string | null;
}

export interface TaskReassignInput {
  TaskId: string;
  Revision: number;
  AudienceKind: number;
  AudienceId?: string | null;
}

export interface TaskCommentInput {
  TaskId: string;
  Note: string;
}

/** `GetMyTasks` / `GetBoard` query (states repeat: `states=1&states=2`). */
export interface DepartmentTaskQuery {
  states?: number[];
  categoryId?: string;
  overdueOnly?: boolean;
  skip?: number;
  take?: number;
}
