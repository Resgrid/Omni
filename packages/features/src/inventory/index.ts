// @resgrid/features/inventory — the active unit's inventory and counts (omni-plan §7.11; Core inventory P1-M5), and member
// inventory (Industrial ERT G5 M4: look up, record usage, gear issue and return). Counted values are kept on the device and
// saved through the outbox (offline); starting, completing and cancelling a count, and every member write, need the server.
// Route files: export { InventoryHomeScreen as default } from '@resgrid/features/inventory'. Re-exported through one statement.
import { CountLineRow, type CountLineRowProps } from './components/count-line-row';
import { type InventoryAction, InventoryActionSheet, type InventoryActionSheetProps, inventoryWriteMessage } from './components/inventory-action-sheet';
import { InventoryMemberActions } from './components/inventory-member-actions';
import {
  clampQuantity,
  contentOf,
  type ContentText,
  type EquipmentRow,
  groupEquipment,
  inventoryErrorKey,
  isComplete,
  locationNames,
  observedQuantity,
  orderLocations,
  parseQuantityText,
  pendingObservations,
  SAVE_COUNT_MAX_LINES,
  todayKey,
  variances,
} from './lib/count';
import {
  assetIdentifier,
  type InventoryLookupResult,
  isIssuable,
  isOutstanding,
  isSerialized,
  itemName,
  locationName,
  LOOKUP_RESULTS_MAX,
  type QuantityProblem,
  quantityProblem,
  remainingQuantity,
  searchInventory,
} from './lib/member';
import { type FeatureNavEntry, inventoryNav } from './nav';
import { INVENTORY_ROUTE_PATTERNS, inventoryRoutes, readInventoryParam } from './routes';
import { default as InventoryAssetScreen } from './screens/inventory-asset';
import { default as InventoryCountScreen, type InventoryCountScreenProps } from './screens/inventory-count';
import { default as InventoryHomeScreen } from './screens/inventory-home';
import { default as InventoryItemScreen } from './screens/inventory-item';
import { default as InventoryLocationScreen } from './screens/inventory-location';
import { default as InventoryLookupScreen } from './screens/inventory-lookup';
import { default as MemberInventoryHome } from './screens/member-inventory-home';

export {
  assetIdentifier,
  clampQuantity,
  contentOf,
  type ContentText,
  CountLineRow,
  type CountLineRowProps,
  type EquipmentRow,
  type FeatureNavEntry,
  groupEquipment,
  INVENTORY_ROUTE_PATTERNS,
  type InventoryAction,
  InventoryActionSheet,
  type InventoryActionSheetProps,
  InventoryAssetScreen,
  InventoryCountScreen,
  type InventoryCountScreenProps,
  inventoryErrorKey,
  InventoryHomeScreen,
  InventoryItemScreen,
  InventoryLocationScreen,
  type InventoryLookupResult,
  InventoryLookupScreen,
  InventoryMemberActions,
  inventoryNav,
  inventoryRoutes,
  inventoryWriteMessage,
  isComplete,
  isIssuable,
  isOutstanding,
  isSerialized,
  itemName,
  locationName,
  locationNames,
  LOOKUP_RESULTS_MAX,
  MemberInventoryHome,
  observedQuantity,
  orderLocations,
  parseQuantityText,
  pendingObservations,
  type QuantityProblem,
  quantityProblem,
  readInventoryParam,
  remainingQuantity,
  SAVE_COUNT_MAX_LINES,
  searchInventory,
  todayKey,
  variances,
};
