// Calls feature (omni-plan §7.10, §8.5; Dispatch baseline for view/new/edit/close): list, card, detail with a tab
// registry, create/edit (offline-capable), close, delete, reschedule, dispatch now / dispatch more, menu,
// notes/images/files/audio, dispatch selection. Screens are app-agnostic: capabilities, rights, flags and form
// factor specialise them. Route files re-export the screens, e.g.
//   export { default } from '@resgrid/features/calls/screens/call-detail';

// Dispatch-baseline call actions and rules shared by the call detail, the queues and the console. Re-exported through
// one statement: Oxlint's readable spacing wants a blank line between top-level statements, which the export sorter removes.
import { AddResourcesSheet, type AddResourcesSheetProps } from './components/add-resources-sheet';
import { CallCard, type CallCardDensity, type CallCardProps, type CallCardTimerState } from './components/call-card';
import { CallConfirmDialog, type CallConfirmDialogProps } from './components/call-confirm-dialog';
import { CallFiltersBar, type CallFiltersBarProps } from './components/call-filters-bar';
import { destinationPoiLabel, filterDestinationPois } from './components/call-form/destination-poi-picker';
import { RoutePlanField, type RoutePlanFieldProps, RoutePlanPicker, type RoutePlanPickerProps } from './components/call-form/route-plan-picker';
import { CallFilesModal, CallImagesModal, CallNotesModal } from './components/call-media-modals';
import { CallMenu, type CallMenuAction, type CallMenuItem, type CallMenuProps } from './components/call-menu';
import { CallModalFrame, type CallModalFrameProps } from './components/call-modal-frame';
import { CallNotesPanel, type CallNotesPanelProps } from './components/call-notes-panel';
import { CallSummaryModal, type CallSummaryModalProps } from './components/call-summary-modal';
import { CloseCallSheet, type CloseCallSheetProps } from './components/close-call-sheet';
import { DetailRow, type DetailRowProps } from './components/detail/detail-row';
import { DispatchSelectionModal, type DispatchSelectionModalProps, summarizeDispatchSelection } from './components/dispatch-selection';
import { DispatchTicker, type DispatchTickerProps } from './components/dispatch-ticker';
import { IntakeScreeningBadge, type IntakeScreeningBadgeProps } from './components/intake-screening-badge';
import { IntakeSourceBadge, type IntakeSourceBadgeProps } from './components/intake-source-badge';
import { OfflineCallBanner, type OfflineCallBannerProps } from './components/offline-call-banner';
import { type ChipOption, OptionChips, type OptionChipsProps } from './components/option-chips';
import { QUEUED_CALL_COLORS, QueuedCallBadge, type QueuedCallBadgeProps } from './components/queued-call-badge';
import { SyncedCallNoticeRow, SyncedCallNotices, type SyncedCallNoticesProps } from './components/synced-call-notices';
import { BUILT_IN_CALL_DETAIL_TABS, CALL_DETAIL_TAB_IDS, registerBuiltInCallDetailTabs } from './detail-tabs/built-in-tabs';
import { type CallDetailTabContext, type CallDetailTabDefinition, getCallDetailTabs, registerCallDetailTab, resolveCallDetailTabs, unregisterCallDetailTab, useRegisteredCallDetailTabs } from './detail-tabs/registry';
import { ExternalPagingProvider } from './external-paging';
import { useHasActiveIncidentCommand } from './hooks/use-active-incident-command';
import { useCallAssignmentContext } from './hooks/use-call-assignment-context';
import { type CallDispatchNowControls, useCallDispatchNow, type UseCallDispatchNowOptions } from './hooks/use-call-dispatch-now';
import { type DispatchRecipients, useCallTemplates, useDispatchRecipients, useNewCallFieldPolicy } from './hooks/use-call-form-data';
import { CALL_LIST_REFRESH_EVENTS, type CallListData, useCallList, type UseCallListOptions } from './hooks/use-call-list';
import { useCallPermissions, useCallPermissionsResolver, useCallRights } from './hooks/use-call-permissions';
import { useIsOnline } from './hooks/use-connectivity';
import { type CallRelease, type ReleaseCall, type ReleaseFromCall, type ReleaseTarget, useReleaseFromCall, type UseReleaseFromCallOptions } from './hooks/use-release-from-call';
import { readableColors, readableTextColor } from './lib/call-colors';
import { type CallAssignmentContext, getDispatchTypeStyle, getUniqueDispatches, isCurrentUserOnCall, isUnitDispatchType } from './lib/call-dispatch';
import { callDisplayName, callDisplayText, type CallTextField, type CallTextFields, revealedCallText } from './lib/call-display';
import { type CallListFilters, type CallListTab, EMPTY_CALL_FILTERS, filterCalls, matchesCallQuery } from './lib/call-filters';
import {
  type CallFormEditContext,
  type CallFormValues,
  callToFormValues,
  callTypeName,
  createRequestToFormValues,
  type DispatchSelection,
  EMPTY_DISPATCH_SELECTION,
  keepHiddenEditFieldsUnchanged,
  missingPolicyFields,
  parseCoordinates,
  toCreateCallRequest,
  toUpdateCallRequest,
  validateCallForm,
} from './lib/call-form';
import { callDestinationTarget, callDestinationText, type CallFreeDestination, callFreeDestination, callHasDestination, callLocationTarget, callPoint, isUsablePoint } from './lib/call-location';
import { type CallPermissionInput, type CallPermissions, type CallRights, type CallsCapability, isCallReporter, mayChangeCall, resolveCallPermissions } from './lib/call-permissions';
import { BUILT_IN_PRIORITIES, defaultPriorityId, type PriorityOption, priorityOptions, resolvePriority } from './lib/call-priority';
import {
  type CallPersonCandidate,
  type CallResourceLists,
  type CallUnitCandidate,
  canReleaseFromCall,
  crewOnCall,
  type DispatchSnapshot,
  getReleasedPersonnel,
  getReleasedUnits,
  isPersonDispatchedToCall,
  isPersonOnCall,
  isPersonReleasableFromCall,
  isPersonReleasedFromCall,
  isUnitDispatchedToCall,
  isUnitOnCall,
  isUnitReleasedFromCall,
  newerDispatches,
  type ReleasableCall,
  type ReleasePermissions,
  resolveReleasePermissions,
} from './lib/call-release';
import {
  callHasRoute,
  callRouteInstanceForUnit,
  callRouteInstancesOf,
  callRouteName,
  callRoutePlanEndpoints,
  callRoutePlanId,
  callRoutePlanSummary,
  filterCallRoutePlans,
  isCallRouteRunning,
  routeEndpointText,
} from './lib/call-route';
import { getScheduledDispatchPrefill, isDispatchTimeTooSoon, MIN_DISPATCH_LEAD_MINUTES, toDispatchOnUtc } from './lib/call-schedule';
import { callIntakeSource, intakeScreeningLabelKey, type IntakeSource, intakeSourceLabel } from './lib/call-source';
import { CallState, isClosedCall, isPendingCall, isScheduledCall, scheduledDispatchUtc, timeAgo } from './lib/call-time';
import { CLOSE_CALL_TYPES, getCallCloseErrorMessage } from './lib/close-call';
import {
  type BoardRank,
  boundsAround,
  buildDispatchMapOverlay,
  callLocationOf,
  type DispatchMapOverlay,
  formatDistance,
  formatDistanceEta,
  formatDuration,
  formatEta,
  NEAREST_BADGE_COUNT,
  positionNote,
  rankBoardPersonnel,
  rankBoardUnits,
  type RecipientSort,
} from './lib/dispatch-board';
import { buildAddResourcesRequest, dispatchesToSelection, isDispatchSelectionEmpty, mergeDispatchSelections, selectionSize } from './lib/dispatch-selection';
import { createFieldPolicy, describeCallFields, type NewCallFieldPolicy, type PolicyFieldValues, toNewCallFieldKey } from './lib/field-policy';
import { getMissingCallFieldsFromRefusal } from './lib/server-refusal';
import { callsNav, type FeatureNavEntry } from './nav';
import { CALL_ROUTE_PATTERNS, callCorrect, callDetail, callEdit, callNew, callRoutes, PENDING_CALLS_ROUTE } from './routes';
import CallDetailScreen, { type CallDetailScreenProps } from './screens/call-detail';
import CallEditScreen from './screens/call-edit';
import CallFormScreen, { type CallFormCreated, type CallFormLocation, type CallFormScreenProps } from './screens/call-form';
import CallListScreen, { type CallListScreenProps } from './screens/call-list';
import CallNewScreen from './screens/call-new';

