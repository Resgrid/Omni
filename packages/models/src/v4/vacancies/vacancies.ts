// Shifts SM5 vacancies and first-come callbacks (Core v4 `Vacancies`, Models/v4/Vacancies/VacancyApiModels.cs; shifts plan §4.10). Free
// tier, behind the `Shifts.Vacancies` flag: every route answers 404 while it is off (or while the Shifts module is). Moments are UTC.
// Offer tokens are secrets: a member sees only their own (My offers); managers never see them. Writes answer HTTP 200 with
// `Status: "failure"` and the refusal in `Data` (a snake_case `Error`, or the offer answer's `Outcome`). Values never renumber.

/** `VacancyCauses`: why the seat is open. */
export const VacancyCause = { Absence: 0, Understaffed: 1, Deployment: 2, Upstaff: 3, Event: 4 } as const;

/** `VacancySources`: who opened it. */
export const VacancySource = { Manual: 0, Analyzer: 1, TimeOff: 2, Deployment: 3 } as const;

/** `VacancyStatuses`: Open → Offering (a callback runs) → Filled; Cancelled or Expired end it unfilled. */
export const VacancyStatus = { Open: 0, Offering: 1, Filled: 2, Cancelled: 3, Expired: 4 } as const;

/** `VacancyFillMethods`. */
export const VacancyFillMethod = { Offer: 0, Manual: 1, ForcedHire: 2 } as const;

/** `VacancyReasonCodes`: why a vacancy was cancelled, a callback stopped or a seat filled by hand (None is never sent by the app). */
export const VacancyReasonCode = { None: 0, NoLongerNeeded: 1, CoveredAnotherWay: 2, CreatedInError: 3, MemberReturned: 4, ShiftChanged: 5, SupervisorAssigned: 6, Other: 99 } as const;

/** `VacancyCampaignStatuses`. */
export const VacancyCampaignStatus = { Running: 0, Filled: 1, Stopped: 2, Exhausted: 3, CapReached: 4, Expired: 5 } as const;

/** `VacancyOfferStatuses` (Bid and NotAwarded: Workforce Pro SM6 overtime postings). */
export const VacancyOfferStatus = { Queued: 0, Sent: 1, Accepted: 2, Declined: 3, NoAnswer: 4, Bounced: 5, Skipped: 6, Withdrawn: 7, TooLate: 8, Bid: 9, NotAwarded: 10 } as const;

/** `VacancySkipReasons`: why a member was left out of a callback. */
export const VacancySkipReason = { None: 0, NotQualified: 1, NotRested: 2, OnLeave: 3, Conflict: 4, Excluded: 5, Unavailable: 6, NoChannel: 7, Exempt: 8, OutrankedBid: 9 } as const;

/** `VacancyCampaignModes`: first valid accept (SM5), or Workforce Pro SM6 ranked (by list order) and posting (accepting records a bid). */
export const VacancyCampaignMode = { FirstValidAccept: 0, Ranked: 1, Posting: 2 } as const;

/** `OutreachChannels` flags (vacancy callbacks and recalls): push is always kept. */
export const OutreachChannel = { None: 0, Push: 1, Sms: 2, Voice: 4, Email: 8 } as const;

/** `OutreachResponseChannels`: how an answer came in. */
export const OutreachResponseChannel = { Push: 0, Sms: 1, Voice: 2, Web: 3, Omni: 4, Api: 5 } as const;

/** `OfferResponseOutcomes` as the snake_case codes `RespondToOffer` sends (bid_recorded: a Workforce Pro posting took the bid). */
export const OFFER_RESPONSE_OUTCOMES = ['filled', 'declined', 'too_late', 'expired', 'already_answered', 'not_found', 'blocked', 'conflict', 'bid_recorded'] as const;

export type OfferResponseOutcomeCode = (typeof OFFER_RESPONSE_OUTCOMES)[number];

/** `VacancyErrors` as the snake_case codes the writes and the preview send. */
export const VACANCY_ERRORS = [
  'disabled',
  'not_allowed',
  'not_found',
  'invalid_window',
  'invalid_seat',
  'invalid_cause',
  'invalid_reason',
  'not_open',
  'campaign_running',
  'no_campaign',
  'no_candidates',
  'invalid_member',
  'conflict',
  'on_leave',
  'labor_rule_reason_required',
  'labor_rule_blocked',
  'roster_unavailable',
  'already_started',
] as const;

export type VacancyErrorCode = (typeof VACANCY_ERRORS)[number];

