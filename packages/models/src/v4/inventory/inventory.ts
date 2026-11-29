// Inventory on an apparatus as the v4 Inventory controller returns it. Row text (item names, serials, count
// names) travels inside each row's Content JSON; lists come back one page of up to 500 rows at a time.

export const InventoryLocationType = { Facility: 0, Station: 1, Unit: 2, Personnel: 3, Container: 4, External: 5 } as const;
export const InventoryAssetStatus = { InService: 0, Issued: 1, OutForRepair: 2, Damaged: 3, Lost: 4, Consumed: 5, Retired: 6 } as const;
export const InventoryCountStatus = { Draft: 0, AwaitingWitness: 1, Completed: 2, Cancelled: 3 } as const;
export const InventoryTrackingMode = { Bulk: 0, Serialized: 1 } as const;
export const InventoryTransactionType = { Migrated: 0, Receive: 1, Consume: 2, Transfer: 3, Issue: 4, Return: 5, Adjust: 6, Count: 7, WriteOff: 8, StatusChange: 9 } as const;
export const InventoryIssuanceStatus = { Outstanding: 0, Returned: 1, PartiallyReturned: 2, Lost: 3, Consumed: 4 } as const;

export interface InventoryApiResult<T> {
  Data: T;
  HasMore?: boolean;
}

export interface InventoryPage<T> {
  Items: T[];
  HasMore: boolean;
}

export interface InventoryFieldLocation {
  Id: string;
  Name?: string | null;
  ParentLocationId?: string | null;
  LocationType: number;
  /** The unit's own holder location; compartments and kit containers hang off it. */
  IsRoot: boolean;
}

export interface InventoryFieldAccess {
  Enabled: boolean;
  Migrated: boolean;
  /** AdjustInventory at the unit: start, save and complete counts. */
  CanCount: boolean;
  CanIssue: boolean;
  CanTransfer: boolean;
  /** Record inventory usage (permission 138; no saved rule = every member) or Adjust inventory. Absent on older servers. */
  CanRecordUsage?: boolean;
  UnitLocations: InventoryFieldLocation[];
}

interface InventoryRow {
  Id: string;
  Revision: number;
  Content?: string | null;
}

/** A catalog item; its name, code, barcode and unit of measure are in Content. */
export interface InventoryItem extends InventoryRow {
  CategoryId?: string | null;
  TrackingMode: number;
  IsKit?: boolean;
  RequiresLotTracking?: boolean;
  RequiresExpiration?: boolean;
  /** Moving it needs Manage controlled substances and a witness (the server holds the change until one signs). */
  IsControlledSubstance?: boolean;
  IsActive?: boolean;
  IsDeleted?: boolean;
}

/** Where stock sits (facility, station, unit, a member, a container, outside); its name is in Content. */
export interface InventoryLocation extends InventoryRow {
  LocationType: number;
  GroupId?: number | null;
  UnitId?: number | null;
  UserId?: string | null;
  ContainerAssetId?: string | null;
  ParentLocationId?: string | null;
  IsDefault?: boolean;
  IsDeleted?: boolean;
}

export interface InventoryAsset extends InventoryRow {
  ItemId: string;
  LotId?: string | null;
  Status: number;
  CurrentLocationId?: string | null;
  ExpiresOn?: string | null;
  AcquiredOn?: string | null;
  IsDeleted?: boolean;
}

export interface InventoryStock extends InventoryRow {
  ItemId: string;
  LocationId: string;
  LotId?: string | null;
  Quantity: number;
}

export interface InventoryIssuance extends InventoryRow {
  ItemId?: string | null;
  AssetId?: string | null;
  LotId?: string | null;
  IssuedToUserId?: string | null;
  IssuedToUnitId?: number | null;
  /** Where it was issued from. */
  LocationId?: string | null;
  Quantity: number;
  ReturnedQuantity?: number;
  IssuedOn?: string | null;
  ExpectedReturnOn?: string | null;
  ReturnedOn?: string | null;
  /** `InventoryIssuanceStatus`. */
  Status?: number;
}

export interface InventoryEquipment {
  Asset?: InventoryAsset | null;
  Stock?: InventoryStock | null;
  ItemName?: string | null;
  UnitId?: number | null;
  Issuances: InventoryIssuance[];
}

export interface InventoryCount extends InventoryRow {
  LocationId?: string | null;
  Status: number;
  SnapshotOn?: string | null;
  CompletedOn?: string | null;
}

export interface InventoryCountLine extends InventoryRow {
  CountId: string;
  ItemId: string;
  LocationId: string;
  LotId?: string | null;
  AssetId?: string | null;
  ExpectedQuantity: number;
  CountedQuantity?: number | null;
}

export interface InventoryCountDetail {
  Count: InventoryCount;
  Lines: InventoryCountLine[];
}

export interface InventoryCountResult {
  OperationId?: string | null;
  /** A controlled-substance variance waits for a second person to witness it (web). */
  AwaitingWitness: boolean;
  TransactionIds?: string[];
}

/** One movement in `Inventory/PostTransaction` (a member's usage is a `Consume` line from a location). */
export interface InventoryPosting {
  ItemId: string;
  AssetId?: string | null;
  LotId?: string | null;
  FromLocationId?: string | null;
  ToLocationId?: string | null;
  Quantity: number;
  /** `InventoryTransactionType`. */
  Type: number;
  Note?: string | null;
}

/** `POST Inventory/PostTransaction`: RequestId (a GUID) makes a resent command return the first result. */
export interface InventoryCommand {
  RequestId: string;
  Lines: InventoryPosting[];
}

export interface InventoryResult {
  OperationId?: string | null;
  /** A controlled item waits for a second person to witness the change (web). */
  AwaitingWitness: boolean;
  TransactionIds?: string[];
  IssuanceId?: string | null;
  IssuanceIds?: string[];
  AssetId?: string | null;
}

/** `POST Inventory/Issue`: gear to a member (or a unit) from a location. */
export interface InventoryIssueInput {
  RequestId: string;
  ItemId: string;
  AssetId?: string | null;
  LotId?: string | null;
  FromLocationId: string;
  Quantity: number;
  UserId?: string | null;
  UnitId?: number | null;
  ExpectedReturnOn?: string | null;
  Note?: string | null;
}

/** `POST Inventory/Return`: an issuance back to a location, with the condition it came back in (`InventoryAssetStatus`). */
export interface InventoryReturnInput {
  RequestId: string;
  IssuanceId: string;
  Revision: number;
  ToLocationId: string;
  Quantity: number;
  Condition: number;
  Note?: string | null;
}
