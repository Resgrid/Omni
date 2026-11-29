import { matchesQuery } from '@resgrid/features/checklists/lib/checklist-filters';
import { type InventoryAsset, InventoryAssetStatus, type InventoryIssuance, InventoryIssuanceStatus, type InventoryItem, type InventoryLocation, InventoryTrackingMode } from '@resgrid/models';

import { contentOf } from './count';

/**
 * Pure helpers for member inventory (Industrial ERT G5 M4): look-up over what the member may see (kept on the device), names
 * from each row's Content JSON, and the quantities a usage, issue or return may take. Nothing here widens access: the server
 * decides every write (Record inventory usage, Adjust, Issue; controlled substances need their own permission and a witness).
 */

/** Results shown for one search (the list narrows as the member types). */
export const LOOKUP_RESULTS_MAX = 50;

export interface InventoryLookupResult {
  kind: 'item' | 'asset' | 'location';
  id: string;
  title: string;
  subtitle: string | null;
}

export const itemName = (item: Pick<InventoryItem, 'Content'> | null | undefined, fallback: string): string => contentOf(item?.Content).Name?.trim() || fallback;

export const locationName = (location: Pick<InventoryLocation, 'Content'> | null | undefined, fallback: string): string => contentOf(location?.Content).Name?.trim() || fallback;

/** Serial number, asset tag or barcode of an asset (the first it has). */
export const assetIdentifier = (asset: Pick<InventoryAsset, 'Content'>): string | null => {
  const details = contentOf(asset.Content);

  return details.SerialNumber?.trim() || details.AssetTag?.trim() || details.Barcode?.trim() || null;
};

export const isSerialized = (item: Pick<InventoryItem, 'TrackingMode'> | null | undefined): boolean => item?.TrackingMode === InventoryTrackingMode.Serialized;

/**
 * Items (name, code, barcode), assets (serial, tag, barcode, item name) and locations (name) matching every word of the query,
 * items first. An empty query finds nothing (the screen shows a hint instead of the whole catalog).
 */
export function searchInventory(
  query: string,
  data: { items: readonly InventoryItem[]; assets: readonly InventoryAsset[]; locations: readonly InventoryLocation[] },
  labels: { item: string; asset: string; location: string },
  max: number = LOOKUP_RESULTS_MAX
): InventoryLookupResult[] {
  if (query.trim() === '') return [];
  const itemsById = new Map(data.items.map((item) => [item.Id, item]));
  const results: InventoryLookupResult[] = [];

  for (const item of data.items) {
    const details = contentOf(item.Content);

    if (matchesQuery(query, [details.Name, details.Code, details.Barcode])) results.push({ kind: 'item', id: item.Id, title: itemName(item, labels.item), subtitle: details.Code?.trim() || null });
  }

  for (const asset of data.assets) {
    const details = contentOf(asset.Content);
    const name = itemName(itemsById.get(asset.ItemId), labels.asset);

    if (matchesQuery(query, [details.SerialNumber, details.AssetTag, details.Barcode, name])) results.push({ kind: 'asset', id: asset.Id, title: name, subtitle: assetIdentifier(asset) });
  }

  for (const location of data.locations) {
    if (matchesQuery(query, [contentOf(location.Content).Name])) results.push({ kind: 'location', id: location.Id, title: locationName(location, labels.location), subtitle: null });
  }

  return results.slice(0, Math.max(0, max));
}

/** What is left to return of an issuance. */
export const remainingQuantity = (issuance: Pick<InventoryIssuance, 'Quantity' | 'ReturnedQuantity'>): number =>
  Math.max(0, Math.round(((issuance.Quantity ?? 0) - (issuance.ReturnedQuantity ?? 0)) * 1_000_000) / 1_000_000);

/** Still out with the member (all of it, or part): something is left to return, and its status (when given) is open. */
export const isOutstanding = (issuance: Pick<InventoryIssuance, 'Status' | 'Quantity' | 'ReturnedQuantity'>): boolean =>
  remainingQuantity(issuance) > 0 && (issuance.Status === undefined || issuance.Status === InventoryIssuanceStatus.Outstanding || issuance.Status === InventoryIssuanceStatus.PartiallyReturned);

/** Locations whose name matches every word of the query (all of them for an empty query), sorted by name. */
export function searchLocations(query: string, locations: readonly InventoryLocation[], fallback: string): InventoryLocation[] {
  const sorted = [...locations].sort((a, b) => locationName(a, '').localeCompare(locationName(b, '')));

  return query.trim() === '' ? sorted : sorted.filter((location) => matchesQuery(query, [locationName(location, fallback)]));
}

/** An asset the member can take: in service, at a location. */
export const isIssuable = (asset: Pick<InventoryAsset, 'Status' | 'CurrentLocationId'>): boolean => asset.Status === InventoryAssetStatus.InService && !!asset.CurrentLocationId;

export type QuantityProblem = 'missing' | 'not_positive' | 'whole_only' | 'over';

/**
 * Why a typed quantity cannot be sent, or null when it can: a positive number, whole for serialized items, and no more than
 * `max` when given (the stock at the location, or what is left to return). The server checks again (InsufficientStock).
 */
export function quantityProblem(value: number | null, options: { serialized?: boolean; max?: number | null } = {}): QuantityProblem | null {
  if (value === null || !Number.isFinite(value)) return 'missing';

  if (value <= 0) return 'not_positive';

  if (options.serialized && !Number.isInteger(value)) return 'whole_only';

  if (options.max !== undefined && options.max !== null && value > options.max) return 'over';

  return null;
}