/** A vacancy (`VacancyData`): a seat to fill over a window. */
export interface VacancyData {
  StaffingVacancyId: number;
  ShiftId?: number | null;
  ShiftName?: string | null;
  ShiftDayId?: number | null;
  ShiftPositionId?: number | null;
  RoleId?: number | null;
  RoleName?: string | null;
  DepartmentGroupId?: number | null;
  GroupName?: string | null;
  StartsOnUtc: string;
  EndsOnUtc: string;
  /** `VacancyCause`. */
  Cause: number;
  CauseName?: string | null;
  /** `VacancySource`. */
  Source: number;
  SourceName?: string | null;
  /** `VacancyStatus`. */
  Status: number;
  StatusName?: string | null;
  VacancyCampaignId?: number | null;
  ReplacesUserId?: string | null;
  ReplacesName?: string | null;
  FilledByUserId?: string | null;
  FilledByName?: string | null;
  /** `VacancyFillMethod`. */
  FilledVia?: number | null;
  FilledOn?: string | null;
  /** `VacancyReasonCode` (the cancel reason). */
  ReasonCode?: number | null;
  CreatedOn: string;
}

/** A callback on a vacancy (`VacancyCampaignData`). */
export interface VacancyCampaignData {
  VacancyCampaignId: number;
  Mode: number;
  /** `VacancyCampaignStatus`. */
  Status: number;
  StatusName?: string | null;
  /** `OutreachChannel` flags. */
  Channels: number;
  WaveSize: number;
  WaveMinutes: number;
  OfferMinutes: number;
  CurrentWave: number;
  NextWaveOnUtc?: string | null;
  RespectQuietHours: boolean;
  SmsCap?: number | null;
  VoiceCap?: number | null;
  EstimatedSms: number;
  EstimatedVoice: number;
  SmsSent: number;
  VoiceCalls: number;
  EmailsSent: number;
  PushesSent: number;
  StartedOn: string;
  StartedByUserId?: string | null;
  EndedOn?: string | null;
  ReasonCode?: number | null;
}

/** One member's offer on a vacancy, as a manager sees it (`VacancyOfferData`; never the token). */
export interface VacancyOfferData {
  VacancyOfferId: number;
  VacancyCampaignId: number;
  UserId: string;
  Name?: string | null;
  Wave: number;
  ListPosition: number;
  /** `VacancyOfferStatus`. */
  Status: number;
  StatusName?: string | null;
  /** `VacancySkipReason`. */
  SkipReason: number;
  SkipReasonName?: string | null;
  ChannelsSent: number;
  SentOn?: string | null;
  ExpiresOn?: string | null;
  RespondedOn?: string | null;
  /** `OutreachResponseChannel`. */
  ResponseChannel?: number | null;
}

/** A vacancy with its callbacks and offers (`GetVacancy`, `VacancyDetailData`). The offer log stays on the website. */
export interface VacancyDetailData {
  Vacancy: VacancyData;
  Campaigns: VacancyCampaignData[];
  Offers: VacancyOfferData[];
  /** The caller may open, cancel and run callbacks on this vacancy. */
  CanManage: boolean;
}

/** `OpenVacancy`: a shift day (and seat), or a window, with a cause and who it replaces. */
export interface OpenVacancyInput {
  ShiftDayId?: number | null;
  ShiftPositionId?: number | null;
  RoleId?: number | null;
  DepartmentGroupId?: number | null;
  StartsOnUtc?: string | null;
  EndsOnUtc?: string | null;
  /** `VacancyCause` (Understaffed when left out). */
  Cause?: number | null;
  ReplacesUserId?: string | null;
}

/** `PreviewCampaign` / `StartCampaign`: options left null use the department's delivery policy. */
export interface CampaignOptionsInput {
  StaffingVacancyId: number;
  Channels?: number | null;
  WaveSize?: number | null;
  WaveMinutes?: number | null;
  OfferMinutes?: number | null;
  RespectQuietHours?: boolean | null;
  SmsCap?: number | null;
  VoiceCap?: number | null;
}

/** `CancelVacancy` / `StopCampaign`. */
export interface VacancyReasonInput {
  StaffingVacancyId: number;
  /** `VacancyReasonCode`. */
  ReasonCode: number;
}

/** `FillVacancy` (the app leaves filling by hand to the website). */
export interface FillVacancyInput {
  StaffingVacancyId: number;
  UserId: string;
  ReasonCode: number;
  LaborRuleReason?: string | null;
}

