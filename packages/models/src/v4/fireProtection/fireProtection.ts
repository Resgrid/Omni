// Fire protection (Industrial ERT G3, Readiness Pro + flag Readiness.FireWatch) as the v4 FireProtection controller returns
// it: the impairment register (read only on phones, edited on the web) and timed-round fire watches. Every action answers
// the standard v4 envelope; a refusal is ProblemDetails `{ status, type: "fire_protection_<Code>", title }` where `title`
// is already localized for the member. With the module off for the department every endpoint answers 404 (402 when the
// Readiness Pro add-on is missing). Values are ints on the wire and never renumber.

export const FireImpairmentKind = { Planned: 1, Emergency: 2 } as const;

/** Planned (authorized, not shut off yet), Active (out of service), Suspended (back in service between work periods), Restored, Cancelled. */
export const FireImpairmentState = { Planned: 1, Active: 2, Suspended: 3, Restored: 4, Cancelled: 5 } as const;

/** The measure recorded for an impairment over its threshold (NFPA 25 ch. 15). */
export const FireImpairmentMeasure = { None: 0, FireWatch: 1, Evacuation: 2, OtherApproved: 3 } as const;

/** Precaution flags (bit values). */
export const FireImpairmentPrecaution = {
  HotWorkProhibited: 1,
  ExtraExtinguishers: 2,
  StandbyHose: 4,
  OccupantsNotified: 8,
  AreaPatrolled: 16,
  ValvesTagged: 32,
  CombustiblesLimited: 64,
} as const;

export const FireProtectionSystemType = {
  SprinklerZone: 1,
  SprinklerRiser: 2,
  FireAlarm: 3,
  FirePump: 4,
  Standpipe: 5,
  SpecialSuppression: 6,
  Detection: 7,
  FireDoors: 8,
  WaterSupply: 9,
  Other: 99,
} as const;

export const FireNotificationParty = { FireDepartment: 1, Insurer: 2, AlarmMonitoring: 3, Internal: 4, Occupants: 5 } as const;
export const FireNotificationPhase = { ShutOff: 1, Restoration: 2 } as const;

export const FireWatchKind = { PostHotWork: 1, Impairment: 2, Standby: 3 } as const;
export const FireWatchSource = { Standalone: 0, Permit: 1, Impairment: 2, Call: 3 } as const;
export const FireWatchState = { Active: 1, Closed: 2, Cancelled: 3 } as const;
export const FireWatchRoundMethod = { Scan: 1, Gps: 2, Attestation: 3 } as const;
export const FireWatchObservation = { AllClear: 1, IssueFound: 2 } as const;

export const FireWatchEventKind = {
  Started: 1,
  RoundMissed: 2,
  Escalated: 3,
  HandoverOffered: 4,
  HandoverAccepted: 5,
  WatcherAssigned: 6,
  WatcherAccepted: 7,
  Closed: 8,
  Cancelled: 9,
  IssueReported: 10,
} as const;

/** Shared by every fire protection row (Core `ReadinessRow`). */
interface FireProtectionRow {
  Id: string;
  DepartmentId?: number;
  CreatedOn?: string | null;
  CreatedBy?: string | null;
}

export interface FireImpairment extends FireProtectionRow {
  Title?: string | null;
  Kind: number;
  State: number;
  /** Building, floor or zone (free text). */
  Area?: string | null;
  CoordinatorUserId?: string | null;
  /** The red-tag (or insurer permit) number. */
  TagNumber?: string | null;
  PlannedStartOn?: string | null;
  ExpectedRestoreOn?: string | null;
  StartedOn?: string | null;
  RestoredOn?: string | null;
  /** Out-of-service minutes in any rolling 24 hours that need a recorded measure (preset 600). */
  ThresholdMinutes: number;
  ThresholdExceededOn?: string | null;
  Measure: number;
  /** `FireImpairmentPrecaution` flags. */
  Precautions: number;
  FireWatchId?: string | null;
  WorkOrderId?: string | null;
  Revision: number;
}

export interface FireImpairmentSystem extends FireProtectionRow {
  FireImpairmentId?: string | null;
  SystemType: number;
  /** The system's name on site ("Riser 2"). */
  Label?: string | null;
  InventoryAssetId?: string | null;
}

export interface FireImpairmentInterval {
  StartedOn: string;
  EndedOn?: string | null;
}

export interface FireImpairmentNotification extends FireProtectionRow {
  Party: number;
  Phase: number;
  Method: number;
  NotifiedOn?: string | null;
  ContactName?: string | null;
  Reference?: string | null;
}

export interface FireNotificationRequirement {
  Party: number;
  Phase: number;
  /** The notification that satisfied it; null while it is still owed. */
  Done?: FireImpairmentNotification | null;
}

export interface FireImpairmentSummary {
  Impairment: FireImpairment;
  /** Number of systems out of service. */
  Systems: number;
  RollingMinutes: number;
  OverThreshold: boolean;
  /** Over the threshold with no measure recorded. */
  NeedsMeasure: boolean;
}