// Screens
export {
  CallDetailScreen,
  type CallDetailScreenProps,
  CallEditScreen,
  type CallFormCreated,
  type CallFormLocation,
  CallFormScreen,
  type CallFormScreenProps,
  CallListScreen,
  type CallListScreenProps,
  CallNewScreen,
  ExternalPagingProvider,
};

// Components
export {
  CallCard,
  type CallCardDensity,
  type CallCardProps,
  type CallCardTimerState,
  CallFilesModal,
  CallFiltersBar,
  type CallFiltersBarProps,
  CallImagesModal,
  CallMenu,
  type CallMenuAction,
  type CallMenuItem,
  type CallMenuProps,
  CallNotesModal,
  CallNotesPanel,
  type CallNotesPanelProps,
  type ChipOption,
  CloseCallSheet,
  type CloseCallSheetProps,
  DetailRow,
  type DetailRowProps,
  DispatchSelectionModal,
  type DispatchSelectionModalProps,
  DispatchTicker,
  type DispatchTickerProps,
  OfflineCallBanner,
  type OfflineCallBannerProps,
  OptionChips,
  type OptionChipsProps,
  QUEUED_CALL_COLORS,
  QueuedCallBadge,
  type QueuedCallBadgeProps,
  summarizeDispatchSelection,
  SyncedCallNoticeRow,
  SyncedCallNotices,
  type SyncedCallNoticesProps,
};

