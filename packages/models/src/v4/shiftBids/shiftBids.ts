// Workforce Pro SM8 bids and seniority (shifts plan §4.16, SM8) as the v4 ShiftBids controller returns it to a bidder: the module access,
// the rounds the member was placed in (their turn first) and one round's turn view (their place, who bids now, their picks, and on their
// turn what is still open: the days of a vacation round or the options of a shift, position or relief round). Running rounds and editing
// seniority are web only. A refusal is ProblemDetails `{ status, type: "shift_bids_<Code>", code }` (SlotsFull adds `fullDays`, local
// dates). Enum values are ints on the wire, append only and never renumbered (Core `ShiftBidEnums.cs`). Local dates ("yyyy-MM-dd", sent
// as a date-time with no zone) are department days: compare and show them by their date part, never moved through UTC.

/** What a round hands out: vacation days (date ranges), a shift (crew), a relief (Kelly) group, or a position (seat) on a shift. */
export const ShiftBidRoundKind = { Vacation: 0, ShiftAssignment: 1, ReliefDay: 2, Position: 3 } as const;

/** Draft (set up, nobody bids) → Scheduled → Running (turns run) ⇄ Paused → Closed, or Cancelled. Bidders see Scheduled onwards. */
export const ShiftBidRoundStatus = { Draft: 0, Scheduled: 1, Running: 2, Paused: 3, Closed: 4, Cancelled: 5 } as const;

/** A bidder's state: waiting for their turn, on their turn, done (picks used or finished early), or skipped with a reason. */
export const ShiftBidderState = { Waiting: 0, OnTurn: 1, Done: 2, Skipped: 3 } as const;

/** A row of the round's append-only ledger: a pick, the bidder finishing (pass), being passed over (skip), or a manager's void. */
export const ShiftBidPickKind = { Pick: 0, Pass: 1, Skip: 2, Void: 3 } as const;

/** Why a pass, skip or void was recorded (codes only, no free text). */
export const ShiftBidReason = {
  None: 0,
  MemberFinished: 1,
  PicksUsed: 2,
  TimedOut: 3,
  SkippedByManager: 4,
  RoundClosed: 5,
  NotAMember: 6,
  VoidedByManager: 7,
  MovedToEnd: 8,
  RoundCancelled: 9,
  FinishedByManager: 10,
} as const;

/** What a pick applied: an approved time-off request, a standing roster change, a relief group, or a standing seat holder. */
export const ShiftBidApplyKind = { None: 0, TimeOff: 1, StandingRoster: 2, ReliefGroup: 3, PositionHolder: 4 } as const;

/** The v4 reply: `Data` plus the contract version (1). */
export interface ShiftBidsApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
  ContractVersion?: number;
}

/** What the member may see and do. Not offered (Workforce.Pro or Workforce.Bids off): every flag false (GetAccess never answers 404). */
export interface ShiftBidModuleAccess {
  Offered: boolean;
  /** Licensed: picks and finishing a turn are accepted (false after a lapse: read only, writes answer 402). */
  Writable: boolean;
  ReadOnly: boolean;
  InDunningGrace: boolean;
  HoldsSeat: boolean;
  IsDepartmentAdmin: boolean;
  /** Manage bids and seniority (managers run rounds on the website). */
  HoldsManagePermission: boolean;
  CanRunRounds?: boolean;
}

/** A round as Core keeps it (the bidder reads it for its rules and window). */
export interface WorkforceBidRound {
  Id: string;
  DepartmentId?: number;
  CreatedOn?: string;
  CreatedBy?: string | null;
  Name: string;
  /** `ShiftBidRoundKind`. */
  Kind: number;
  /** `ShiftBidRoundStatus`. */
  Status: number;
  OrderMode?: number;
  LaneMode?: number;
  AudienceKind?: number;
  AudienceIds?: string | null;
  /** When turns start (UTC); null opens when a manager opens it. */
  OpensOn?: string | null;
  /** The deadline (UTC): bidders still waiting then are skipped. */
  ClosesOn?: string | null;
  /** How long each turn lasts, in minutes. */
  TurnMinutes: number;
  TimeoutBehavior?: number;
  /** Picks each bidder may make in this round. */
  PicksPerMember: number;
  /** Vacation: the first and last day that can be picked (local dates). */
  PeriodStart?: string | null;
  PeriodEnd?: string | null;
  /** Shift, position and relief rounds: the local day the picks take effect. */
  ApplyFrom?: string | null;
  TimeOffTypeId?: number | null;
  /** Vacation: the fewest and most days one pick may take. */
  MinDaysPerPick: number;
  MaxDaysPerPick: number;
  /** Vacation: the most days one member may take across their picks; null for no limit. */
  MaxDaysPerMember?: number | null;
  SlotScope?: number;
  /** Vacation: the most members off per scope per day; null for no limit (then `PlacesLeft` is empty). */
  SlotLimitPerDay?: number | null;
  CountExistingTimeOff?: boolean;
  ReliefRuleId?: number | null;
  Notify?: boolean;
  OpenedOn?: string | null;
  ClosedOn?: string | null;
  CloseReason?: number;
  PausedOn?: string | null;
  UpdatedOn?: string;
  Revision?: number;
  IsDraft?: boolean;
  IsLive?: boolean;
  IsFinished?: boolean;
}

