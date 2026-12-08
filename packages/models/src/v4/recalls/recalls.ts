// Shifts SM5 emergency recall with headcount and deployment availability poll (Core v4 `Recalls`, Models/v4/Recalls/RecallApiModels.cs;
// shifts plan §4.10, VS26, VS28). Free tier, behind the `Shifts.Recall` flag: every route answers 404 while it is off, the Shifts module
// is off or the caller is not an active member. Starting, closing and the console need Start Recall (151) or a department admin (403
// otherwise); every member reads and answers their own recalls. Refusals carry a snake_case `ErrorCode`. Moments are UTC.

/** `RecallKinds`. */
export const RecallKind = { Emergency: 0, DeploymentPoll: 1 } as const;

/** `RecallStatuses`. */
export const RecallStatus = { Open: 0, Closed: 1 } as const;

/** `RecallAnswers`: Coming means Available on a deployment poll; Bounced is "not reached". */
export const RecallAnswer = { Pending: 0, Coming: 1, Cant: 2, NoAnswer: 3, Bounced: 4 } as const;

/** Core's limits (`Recall.MaxMessageLength`, `MaxReportToLength`, `RecallResponse.MaxEtaMinutes`, `RecallLimits`). */
export const RECALL_LIMITS = { messageLength: 250, reportToLength: 200, maxEtaMinutes: 720, maxNeeded: 10000, maxRoles: 50, maxClosesInMinutes: 7 * 24 * 60 } as const;

/** The refusal codes `StartRecall`, `StartDeploymentPoll`, `CloseRecall` and `Respond` send (`RecallsController.ToErrorCode`). */
export const RECALL_ERRORS = [
  'disabled',
  'not_allowed',
  'not_found',
  'invalid_message',
  'invalid_report_to',
  'invalid_group',
  'invalid_roles',
  'invalid_needed',
  'invalid_closes',
  'no_recipients',
  'deployment_not_found',
  'deployment_closed',
  'already_closed',
  'invalid_eta',
  'recall_closed',
  'invalid_request',
] as const;

export type RecallErrorCode = (typeof RECALL_ERRORS)[number];

/** A recall or poll (`RecallResultData`). */
export interface RecallResultData {
  RecallId: number;
  /** `RecallKind`. */
  Kind: number;
  /** `RecallStatus`. */
  Status: number;
  Message?: string | null;
  ReportTo?: string | null;
  GroupId?: number | null;
  RoleIds: number[];
  NeededCount?: number | null;
  DeploymentId?: string | null;
  /** `OutreachChannel` flags the recall may use. */
  Channels: number;
  IncludeOnDuty: boolean;
  Recipients: number;
  StartedOn: string;
  StartedByUserId?: string | null;
  ClosesOn?: string | null;
  ClosedOn?: string | null;
}

/** A recall's headcount: every recipient once, by answer (`RecallHeadcountResultData`). */
export interface RecallHeadcountResultData {
  Recipients: number;
  /** Coming (a poll: available). */
  Coming: number;
  Cant: number;
  Pending: number;
  NoAnswer: number;
  /** Nothing could be delivered. */
  NotReached: number;
  /** Still being sent. */
  Unsent: number;
  Needed?: number | null;
  /** How many more are needed (0 when met or no number was set). */
  Short: number;
}

/** One recipient's answer on the console (`RecallResponseResultData`). */
export interface RecallResponseResultData {
  UserId: string;
  Name?: string | null;
  /** `RecallAnswer`. */
  Answer: number;
  EtaMinutes?: number | null;
  ChannelsSent: number;
  SentOn?: string | null;
  RespondedOn?: string | null;
  /** `OutreachResponseChannel`. */
  ResponseChannel?: number | null;
  /** A poll: already on the deployment's roster. */
  OnDeployment: boolean;
}

/** A recall's console (`GetRecall`, `RecallConsoleResultData`). */
export interface RecallConsoleResultData {
  Recall: RecallResultData;
  Headcount: RecallHeadcountResultData;
  GroupName?: string | null;
  RoleNames: string[];
  DeploymentName?: string | null;
  Responses: RecallResponseResultData[];
}

/** `StartRecall` (or `StartDeploymentPoll`, with `DeploymentId`). */
export interface StartRecallInput {
  /** At most 250 characters; required for a recall. */
  Message: string;
  ReportTo?: string | null;
  GroupId?: number | null;
  RoleIds: number[];
  NeededCount?: number | null;
  /** `OutreachChannel` flags requested (push is always added). */
  Channels: number;
  IncludeOnDuty: boolean;
  ClosesInMinutes?: number | null;
  CallId?: number | null;
  DeploymentId?: string | null;
}

/** `CloseRecall`. */
export interface CloseRecallInput {
  RecallId: number;
  /** Send a stand-down push to the members who said they were coming. */
  StandDown: boolean;
}

/** What a start or close did (`RecallActionResultData`). */
export interface RecallActionResultData {
  Success: boolean;
  /** Empty on success, else a `RecallErrorCode`. */
  ErrorCode?: string | null;
  RecallId?: number | null;
  Recipients: number;
  /** Sent while the request ran; the rest go out within a minute. */
  Sent: number;
}

/** One of the caller's own open recalls with their answer (`GetMyRecalls`, `MyRecallResultData`). */
export interface MyRecallResultData {
  Recall: RecallResultData;
  /** `RecallAnswer`. */
  Answer: number;
  EtaMinutes?: number | null;
  RespondedOn?: string | null;
  /** The answer token (the "RC:{token}" push code carries it). */
  Token: string;
}

/** `Respond`: by the token from the "RC:{token}" push code or by recall id; changeable while the recall is open. */
export interface RecallRespondInput {
  Token?: string | null;
  RecallId?: number | null;
  /** Coming (a poll: available); false: can't come. */
  Coming: boolean;
  /** Minutes until arrival (0–720), Coming only. */
  EtaMinutes?: number | null;
}

/** The answer's result (`RecallRespondResultData`). */
export interface RecallRespondResultData {
  Recorded: boolean;
  /** Empty when recorded, else recall_closed, not_found or invalid_eta. */
  ErrorCode?: string | null;
  RecallId?: number | null;
  /** `RecallKind`. */
  Kind: number;
  ReportTo?: string | null;
}

/** The recalls v4 envelope. */
export interface RecallApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
}