// Recipient picker: who a call's dispatch or a new message goes to
export {
  emptyRecipientSelection,
  everyoneRecipientSelection,
  type RecipientPickerEntry,
  RecipientPickerModal,
  type RecipientPickerModalProps,
  type RecipientPickerSection,
  type RecipientPickerSelection,
  summarizeRecipientSelection,
} from './components/recipient-picker';

// Detail tab registry
export {
  BUILT_IN_CALL_DETAIL_TABS,
  CALL_DETAIL_TAB_IDS,
  type CallDetailTabContext,
  type CallDetailTabDefinition,
  getCallDetailTabs,
  registerBuiltInCallDetailTabs,
  registerCallDetailTab,
  resolveCallDetailTabs,
  unregisterCallDetailTab,
  useRegisteredCallDetailTabs,
};

// Call form and detail hook points (run cards; replacements for the built-in contact picker, map picker, custom fields)
export {
  type AddResourcesRecommendationProps,
  type AudioClipHandle,
  type CallDetailActionProps,
  type CallFormHookPoints,
  type ContactPickerProps,
  getCallFormHookPoints,
  type LocationPickerProps,
  registerCallFormHookPoints,
  type RunCardRecommendationProps,
  type StaticLocationMapProps,
  useCallFormHookPoints,
} from './hook-points';

// Hooks
export {
  CALL_LIST_REFRESH_EVENTS,
  type CallListData,
  type DispatchRecipients,
  useCallAssignmentContext,
  useCallList,
  type UseCallListOptions,
  useCallTemplates,
  useDispatchRecipients,
  useHasActiveIncidentCommand,
  useIsOnline,
  useNewCallFieldPolicy,
};

// Pure helpers
export {
  BUILT_IN_PRIORITIES,
  type CallAssignmentContext,
  type CallFormEditContext,
  type CallFormValues,
  type CallListFilters,
  type CallListTab,
  CallState,
  callToFormValues,
  callTypeName,
  CLOSE_CALL_TYPES,
  createFieldPolicy,
  createRequestToFormValues,
  defaultPriorityId,
  describeCallFields,
  type DispatchSelection,
  EMPTY_CALL_FILTERS,
  EMPTY_DISPATCH_SELECTION,
  filterCalls,
  getCallCloseErrorMessage,
  getDispatchTypeStyle,
  getUniqueDispatches,
  isClosedCall,
  isCurrentUserOnCall,
  isPendingCall,
  isScheduledCall,
  isUnitDispatchType,
  keepHiddenEditFieldsUnchanged,
  matchesCallQuery,
  missingPolicyFields,
  type NewCallFieldPolicy,
  parseCoordinates,
  type PolicyFieldValues,
  type PriorityOption,
  priorityOptions,
  readableColors,
  readableTextColor,
  resolvePriority,
  scheduledDispatchUtc,
  timeAgo,
  toCreateCallRequest,
  toNewCallFieldKey,
  toUpdateCallRequest,
  validateCallForm,
};