/** One choice of a shift, position or relief round, with the places left (null for no limit). */
export interface BidOptionView {
  OptionId: string;
  /** The shift, group or position name; null for a relief group ("Relief group {ReliefGroup}"). */
  Label?: string | null;
  ShiftId?: number | null;
  GroupId?: number | null;
  ShiftPositionId?: number | null;
  ReliefGroup?: number | null;
  Capacity?: number | null;
  Taken: number;
  PlacesLeft?: number | null;
  /** The viewing bidder may take it now (on their turn, eligible for the seat, places left, not already theirs). */
  CanPick: boolean;
}

/** A bidder: their lane and place, state, picks and the current turn's window. */
export interface BidderView {
  BidderId: string;
  UserId: string;
  Name?: string | null;
  /** The lane key ("all", "shift:12", "group:4"); `LaneLabel` names it. */
  Lane?: string | null;
  LaneLabel?: string | null;
  /** The place in the lane (1 first). */
  Position: number;
  /** `ShiftBidderState`. */
  State: number;
  PicksMade: number;
  PicksRemaining: number;
  TurnStartedOn?: string | null;
  /** When the turn ends (UTC). */
  TurnDueOn?: string | null;
  /** `ShiftBidReason` of the last finish or skip. */
  LastReason: number;
  SeniorityDate?: string | null;
  RankOrder?: number | null;
  ListNumber?: number | null;
  Revision?: number;
}

/** One row of the round's ledger. */
export interface BidPickView {
  PickId: string;
  Sequence: number;
  BidderId: string;
  UserId: string;
  Name?: string | null;
  /** `ShiftBidPickKind`. */
  Kind: number;
  /** `ShiftBidReason`. */
  Reason: number;
  OptionId?: string | null;
  OptionLabel?: string | null;
  /** Vacation: the first and last day (local dates). */
  StartDate?: string | null;
  EndDate?: string | null;
  OnBehalf: boolean;
  /** A manager voided it (what it applied was undone). */
  Voided: boolean;
  VoidsPickId?: string | null;
  /** `ShiftBidApplyKind`. */
  AppliedKind: number;
  AppliedRef?: string | null;
  CreatedOn: string;
}

/** A round in My bid rounds: its window and progress, and the viewing member's place, state and turn. */
export interface BidRoundSummaryView {
  RoundId: string;
  Name: string;
  /** `ShiftBidRoundKind`. */
  Kind: number;
  /** `ShiftBidRoundStatus`. */
  Status: number;
  OpensOn?: string | null;
  ClosesOn?: string | null;
  Bidders: number;
  Finished: number;
  Picks: number;
  IsBidder: boolean;
  MyTurn: boolean;
  /** When the member's turn ends (UTC). */
  MyTurnDueOn?: string | null;
  MyPosition?: number | null;
  /** `ShiftBidderState`. */
  MyState?: number | null;
}

/** A bidder's own view of a round: their place, turn and picks, and what is still open to pick. */
export interface BidTurnView {
  Access?: ShiftBidModuleAccess | null;
  Round: WorkforceBidRound;
  TimeOffTypeName?: string | null;
  Me: BidderView;
  /** The bidders ahead of the member in their lane who have not finished. */
  AheadOfMe: number;
  /** Who is bidding now in the member's lane (name only). */
  NowBidding?: string | null;
  MyTurn: boolean;
  /** Shift, position and relief rounds. */
  Options: BidOptionView[];
  /** Vacation with a daily limit: places left per local day (days without a limit are absent). */
  PlacesLeft: Record<string, number>;
  /** Vacation: the local days with no place left. */
  FullDays: string[];
  MyPicks: BidPickView[];
  /** Vacation: the days the member's live picks take. */
  DaysPicked: number;
}

/** A recorded pick, the bidder after it, and how many labor rule warnings it carries (warnings never block). */
export interface BidPickResult {
  Pick: BidPickView;
  Bidder: BidderView;
  LaborWarnings: number;
}

/**
 * `POST ShiftBids/Pick`: vacation picks send `StartDate`/`EndDate` (local "yyyy-MM-dd"), the other kinds `OptionId`. `RequestId` is the
 * client's idempotency key (≤ 64 characters, one per pick attempt): a resubmit with the same key returns the first pick.
 */
export interface BidPickApiInput {
  RoundId: string;
  OptionId?: string | null;
  StartDate?: string | null;
  EndDate?: string | null;
  /** Managers recording a bidder's choice (web only in the apps). */
  OnBehalfOfUserId?: string | null;
  RequestId?: string | null;
}

/** `POST ShiftBids/FinishTurn`: the member ends their turn with picks left. */
export interface BidTurnApiInput {
  RoundId: string;
  OnBehalfOfUserId?: string | null;
}