export interface FireWatch extends FireProtectionRow {
  FireWatchTypeId?: string | null;
  Title?: string | null;
  Area?: string | null;
  Kind: number;
  Source: number;
  RmsPermitId?: string | null;
  FireImpairmentId?: string | null;
  CallId?: number | null;
  /** The hot-work operator (never a watcher on the same watch). */
  OperatorUserId?: string | null;
  State: number;
  StartedOn: string;
  /** End of the watch proper; null for an open-ended watch. */
  MinimumEndOn?: string | null;
  /** End of the monitoring period (rounds stay due until then); null for an open-ended watch. */
  MonitoringEndOn?: string | null;
  RoundIntervalMinutes: number;
  GraceMinutes: number;
  StepMinutes: number;
  /** When the next round falls due; null when no more rounds are due. */
  NextRoundDueOn?: string | null;
  /** When the overdue round became missed (due + grace); null while none is missed. */
  MissedSince?: string | null;
  EscalationStep: number;
  LastRoundOn?: string | null;
  Rounds: number;
  MissedRounds: number;
  /** Every labelled checkpoint must be scanned; attestation alone is refused. */
  RequireScan: boolean;
  ClosedOn?: string | null;
  ClosedBy?: string | null;
  Revision: number;
}

export interface FireWatchSummary {
  Watch: FireWatch;
  /** Names of the accepted watchers. */
  Watchers: string[];
  Overdue: boolean;
  /** The member is an active watcher (accepted or waiting to accept). */
  Mine: boolean;
  /** The member has been assigned (or offered a handover) and has not accepted yet. */
  PendingForMe: boolean;
}

export interface FireWatchType extends FireProtectionRow {
  Name?: string | null;
  Kind: number;
  MinimumMinutes: number;
  MonitoringMinutes: number;
  RoundIntervalMinutes: number;
  GraceMinutes: number;
  StepMinutes: number;
  RequireScan: boolean;
}

export interface FireWatchWatcher {
  Id: string;
  UserId: string;
  /** Set on a handover offer: who hands the watch over. */
  HandoverFromUserId?: string | null;
  /** The acknowledgement; null while the assignment waits for acceptance. */
  AcceptedOn?: string | null;
  EndedOn?: string | null;
}

export interface FireWatchCheckpoint {
  Id: string;
  Sequence: number;
  Name?: string | null;
  /** The scan label on the checkpoint; null for a checkpoint confirmed by hand only. */
  LabelId?: string | null;
}

export interface FireWatchRound {
  Id: string;
  FireWatchId?: string | null;
  Sequence: number;
  DueOn?: string | null;
  /** Server receipt time. */
  PerformedOn: string;
  /** The device's own time when the round was done (offline rounds sync later). */
  DeviceRecordedOn?: string | null;
  PerformedBy?: string | null;
  Method: number;
  Observation: number;
  CheckpointsScanned: number;
  CheckpointsTotal: number;
  RecordedOffline: boolean;
  Late: boolean;
  RequestId?: string | null;
}

export interface FireWatchEvent {
  Id: string;
  Kind: number;
  Step: number;
  DueOn?: string | null;
  Recipients: number;
  SubjectUserId?: string | null;
  CreatedOn?: string | null;
}

export interface FireWatchView {
  Watch: FireWatch;
  Type?: FireWatchType | null;
  Watchers: FireWatchWatcher[];
  Checkpoints: FireWatchCheckpoint[];
  Rounds: FireWatchRound[];
  Events: FireWatchEvent[];
  CanManage: boolean;
  IsWatcher: boolean;
  HasPendingAssignment: boolean;
  CanRecord: boolean;
  CanClose: boolean;
  Overdue: boolean;
  /** Display names by user id. */
  Names: Record<string, string>;
  /** Scan codes by checkpoint label id. */
  LabelCodes: Record<string, string>;
}

export interface FireImpairmentView {
  Impairment: FireImpairment;
  Systems: FireImpairmentSystem[];
  Intervals: FireImpairmentInterval[];
  Notifications: FireImpairmentNotification[];
  Requirements: FireNotificationRequirement[];
  RollingMinutes: number;
  TotalMinutes: number;
  ReachesThresholdOn?: string | null;
  OverThreshold: boolean;
  NeedsMeasure: boolean;
  Watch?: FireWatch | null;
  CanManage: boolean;
  Names: Record<string, string>;
}

export interface FireProtectionBoard {
  Impairments: FireImpairmentSummary[];
  Watches: FireWatchSummary[];
  CanManage: boolean;
  ImpairedSystems: number;
  OverThreshold: number;
  OverdueWatches: number;
  WatchesWithoutWatcher: number;
}

/** `POST FireProtection/AcceptWatch | HandOver | CloseWatch`. */
export interface FireWatchCommandInput {
  WatchId: string;
  /** CloseWatch: the revision the member saw (409 `ChangedSinceLoaded` when it moved on). */
  Revision?: number;
  /** HandOver: the member taking the watch over. */
  UserId?: string;
}

/** `POST FireProtection/RecordRound`. A resent RequestId returns the stored round (safe for offline replay). */
export interface FireWatchRoundInput {
  WatchId: string;
  /** A GUID made on the device; the outbox event id. */
  RequestId: string;
  Method: number;
  Observation: number;
  /** Scanned label codes. */
  LabelCodes: string[];
  /** Checkpoints confirmed by hand. */
  CheckpointIds: string[];
  /** ISO UTC: when the round was done on the device. */
  DeviceRecordedOn: string;
  RecordedOffline: boolean;
  Latitude?: number | null;
  Longitude?: number | null;
}

export interface FireProtectionResult<T> {
  Data: T;
  Status?: string | null;
  PageSize?: number;
  ContractVersion?: number;
}