// Routes and nav
export { CALL_ROUTE_PATTERNS, callCorrect, callDetail, callEdit, callNew, callRoutes, callsNav, type FeatureNavEntry, PENDING_CALLS_ROUTE };

// Call actions (Dispatch baseline) and who may take them
export {
  AddResourcesSheet,
  type AddResourcesSheetProps,
  type BoardRank,
  boundsAround,
  buildAddResourcesRequest,
  buildDispatchMapOverlay,
  CallConfirmDialog,
  type CallConfirmDialogProps,
  callDestinationTarget,
  callDestinationText,
  type CallDispatchNowControls,
  callDisplayName,
  callDisplayText,
  type CallFreeDestination,
  callFreeDestination,
  callHasDestination,
  callHasRoute,
  callIntakeSource,
  callLocationOf,
  callLocationTarget,
  CallModalFrame,
  type CallModalFrameProps,
  type CallPermissionInput,
  type CallPermissions,
  type CallPersonCandidate,
  callPoint,
  type CallRelease,
  type CallResourceLists,
  type CallRights,
  callRouteInstanceForUnit,
  callRouteInstancesOf,
  callRouteName,
  callRoutePlanEndpoints,
  callRoutePlanId,
  callRoutePlanSummary,
  type CallsCapability,
  CallSummaryModal,
  type CallSummaryModalProps,
  type CallTextField,
  type CallTextFields,
  type CallUnitCandidate,
  canReleaseFromCall,
  crewOnCall,
  destinationPoiLabel,
  dispatchesToSelection,
  type DispatchMapOverlay,
  type DispatchSnapshot,
  filterCallRoutePlans,
  filterDestinationPois,
  formatDistance,
  formatDistanceEta,
  formatDuration,
  formatEta,
  getMissingCallFieldsFromRefusal,
  getReleasedPersonnel,
  getReleasedUnits,
  getScheduledDispatchPrefill,
  IntakeScreeningBadge,
  type IntakeScreeningBadgeProps,
  intakeScreeningLabelKey,
  type IntakeSource,
  IntakeSourceBadge,
  type IntakeSourceBadgeProps,
  intakeSourceLabel,
  isCallReporter,
  isCallRouteRunning,
  isDispatchSelectionEmpty,
  isDispatchTimeTooSoon,
  isPersonDispatchedToCall,
  isPersonOnCall,
  isPersonReleasableFromCall,
  isPersonReleasedFromCall,
  isUnitDispatchedToCall,
  isUnitOnCall,
  isUnitReleasedFromCall,
  isUsablePoint,
  mayChangeCall,
  mergeDispatchSelections,
  MIN_DISPATCH_LEAD_MINUTES,
  NEAREST_BADGE_COUNT,
  newerDispatches,
  positionNote,
  rankBoardPersonnel,
  rankBoardUnits,
  type RecipientSort,
  type ReleasableCall,
  type ReleaseCall,
  type ReleaseFromCall,
  type ReleasePermissions,
  type ReleaseTarget,
  resolveCallPermissions,
  resolveReleasePermissions,
  revealedCallText,
  routeEndpointText,
  RoutePlanField,
  type RoutePlanFieldProps,
  RoutePlanPicker,
  type RoutePlanPickerProps,
  selectionSize,
  toDispatchOnUtc,
  useCallDispatchNow,
  type UseCallDispatchNowOptions,
  useCallPermissions,
  useCallPermissionsResolver,
  useCallRights,
  useReleaseFromCall,
  type UseReleaseFromCallOptions,
};