/** A member a callback would offer the seat to, or left out (`CampaignCandidateData`). */
export interface CampaignCandidateData {
  UserId: string;
  Name?: string | null;
  ListPosition: number;
  Wave: number;
  /** `VacancySkipReason`. */
  SkipReason: number;
  SkipReasonName?: string | null;
  ReachableChannels: number;
  Channels: number;
  AvailableWholeWindow: boolean;
  InVacancyGroup: boolean;
  LaborWarning: boolean;
}

/** What starting a callback would do (`CampaignPreviewData`; nothing is written). */
export interface CampaignPreviewData {
  StaffingVacancyId: number;
  Channels: number;
  WaveSize: number;
  WaveMinutes: number;
  OfferMinutes: number;
  RespectQuietHours: boolean;
  Waves: number;
  FirstWaveOnUtc: string;
  LastWaveOnUtc?: string | null;
  Candidates: CampaignCandidateData[];
  Skipped: CampaignCandidateData[];
  EstimatedPushes: number;
  EstimatedSms: number;
  EstimatedVoice: number;
  EstimatedEmails: number;
  SmsCap: number;
  VoiceCap: number;
  MonthlySmsRemaining?: number | null;
  MonthlyVoiceRemaining?: number | null;
  QuietNow: boolean;
  SmsCapped: boolean;
  VoiceCapped: boolean;
}

/** `PreviewCampaign`'s answer: the preview, or the refusal (`VacancyErrorCode`). */
export interface PreviewCampaignResultData {
  Success: boolean;
  Error?: string | null;
  Preview?: CampaignPreviewData | null;
}

/** A labor rule finding on a vacancy action (Core `LaborRuleFindingData`, the fields the app reads). */
export interface VacancyActionFindingData {
  KindName?: string | null;
  SeverityName?: string | null;
  Message?: string | null;
}

/** What a vacancy write did (`VacancyActionResultData`). */
export interface VacancyActionResultData {
  Success: boolean;
  /** `VacancyErrorCode` when refused. */
  Error?: string | null;
  StaffingVacancyId?: number | null;
  VacancyCampaignId?: number | null;
  /** The vacancy's (or callback's) status afterwards. */
  Status?: number | null;
  NeedsReason?: boolean;
  Findings?: VacancyActionFindingData[] | null;
}

/** One of the caller's own open offers (`GetMyOffers`, `MyOfferData`), soonest seat first. */
export interface MyOfferData {
  VacancyOfferId: number;
  StaffingVacancyId: number;
  /** The member's own offer token (the push code is "VO:" + token). */
  Token: string;
  PushCode?: string | null;
  SentOn?: string | null;
  ExpiresOn?: string | null;
  ShiftId?: number | null;
  ShiftName?: string | null;
  ShiftDayId?: number | null;
  ShiftPositionId?: number | null;
  RoleId?: number | null;
  RoleName?: string | null;
  DepartmentGroupId?: number | null;
  GroupName?: string | null;
  StartsOnUtc: string;
  EndsOnUtc: string;
  Cause: number;
  /** `VacancyOfferStatus`: Sent (answer it) or Bid (a posting bid is in; list order awards the seat when bidding closes). */
  Status?: number;
  /** `VacancyCampaignMode` of the offer's callback. */
  Mode?: number;
  /** Workforce Pro multi-vacancy callbacks: the batch the offer belongs to (null when alone); accepting one seat withdraws the rest. */
  BatchKey?: string | null;
  /** Workforce Pro posting: when bidding closes. */
  PostingClosesOnUtc?: string | null;
  /** Workforce Pro ranked and posting offers: the member's own 1-based list place (never anyone else's). */
  ListRank?: number | null;
}

/** `RespondToOffer`: by the offer id, or by the token a "VO:{token}" push carried (only the caller's own offer answers). */
export interface RespondToOfferInput {
  VacancyOfferId?: number | null;
  Token?: string | null;
  Accept: boolean;
}

/** The answer to an offer (`OfferResponseData`); `Status` is "success" only for filled, declined and bid_recorded. */
export interface OfferResponseData {
  /** `OfferResponseOutcomeCode`. */
  Outcome: string;
  StaffingVacancyId?: number | null;
  StartsOnUtc?: string | null;
  EndsOnUtc?: string | null;
  /** Shift or seat label (names only). */
  Label?: string | null;
}

/** The vacancies v4 envelope. */
export interface VacancyApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
}
