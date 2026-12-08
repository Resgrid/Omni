// Shifts SM4 time off (free tier) as the v4 TimeOff controller returns it: the department's time-off types, the member's own
// requests, the request preview and submission, one request with its history and documents, the approver queue and who is off.
// Every action answers 404 while the department's Shifts.TimeOff flag is off. Department-local dates are "yyyy-MM-dd" strings,
// local times "HH:mm" ("24:00" is the end of the day) and moments UTC. Privacy (D14): anyone who is not the member, one of their
// approvers or an Approve Time Off holder sees only that the member is off — the type fields arrive null, files empty and no list
// carries the reason. Values are ints on the wire and never renumber (Core `TimeOffModels.cs`).

/** A request's life: Pending → Approved | Denied; Pending → Withdrawn (the member); Approved → Cancelled. Draft is reserved. */
export const TimeOffRequestState = { Draft: 0, Pending: 1, Approved: 2, Denied: 3, Cancelled: 4, Withdrawn: 5 } as const;

/** What kind of absence a type records (never shown to anyone who may not see the type). */
export const TimeOffCategory = {
  Other: 0,
  Vacation: 1,
  Sick: 2,
  Holiday: 3,
  Comp: 4,
  FamilyMedical: 5,
  InjuryOnDuty: 6,
  Bereavement: 7,
  Military: 8,
  Union: 9,
  Training: 10,
  ReliefKelly: 11,
  Personal: 12,
} as const;

/** One step of a request's history. */
export const TimeOffDecisionOutcome = {
  Submitted: 0,
  Approved: 1,
  Denied: 2,
  Withdrawn: 3,
  Cancelled: 4,
  /** Approved on submission (no approval needed for the type, or under the policy's auto-approve threshold). */
  AutoApproved: 5,
  /** The approver did not decide in time; the backup approvers were told. */
  Escalated: 6,
  /** Sent to the department's approval chain. */
  SentToChain: 7,
  /** Recorded by a supervisor for the member (a sick call) and approved at once. */
  RecordedBySupervisor: 8,
  /** Approved time off ended early (the member came back): the end moved to then. Shown as "Ended early". */
  Edited: 9,
} as const;

/** Why a request could not be sent, attached to, cancelled or decided as asked (Core `TimeOffRefusals`, 0 None). */
export const TimeOffRefusal = {
  None: 0,
  InvalidRequest: 1,
  TypeNotFound: 2,
  NotAMember: 3,
  NotEnoughNotice: 4,
  Blackout: 5,
  TooFarAhead: 6,
  SlotsFull: 7,
  Overlaps: 8,
  ReasonRequired: 9,
  NotAllowed: 10,
  NotPending: 11,
  SelfApproval: 12,
  TooLate: 13,
  TooLong: 14,
  PartialNotAllowed: 15,
  DocumentRequired: 16,
  /** Advanced Data Protection: the private reason, note or document could not be sealed now (try again). */
  ProtectedDataUnavailable: 17,
} as const;

/** The largest document AttachTimeOffFile takes (Core `TimeOffRequestFile.MaxBytes`). */
export const TIME_OFF_FILE_MAX_BYTES = 5 * 1024 * 1024;

/** The widest Who's off window (Core `TimeOffRules.MaxRangeDays`). */
export const TIME_OFF_MAX_RANGE_DAYS = 93;

/** The standard v4 envelope around a time-off payload. A refused write answers `Status: "failure"` with the refusal in `Data`. */
export interface TimeOffApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
}

/** An active type the member can request. */
export interface TimeOffTypeResultData {
  TimeOffTypeId: number;
  Name: string;
  Code?: string | null;
  /** #rrggbb, or null for the default colour. */
  Color?: string | null;
  /** `TimeOffCategory`. */
  Category: number;
  RequiresReason: boolean;
  /** A document must be attached before the request can be approved. */
  RequiresDocumentation: boolean;
  AllowPartialDay: boolean;
  /** Hours between submission and the start; 0 for none. */
  MinNoticeHours: number;
  /** False: approved on submission. */
  RequiresApproval: boolean;
}

/** One request (GetMyTimeOff; the base of the queue rows and the detail). */
export interface TimeOffRequestResultData {
  TimeOffRequestId: number;
  /** Null when the caller may not see the type (D14). */
  TimeOffTypeId?: number | null;
  /** Null when the caller may not see the type (D14): render "Off", never a guessed type. */
  TypeName?: string | null;
  /** Null when the caller may not see the type, or the type uses the default colour. */
  TypeColor?: string | null;
  StartsOnUtc: string;
  /** Exclusive: the start of the local day after the last day, or the end of the partial hours. */
  EndsOnUtc: string;
  /** yyyy-MM-dd (department-local). */
  FirstLocalDate: string;
  /** yyyy-MM-dd (department-local, inclusive). */
  LastLocalDate: string;
  IsPartial: boolean;
  /** Hours taken out of the member's rostered shifts (the window's own length when rostered on none). */
  Hours: number;
  /** Rostered shift days the time off covers. */
  ShiftDays: number;
  /** `TimeOffRequestState`. */
  State: number;
  StateName?: string | null;
  /** A document is attached (false when the caller may not see the request's details). */
  HasDocument: boolean;
  SubmittedOn: string;
  DecidedOn?: string | null;
  /** The caller may cancel this approved time off (CancelTimeOff). */
  CanCancel: boolean;
  /** The caller may withdraw this pending request (CancelTimeOff). */
  CanWithdraw: boolean;
  /** The time off is running and the caller may end it now (EndTimeOffEarly). */
  CanEndEarly: boolean;
}

