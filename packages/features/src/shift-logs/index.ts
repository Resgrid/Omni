// @resgrid/features/shift-logs — Workforce Pro shift log and handover (shifts plan §11.6 SM12; Workforce.Pro + Workforce.ShiftLog): My
// crew's log and one log with its activity digest, entries (offline through the encrypted outbox) and handover (sign off, acknowledge,
// finalize; online). Route files:
//   export { MyCrewLogsScreen as default } from '@resgrid/features/shift-logs';
// Re-exported through one statement.
import { ShiftLogDigest, type ShiftLogDigestProps } from './components/shift-log-digest';
import { ShiftLogEntries, type ShiftLogEntriesProps } from './components/shift-log-entries';
import { ShiftLogHandover, type ShiftLogHandoverProps } from './components/shift-log-handover';
import { ShiftLogsAccessBanner, ShiftLogsGate, type ShiftLogsGateProps } from './components/shift-logs-gate';
import { type ShiftLogsFlagStatus, shiftLogsFlagStatus, type ShiftLogsVisibility, shiftLogsVisibility, type ShiftLogsVisibilityInput, useShiftLogsVisibility } from './hooks/use-shift-logs-visibility';
import {
  DIGEST_LINES_SHOWN,
  digestLineRoute,
  digestSourceKey,
  formatLogTime,
  formatLogWindow,
  shiftLogErrorCode,
  shiftLogErrorKey,
  shiftLogStateAction,
  shiftLogStateKey,
  type ShiftLogTargets,
} from './lib/shift-log-format';
import { shiftLogsNav } from './nav';
import { readShiftLogParam, SHIFT_LOG_ROUTE_PATTERNS, shiftLogRoutes } from './routes';
import { default as MyCrewLogsScreen } from './screens/my-crew-logs';
import { default as ShiftLogDetailScreen, type ShiftLogDetailScreenProps } from './screens/shift-log-detail';

export {
  DIGEST_LINES_SHOWN,
  digestLineRoute,
  digestSourceKey,
  formatLogTime,
  formatLogWindow,
  MyCrewLogsScreen,
  readShiftLogParam,
  SHIFT_LOG_ROUTE_PATTERNS,
  ShiftLogDetailScreen,
  type ShiftLogDetailScreenProps,
  ShiftLogDigest,
  type ShiftLogDigestProps,
  ShiftLogEntries,
  type ShiftLogEntriesProps,
  shiftLogErrorCode,
  shiftLogErrorKey,
  ShiftLogHandover,
  type ShiftLogHandoverProps,
  shiftLogRoutes,
  ShiftLogsAccessBanner,
  type ShiftLogsFlagStatus,
  shiftLogsFlagStatus,
  ShiftLogsGate,
  type ShiftLogsGateProps,
  shiftLogsNav,
  shiftLogStateAction,
  shiftLogStateKey,
  type ShiftLogsVisibility,
  shiftLogsVisibility,
  type ShiftLogsVisibilityInput,
  type ShiftLogTargets,
  useShiftLogsVisibility,
};
