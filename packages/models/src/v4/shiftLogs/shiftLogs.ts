// Workforce Pro SM12 shift log and handover (shifts-scheduling-modernization-plan §11.6) as the v4 ShiftLogs controller returns it: the
// module access, the current and recent logs of the member's crews, a log with its crew, activity digest (references and counts only),
// entries, handover and per-log action flags (`Can`, which gate every button), and each command. Entry text and the handover summary are
// protected Records fields: revealed only with the ADP grant (`TextWithheld` / `SummaryWithheld` otherwise). A refusal is ProblemDetails
// `{ status, type: "shift_log_<Code>", code }`: 404 ShiftLogUnavailable hides the module, 402 WorkforceProRequired is read only after a
// lapse, 403 CrewRequired / CrewLeadRequired / NextCrewRequired / SeatRequired, 409 Conflict / LogFinalized / AlreadySigned /
// AlreadyAcknowledged / HandoverNotSigned. Values are ints on the wire and never renumber.

/** The Records definition a shift log is stored under (Core `ShiftLogRules.DefinitionKey`). */
export const SHIFT_LOG_DEFINITION_KEY = 'workforce-shift-log';

/** Where one log stands (derived on the server). */
export const ShiftLogState = { Open: 1, HandoverSigned: 2, HandoverAcknowledged: 3, Finalized: 4 } as const;

/**
 * What opens a department's logs: a shift's days for a group, one log a day for a group, or one log per tour an SM3 crew works in a
 * group (Crew; the handover goes to the crew that comes on next).
 */
export const ShiftLogAnchorKind = { ShiftGroup: 1, DailyGroup: 2, Crew: 3 } as const;

/** The activity digest's sources (stable keys, stored in frozen logs). */
export const ShiftLogDigestSourceKey = {
  Calls: 'calls',
  UnitStatusChanges: 'unit-status-changes',
  UnitsOutOfService: 'units-out-of-service',
  ChecklistsDone: 'checklists-done',
  ChecklistsMissed: 'checklists-missed',
  TasksDone: 'tasks-done',
  TasksOverdue: 'tasks-overdue',
  TrainingSessions: 'training-sessions',
  InventoryUsage: 'inventory-usage',
  WorkOrdersOpened: 'work-orders-opened',
  WorkOrdersClosed: 'work-orders-closed',
  TasksOpen: 'tasks-open',
  Crew: 'crew',
  HandoverSignoff: 'handover-signoff',
  HandoverAcknowledgement: 'handover-ack',
  /** Readiness Pro fire watches that ran during the log, and impairments in effect (references and times only). */
  FireWatches: 'fire-watches',
  Impairments: 'impairments',
} as const;

/** Most entries a log holds, and the longest entry text (Core's `ShiftLogRules`). */
export const SHIFT_LOG_MAX_ENTRIES = 500;
export const SHIFT_LOG_ENTRY_MAX_LENGTH = 8000;
export const SHIFT_LOG_SUMMARY_MAX_LENGTH = 16000;

/** The shift log v4 envelope: the standard response fields, the payload and the contract version. */
export interface ShiftLogsApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
  ContractVersion?: number;
}

/** What the member may do in the module. Not offered: every flag false (GetAccess never answers 404). */
export interface ShiftLogModuleAccess {
  /** Workforce.Pro and Workforce.ShiftLog on: the module is visible. */
  Offered: boolean;
  Writable: boolean;
  ReadOnly: boolean;
  InDunningGrace: boolean;
  HoldsSeat: boolean;
  IsDepartmentAdmin: boolean;
  /** Department admin or a group admin (manages that group's logs). */
  IsManager: boolean;
  CanManageAnchors?: boolean;
}

export interface ShiftLogSummary {
  Id: string;
  RecordId: string;
  RecordNumber?: string | null;
  AnchorId: string;
  AnchorKind: number;
  ShiftId?: number | null;
  ShiftDayId?: number | null;
  ShiftName?: string | null;
  GroupId: number;
  GroupName?: string | null;
  /** UTC; may arrive without "Z". */
  WindowStartUtc: string;
  WindowEndUtc: string;
  /** `ShiftLogState`. */
  State: number;
  IsCurrent: boolean;
  HandoverSignedByUserId?: string | null;
  HandoverSignedOn?: string | null;
  AcknowledgedByUserId?: string | null;
  AcknowledgedOn?: string | null;
  FinalizedOn?: string | null;
  CrewCount: number;
  Revision: number;
}

