import { routePathWithId } from '@resgrid/core/navigation/route-paths';
import { isSafeRouteId } from '@resgrid/core/utils/route-ids';

/**
 * Inventory routes: the unit's inventory and one count (kept from the Unit app), and member inventory (Industrial ERT G5 M4):
 * look up, an item's stock, an asset, a location's contents. Ids are GUIDs.
 */
export const INVENTORY_ROUTE_PATTERNS = {
  list: '/inventory',
  count: '/inventory/count/[id]',
  lookup: '/inventory/lookup',
  item: '/inventory/item/[id]',
  asset: '/inventory/asset/[id]',
  location: '/inventory/location/[id]',
} as const;

export const inventoryRoutes = {
  list: (): string => '/inventory',
  /** Null (reported) for a count id `isSafeRouteId` refuses (as for every id below). */
  count: (countId: string): string | null => routePathWithId('inventory.count', countId, (id) => `/inventory/count/${id}`),
  lookup: (): string => '/inventory/lookup',
  item: (itemId: string): string | null => routePathWithId('inventory.item', itemId, (id) => `/inventory/item/${id}`),
  asset: (assetId: string): string | null => routePathWithId('inventory.asset', assetId, (id) => `/inventory/asset/${id}`),
  location: (locationId: string): string | null => routePathWithId('inventory.location', locationId, (id) => `/inventory/location/${id}`),
} as const;

/** A route param as a safe id (first value, trimmed); null when missing or unsafe. */
export const readInventoryParam = (value: string | string[] | null | undefined): string | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
  if (raw === '' || raw === 'undefined' || raw === 'null') return null;
  return isSafeRouteId(raw) ? raw : null;
};
