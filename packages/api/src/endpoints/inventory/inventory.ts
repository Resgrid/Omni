import type {
  InventoryApiResult,
  InventoryAsset,
  InventoryCommand,
  InventoryCountDetail,
  InventoryCountResult,
  InventoryEquipment,
  InventoryFieldAccess,
  InventoryIssuance,
  InventoryIssueInput,
  InventoryItem,
  InventoryLocation,
  InventoryPage,
  InventoryResult,
  InventoryReturnInput,
  InventoryStock,
} from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions, type UnknownV4Result } from '../../core';

/** Core v4 endpoints for inventory (Inventory). The contract test checks every entry against Swagger. */
export const inventoryEndpoints = defineEndpoints('inventory', {
  cancelInventoryCount: { method: 'POST', path: '/Inventory/CancelCount', body: 'json' },
  completeInventoryCount: { method: 'POST', path: '/Inventory/CompleteCount', body: 'json' },
  getInventoryAccess: { method: 'GET', path: '/Inventory/GetAccess', query: ['unitId'] },
  getInventoryCount: { method: 'GET', path: '/Inventory/GetCount', query: ['id'] },
  getInventoryCounts: { method: 'GET', path: '/Inventory/GetCounts', query: ['page', 'locationId'] },
  getUnitEquipment: { method: 'GET', path: '/Inventory/GetUnitEquipment', query: ['unitId'] },
  saveInventoryCount: { method: 'POST', path: '/Inventory/SaveCount', body: 'json' },
  startInventoryCount: { method: 'POST', path: '/Inventory/StartCount', body: 'json' },
  // Member inventory (Industrial ERT G5 M4): look up, record usage, issue and return gear.
  getInventoryItems: { method: 'GET', path: '/Inventory/GetItems', query: ['page'] },
  getInventoryItem: { method: 'GET', path: '/Inventory/GetItem', query: ['itemId'] },
  getInventoryAssets: { method: 'GET', path: '/Inventory/GetAssets', query: ['page'] },
  getInventoryAsset: { method: 'GET', path: '/Inventory/GetAsset', query: ['id'] },
  getInventoryLocations: { method: 'GET', path: '/Inventory/GetLocations', query: ['page'] },
  getInventoryLocation: { method: 'GET', path: '/Inventory/GetLocation', query: ['id'] },
  getInventoryStocks: { method: 'GET', path: '/Inventory/GetStocks', query: ['page', 'itemId', 'locationId'] },
  getInventoryIssuances: { method: 'GET', path: '/Inventory/GetIssuances', query: ['page', 'itemId', 'userId'] },
  postInventoryTransaction: { method: 'POST', path: '/Inventory/PostTransaction', body: 'json' },
  issueInventory: { method: 'POST', path: '/Inventory/Issue', body: 'json' },
  returnInventory: { method: 'POST', path: '/Inventory/Return', body: 'json' },
});

const E = inventoryEndpoints;

/** `POST /Inventory/CancelCount` — legacy: U. */
export const cancelInventoryCount = (ctx: ApiContext, body: Record<string, unknown>, options?: RequestOptions): Promise<InventoryApiResult<unknown>> =>
  request<InventoryApiResult<unknown>>(ctx, E.cancelInventoryCount, { body }, options);

/** `POST /Inventory/CompleteCount` — legacy: U. */
export const completeInventoryCount = (ctx: ApiContext, body: Record<string, unknown>, options?: RequestOptions): Promise<InventoryApiResult<InventoryCountResult>> =>
  request<InventoryApiResult<InventoryCountResult>>(ctx, E.completeInventoryCount, { body }, options);

/**
 * Field apps: whether inventory is usable, whether the caller may count (AdjustInventory at the unit's holder location) and the
 * unit's countable locations; without a unit, the member's department-wide rights. `GET /Inventory/GetAccess` — legacy: U.
 */
export const getInventoryAccess = (ctx: ApiContext, params: { unitId?: number | string } = {}, options?: RequestOptions): Promise<InventoryApiResult<InventoryFieldAccess>> =>
  request<InventoryApiResult<InventoryFieldAccess>>(ctx, E.getInventoryAccess, { params }, options);

/** `GET /Inventory/GetCount` — legacy: U. */
export const getInventoryCount = (ctx: ApiContext, params: { id: string }, options?: RequestOptions): Promise<InventoryApiResult<InventoryCountDetail>> =>
  request<InventoryApiResult<InventoryCountDetail>>(ctx, E.getInventoryCount, { params }, options);

/** `GET /Inventory/GetCounts` — legacy: U. */
export const getInventoryCounts = (ctx: ApiContext, params: { page?: number | string; locationId?: string } = {}, options?: RequestOptions): Promise<UnknownV4Result> =>
  request<UnknownV4Result>(ctx, E.getInventoryCounts, { params }, options);

/** `GET /Inventory/GetUnitEquipment` — legacy: U. */
export const getUnitEquipment = (ctx: ApiContext, params: { unitId: number | string }, options?: RequestOptions): Promise<InventoryApiResult<InventoryEquipment[]>> =>
  request<InventoryApiResult<InventoryEquipment[]>>(ctx, E.getUnitEquipment, { params }, options);

