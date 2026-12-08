// @resgrid/features/time-off — Shifts SM4 time off on the phone and tablet (free tier; Shifts.TimeOff, under the Shifts module).
// My time off (upcoming and past, Withdraw / Cancel / End early), Request time off (types, whole or partial days, a live
// preview, then a document), one request (history, documents, Approve / Deny with the audited outside-the-approvers warning),
// Who's off by day and the approval queue. Online only. Route files:
//   export { TimeOffScreen as default } from '@resgrid/features/time-off';
// Re-exported through one statement.
import { TimeOffAttach, type TimeOffAttachProps } from './components/time-off-attach';
import { TimeOffConfirmSheet, type TimeOffConfirmSheetProps } from './components/time-off-confirm-sheet';
import { TimeOffGate, type TimeOffGateProps } from './components/time-off-gate';
import { TimeOffList, type TimeOffListProps, TimeOffSectionHeader } from './components/time-off-list';
import { TimeOffPreview, type TimeOffPreviewProps } from './components/time-off-preview';
import { memberActionsFor, timeOffActionKey, TimeOffRow, type TimeOffRowProps, TimeOffTypeDot } from './components/time-off-row';
import { type TimeOffActionKind, type TimeOffActionRunner, useTimeOffAction } from './hooks/use-time-off-action';
import { type TimeOffVisibility, timeOffVisibility, type TimeOffVisibilityInput, useTimeOffVisibility } from './hooks/use-time-off-visibility';
import { pickTimeOffDocument, type TimeOffDocumentResult, type TimeOffDocumentSource } from './lib/time-off-document';
import {
  addLocalDays,
  departmentToday,
  formatLocalDate,
  formatTimeOffDates,
  formatTimeOffHours,
  groupEmployeesOffByDay,
  isPartialWindowValid,
  localDaySpan,
  parseLocalDate,
  sectionMyTimeOff,
  submittedMessageKey,
  type TimeOffDay,
  timeOffHistoryKey,
  timeOffRefusalKey,
  timeOffRefusalMessage,
  timeOffStateAction,
  timeOffStateKey,
  timeOffTypeColor,
  timeOffTypeLabel,
  toWireEndTime,
} from './lib/time-off-format';
import { timeOffNav } from './nav';
import { readTimeOffParam, TIME_OFF_ROUTE_PATTERNS, timeOffRoutes, type TimeOffTab } from './routes';
import { default as RequestTimeOffScreen, TIME_OFF_PREVIEW_DELAY_MS } from './screens/request-time-off';
import { default as TimeOffScreen } from './screens/time-off';
import { default as TimeOffDetailScreen, type TimeOffDetailScreenProps } from './screens/time-off-detail';

export {
  addLocalDays,
  departmentToday,
  formatLocalDate,
  formatTimeOffDates,
  formatTimeOffHours,
  groupEmployeesOffByDay,
  isPartialWindowValid,
  localDaySpan,
  memberActionsFor,
  parseLocalDate,
  pickTimeOffDocument,
  readTimeOffParam,
  RequestTimeOffScreen,
  sectionMyTimeOff,
  submittedMessageKey,
  TIME_OFF_PREVIEW_DELAY_MS,
  TIME_OFF_ROUTE_PATTERNS,
  timeOffActionKey,
  type TimeOffActionKind,
  type TimeOffActionRunner,
  TimeOffAttach,
  type TimeOffAttachProps,
  TimeOffConfirmSheet,
  type TimeOffConfirmSheetProps,
  type TimeOffDay,
  TimeOffDetailScreen,
  type TimeOffDetailScreenProps,
  type TimeOffDocumentResult,
  type TimeOffDocumentSource,
  TimeOffGate,
  type TimeOffGateProps,
  timeOffHistoryKey,
  TimeOffList,
  type TimeOffListProps,
  timeOffNav,
  TimeOffPreview,
  type TimeOffPreviewProps,
  timeOffRefusalKey,
  timeOffRefusalMessage,
  timeOffRoutes,
  TimeOffRow,
  type TimeOffRowProps,
  TimeOffScreen,
  TimeOffSectionHeader,
  timeOffStateAction,
  timeOffStateKey,
  type TimeOffTab,
  timeOffTypeColor,
  TimeOffTypeDot,
  timeOffTypeLabel,
  type TimeOffVisibility,
  timeOffVisibility,
  type TimeOffVisibilityInput,
  toWireEndTime,
  useTimeOffAction,
  useTimeOffVisibility,
};