export interface ShiftLogEntryView {
  RowKey: string;
  TimeUtc?: string | null;
  Category?: string | null;
  CategoryLabel?: string | null;
  /** Protected text: null with `TextWithheld` when it could not be revealed. */
  Text?: string | null;
  TextWithheld: boolean;
  AuthorUserId?: string | null;
  AuthorName?: string | null;
}

/** What the member may do with this log right now (the server's per-log flags). */
export interface ShiftLogPermissions {
  CanAddEntry: boolean;
  CanEditSummary: boolean;
  CanSignHandover: boolean;
  CanAcknowledge: boolean;
  CanFinalize: boolean;
  CanReopen: boolean;
}

/** One digest line: the source, the item's id, a live label, when, and the web page of the live item (null when it has none). */
export interface ShiftLogDigestLine {
  Source: string;
  Id: string;
  Label?: string | null;
  Time?: string | null;
  UserId?: string | null;
  Path?: string | null;
}

export interface ShiftLogDigestSection {
  Source: string;
  Count: number;
  /** The source could not be read when computed: shown as "unavailable". */
  Unavailable: boolean;
  Lines: ShiftLogDigestLine[];
}

/** A digest as a page shows it: computed live while the log is open, the frozen references once finalized. */
export interface ShiftLogDigestView {
  RecordId: string;
  Kind: string;
  Frozen: boolean;
  WindowStartUtc: string;
  WindowEndUtc: string;
  ComputedOn: string;
  Fingerprint?: string | null;
  Sections: ShiftLogDigestSection[];
}

/** A .NET KeyValuePair as Newtonsoft writes it. */
export interface ShiftLogCategoryOption {
  Key: string;
  Value: string;
}

export interface ShiftLogDetail {
  Log: ShiftLogSummary;
  CrewUserIds: string[];
  /** User id → name for the crew, authors, signer and acknowledger. */
  Names: Record<string, string>;
  Entries: ShiftLogEntryView[];
  /** Protected text: null with `SummaryWithheld` when it could not be revealed. */
  HandoverSummary?: string | null;
  SummaryWithheld: boolean;
  Activity?: ShiftLogDigestView | null;
  OpenTasks?: ShiftLogDigestView | null;
  /** The entry categories the definition offers (key to label). */
  Categories: ShiftLogCategoryOption[];
  Can: ShiftLogPermissions;
  RecordRowVersion: number;
}

export interface ShiftLogAnchorView {
  Id: string;
  Kind: number;
  ShiftId?: number | null;
  ShiftName?: string | null;
  GroupId: number;
  GroupName?: string | null;
  DailyStartMinute?: number | null;
  TimeZoneId?: string | null;
  IsActive: boolean;
  OpensFromUtc: string;
  Revision: number;
}

/** Add a timestamped entry (a crew member or a seated manager). `TimeUtc` empty is now; it must fall inside the log's window (an hour either side). */
export interface ShiftLogEntryApiInput {
  LogId: string;
  TimeUtc?: string | null;
  /** A category key from `ShiftLogDetail.Categories`; empty is "general". */
  Category?: string | null;
  /** The entry text (protected under ADP). */
  Text: string;
}

/** The handover summary of a log (protected text); empty clears it. */
export interface ShiftLogSummaryApiInput {
  LogId: string;
  Summary?: string | null;
}

/** A command on one log (sign the handover, acknowledge it, finalize, reopen). `Statement`: sign only; empty uses the default. */
export interface ShiftLogCommandApiInput {
  LogId: string;
  Statement?: string | null;
}

/** Create (no AnchorId) or edit an anchor (a seated department administrator). */
export interface ShiftLogAnchorApiInput {
  AnchorId?: string | null;
  Kind: number;
  ShiftId?: number | null;
  GroupId: number;
  DailyStartMinute?: number | null;
  IsActive: boolean;
  Revision: number;
}