/** `POST /Inventory/SaveCount` — legacy: U. */
export const saveInventoryCount = (ctx: ApiContext, body: Record<string, unknown>, options?: RequestOptions): Promise<InventoryApiResult<InventoryCountDetail>> =>
  request<InventoryApiResult<InventoryCountDetail>>(ctx, E.saveInventoryCount, { body }, options);

/** `POST /Inventory/StartCount` — legacy: U. */
export const startInventoryCount = (ctx: ApiContext, body: Record<string, unknown>, options?: RequestOptions): Promise<InventoryApiResult<InventoryCountDetail>> =>
  request<InventoryApiResult<InventoryCountDetail>>(ctx, E.startInventoryCount, { body }, options);

/** One page of catalog items (continue with page + 1 while `HasMore`). `GET /Inventory/GetItems`. */
export const getInventoryItems = (ctx: ApiContext, params: { page?: number } = {}, options?: RequestOptions): Promise<InventoryApiResult<InventoryPage<InventoryItem>>> =>
  request<InventoryApiResult<InventoryPage<InventoryItem>>>(ctx, E.getInventoryItems, { params }, options);

/** `GET /Inventory/GetItem`. */
export const getInventoryItem = (ctx: ApiContext, params: { itemId: string }, options?: RequestOptions): Promise<InventoryApiResult<InventoryItem>> =>
  request<InventoryApiResult<InventoryItem>>(ctx, E.getInventoryItem, { params }, options);

/** One page of serialized assets. `GET /Inventory/GetAssets`. */
export const getInventoryAssets = (ctx: ApiContext, params: { page?: number } = {}, options?: RequestOptions): Promise<InventoryApiResult<InventoryPage<InventoryAsset>>> =>
  request<InventoryApiResult<InventoryPage<InventoryAsset>>>(ctx, E.getInventoryAssets, { params }, options);

/** `GET /Inventory/GetAsset`. */
export const getInventoryAsset = (ctx: ApiContext, params: { id: string }, options?: RequestOptions): Promise<InventoryApiResult<InventoryAsset>> =>
  request<InventoryApiResult<InventoryAsset>>(ctx, E.getInventoryAsset, { params }, options);

/** One page of the locations the member may see. `GET /Inventory/GetLocations`. */
export const getInventoryLocations = (ctx: ApiContext, params: { page?: number } = {}, options?: RequestOptions): Promise<InventoryApiResult<InventoryPage<InventoryLocation>>> =>
  request<InventoryApiResult<InventoryPage<InventoryLocation>>>(ctx, E.getInventoryLocations, { params }, options);

/** `GET /Inventory/GetLocation`. */
export const getInventoryLocation = (ctx: ApiContext, params: { id: string }, options?: RequestOptions): Promise<InventoryApiResult<InventoryLocation>> =>
  request<InventoryApiResult<InventoryLocation>>(ctx, E.getInventoryLocation, { params }, options);

/** Stock positions of an item, a location, or both. `GET /Inventory/GetStocks`. */
export const getInventoryStocks = (ctx: ApiContext, params: { page?: number; itemId?: string; locationId?: string }, options?: RequestOptions): Promise<InventoryApiResult<InventoryPage<InventoryStock>>> =>
  request<InventoryApiResult<InventoryPage<InventoryStock>>>(ctx, E.getInventoryStocks, { params }, options);

/** Issuances of an item or to a member. `GET /Inventory/GetIssuances`. */
export const getInventoryIssuances = (ctx: ApiContext, params: { page?: number; itemId?: string; userId?: string }, options?: RequestOptions): Promise<InventoryApiResult<InventoryPage<InventoryIssuance>>> =>
  request<InventoryApiResult<InventoryPage<InventoryIssuance>>>(ctx, E.getInventoryIssuances, { params }, options);

/** Posts movements; a member's usage is a Consume line (Record inventory usage, or Adjust inventory). `POST /Inventory/PostTransaction`. */
export const postInventoryTransaction = (ctx: ApiContext, body: InventoryCommand, options?: RequestOptions): Promise<InventoryApiResult<InventoryResult>> =>
  request<InventoryApiResult<InventoryResult>>(ctx, E.postInventoryTransaction, { body }, options);

/** Issues gear (Issue inventory). `POST /Inventory/Issue`. */
export const issueInventory = (ctx: ApiContext, body: InventoryIssueInput, options?: RequestOptions): Promise<InventoryApiResult<InventoryResult>> =>
  request<InventoryApiResult<InventoryResult>>(ctx, E.issueInventory, { body }, options);

/** Returns an issuance to a location. `POST /Inventory/Return`. */
export const returnInventory = (ctx: ApiContext, body: InventoryReturnInput, options?: RequestOptions): Promise<InventoryApiResult<InventoryResult>> =>
  request<InventoryApiResult<InventoryResult>>(ctx, E.returnInventory, { body }, options);