/** A pending request the caller may decide (GetTimeOffApprovalQueue), oldest first. */
export interface TimeOffApprovalQueueResultData extends TimeOffRequestResultData {
  UserId: string;
  MemberName?: string | null;
}

/** One step in a request's history. */
export interface TimeOffHistoryResultData {
  /** `TimeOffDecisionOutcome`. */
  Outcome: number;
  OutcomeName?: string | null;
  ActorName?: string | null;
  /** Null unless the caller sees the request's details; "REDACTED" when Advanced Data Protection withheld it. */
  Note?: string | null;
  OccurredOn: string;
  /** Decided by an Approve Time Off holder outside the approver chain (audited). */
  OutsideChain: boolean;
}

/** A document attached to a request (download with GetTimeOffFile). */
export interface TimeOffFileResultData {
  TimeOffRequestFileId: number;
  FileName?: string | null;
  ContentType?: string | null;
  Size: number;
  UploadedOn: string;
}

/** One request as the caller may see it (GetTimeOffRequest), with what the caller may do. */
export interface TimeOffRequestDetailResultData extends TimeOffRequestResultData {
  UserId: string;
  MemberName?: string | null;
  /** The caller sees the type, reason, notes and files (the member, their approvers, Approve Time Off holders). */
  SeesDetails: boolean;
  /** Null unless `SeesDetails`; "REDACTED" when Advanced Data Protection withheld it. */
  Reason?: string | null;
  CanApprove: boolean;
  /** Deciding would be outside the approver chain (audited). */
  DecidesOutsideChain: boolean;
  CanAttach: boolean;
  /** The approvals engine request, when the department's approval chain routes it. */
  ApprovalRequestId?: number | null;
  History: TimeOffHistoryResultData[];
  /** Empty unless `SeesDetails`. */
  Files: TimeOffFileResultData[];
}

export interface TimeOffPlacesLeftResultData {
  /** yyyy-MM-dd (department-local). */
  Date: string;
  Places: number;
}

export interface TimeOffRosteredDayResultData {
  ShiftDayId: number;
  ShiftName?: string | null;
  /** Department-local start, yyyy-MM-ddTHH:mm:ss (no offset). */
  LocalStart: string;
  /** Department-local end, yyyy-MM-ddTHH:mm:ss (no offset). */
  LocalEnd: string;
}

/** What a request would do, before it is sent (PreviewTimeOff). */
export interface TimeOffPreviewResultData {
  /** `TimeOffRefusal` (0 None: it can be sent). */
  Refusal: number;
  RefusalName?: string | null;
  StartsOnUtc?: string | null;
  EndsOnUtc?: string | null;
  Hours: number;
  ShiftDays: number;
  /** Approved on submission. */
  AutoApproves: boolean;
  /** Routed to the department's approval chain. */
  UsesApprovalChain: boolean;
  /** Local dates (yyyy-MM-dd) whose limit is already full; submission is refused when any. */
  FullDates: string[];
  /** Local dates with places left under a limit. */
  PlacesLeft: TimeOffPlacesLeftResultData[];
  /** Shift days the member is rostered on in the window. */
  RosteredDays: TimeOffRosteredDayResultData[];
  /** The type needs a document attached before approval. */
  DocumentRequired: boolean;
}

/** The answer to SubmitTimeOff, AttachTimeOffFile, CancelTimeOff, EndTimeOffEarly and DecideTimeOff. */
export interface TimeOffActionResultData {
  Success: boolean;
  /** `TimeOffRefusal` (0 None). */
  Refusal: number;
  RefusalName?: string | null;
  /** The request acted on; null when refused before one existed. */
  TimeOffRequestId?: number | null;
  /** `TimeOffRequestState` afterwards; null when no request came back. */
  State?: number | null;
  StateName?: string | null;
  /** SlotsFull: the local dates (yyyy-MM-dd) that were full. */
  FullDates: string[];
}

/** A member off in a range (GetEmployeesOff): approved time off for everyone; pending and the type only where the caller sees details. */
export interface TimeOffEmployeeOffResultData {
  TimeOffRequestId: number;
  UserId: string;
  MemberName?: string | null;
  GroupId?: number | null;
  GroupName?: string | null;
  StartsOnUtc: string;
  EndsOnUtc: string;
  /** yyyy-MM-dd (department-local). */
  FirstLocalDate: string;
  /** yyyy-MM-dd (department-local, inclusive). */
  LastLocalDate: string;
  IsPartial: boolean;
  /** 1 Pending (approvers only) or 2 Approved. */
  State: number;
  StateName?: string | null;
  /** Null unless the caller sees the request's details (D14). */
  TypeName?: string | null;
  TypeColor?: string | null;
}

/** A request as asked (PreviewTimeOff and SubmitTimeOff). */
export interface TimeOffRequestInput {
  TimeOffTypeId: number;
  /** First department-local date, yyyy-MM-dd. */
  StartDate: string;
  /** Last department-local date (inclusive); empty is StartDate. Ignored for partial requests. */
  EndDate?: string | null;
  IsPartial: boolean;
  /** Partial: HH:mm. */
  FromTime?: string | null;
  /** Partial: HH:mm ("24:00" for the end of the day). */
  ToTime?: string | null;
  /** Private (D14); required by some types. */
  Reason?: string | null;
  /** A supervisor recording time off for another member; empty for the caller's own request. */
  ForUserId?: string | null;
}

export interface CancelTimeOffInput {
  TimeOffRequestId: number;
  /** Private. */
  Note?: string | null;
}

export interface EndTimeOffEarlyInput {
  TimeOffRequestId: number;
}

export interface DecideTimeOffInput {
  TimeOffRequestId: number;
  Approve: boolean;
  /** Private. */
  Note?: string | null;
}
