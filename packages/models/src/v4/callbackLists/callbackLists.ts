// Workforce Pro SM6 Hiring Assistant ranking lists, the member's own side (Core v4 `CallbackLists`,
// Models/v4/CallbackLists/CallbackListsApiModels.cs; shifts plan §4.11, SM6). Behind `Workforce.Pro` + `Workforce.HiringAssistant`: every
// route answers 404 while either is off. A member sees only their own place, hours and charges, never another member's. Moments are
// UTC. Values never renumber; the list managers' routes are web only in the apps.

/** `CallbackListStyles`: how a list orders its members. */
export const CallbackListStyle = { Rotating: 0, HoursBased: 1, Seniority: 2, Static: 3 } as const;

/** `CallbackFillKinds` flags: which fills a list ranks for. */
export const CallbackFillKind = { None: 0, Voluntary: 1, Mandatory: 2 } as const;

/** `CallbackChargeKinds`: what one ledger row records. */
export const CallbackChargeKind = {
  Placed: 0,
  Offered: 1,
  Accepted: 2,
  Declined: 3,
  NoAnswer: 4,
  ContactError: 5,
  ForcedHire: 6,
  Skipped: 7,
  Bypassed: 8,
  Reset: 9,
  ManualMove: 10,
  Removed: 11,
  Correction: 12,
} as const;

/** `CallbackChargeFlags` on a ledger row. */
export const CallbackChargeFlag = { None: 0, KeepOrder: 1, Void: 2, Reseed: 4, Mandatory: 8, Posting: 16 } as const;

/** What the caller may do with ranking lists (`GetAccess`, `CallbackListAccessData`). */
export interface CallbackListAccessData {
  /** Workforce.Pro and Workforce.HiringAssistant are on (lists can be read). */
  Offered: boolean;
  /** The add-on is in force (lists can change, charges are written). */
  Licensed: boolean;
  /** Offered but lapsed: lists are read-only. */
  IsReadOnly: boolean;
  IsMember: boolean;
  IsDepartmentAdmin: boolean;
  HoldsSeat: boolean;
  /** Manage Callback Lists (department admins always). */
  HasPermission: boolean;
  CanManage: boolean;
  CanView: boolean;
}

/** One of the member's own ledger rows (`MyCallbackChargeData`; no actor, hash or seed key). */
export interface MyCallbackChargeData {
  CallbackListChargeId: number;
  /** `CallbackChargeKind`. */
  Kind: number;
  KindName?: string | null;
  /** The row sent the member to the bottom of a rotation. */
  Moves: boolean;
  /** Hours charged (an adjustment on a correction; may be negative there). */
  Hours: number;
  /** `CallbackChargeFlag` flags. */
  Flags: number;
  StaffingVacancyId?: number | null;
  VacancyOfferId?: number | null;
  CorrectsChargeId?: number | null;
  ReasonCode?: number | null;
  OccurredUtc: string;
  /** A correction row points at this row. */
  IsCorrected: boolean;
  /** A correction voided this row (it counts for nothing). */
  IsVoided: boolean;
}

/** The member's own place, hours and ledger rows on one list (`GetMyLists`, `MyCallbackPositionData`): the picklist. */
export interface MyCallbackPositionData {
  CallbackListId: number;
  ListName?: string | null;
  /** `CallbackListStyle`. */
  Style: number;
  StyleName?: string | null;
  /** `CallbackFillKind` flags. */
  FillKinds: number;
  /** 1-based place now (0: exempt or not eligible). */
  Position: number;
  /** How many members are ranked now (a count only). */
  RankedMembers: number;
  Tier: number;
  /** The member's hours this period (what an hours list compares). */
  Hours: number;
  IsExempt: boolean;
  PeriodStartedOn?: string | null;
  /** The member's own ledger rows on this list, newest first. */
  Charges: MyCallbackChargeData[];
}

/** One of the member's past offers (or forced hires) with the list and charge it was made at (`GetMyOfferHistory`, `MyOfferHistoryData`). */
export interface MyOfferHistoryData {
  /** Null for a forced hire (no offer was made). */
  VacancyOfferId?: number | null;
  /** `VacancyOfferStatus`. */
  OfferStatus?: number | null;
  OfferStatusName?: string | null;
  SentOn?: string | null;
  RespondedOn?: string | null;
  /** The member's own 1-based place on the list in the snapshot the offer was made from. */
  ListRank?: number | null;
  CallbackListId: number;
  ListName?: string | null;
  StaffingVacancyId?: number | null;
  ShiftId?: number | null;
  ShiftName?: string | null;
  RoleId?: number | null;
  RoleName?: string | null;
  DepartmentGroupId?: number | null;
  GroupName?: string | null;
  StartsOnUtc?: string | null;
  EndsOnUtc?: string | null;
  CallbackListChargeId: number;
  /** `CallbackChargeKind`. */
  ChargeKind: number;
  ChargeKindName?: string | null;
  ChargeHours: number;
  ChargeMoves: boolean;
  ChargeReasonCode?: number | null;
  ChargedOnUtc: string;
}

/** The Callback Lists v4 envelope (`CallbackListsApiResult<T>`). */
export interface CallbackListsApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
}
