// @resgrid/features/timecards — Workforce Pro SM7 time and pay (shifts plan §14; Workforce.Pro + Workforce.Timecards): My timecard by pay
// period (lines, pay, findings, comp time, balances, history, sign and submit), the time clock, leave balances and a bank's ledger, and
// for approvers the period board with a member's card (approve, return, overrides, punch corrections). Online only; lock, payroll export
// and pay setup stay on the website. Route files:
//   export { TimecardsScreen as default } from '@resgrid/features/timecards';
// Re-exported through one statement.
import { BalancesPanel } from './components/balances-panel';
import { MemberPunches, type MemberPunchesProps } from './components/member-punches';
import { MyTimecardPanel, type MyTimecardPanelProps } from './components/my-timecard-panel';
import { TimeClockPanel, type TimeClockPanelProps } from './components/time-clock-panel';
import { TimecardBoardPanel } from './components/timecard-board-panel';
import { TimecardView, type TimecardViewProps } from './components/timecard-view';
import { TimecardsAccessBanner, TimecardsGate, type TimecardsGateProps } from './components/timecards-gate';
import { type TimecardsFlagStatus, timecardsFlagStatus, type TimecardsVisibility, timecardsVisibility, type TimecardsVisibilityInput, useTimecardsVisibility } from './hooks/use-timecards-visibility';
import {
  adjacentPeriodDates,
  compElectionMax,
  effectivePunches,
  findingBlocks,
  formatHours,
  formatPeriod,
  isManualEntry,
  lineWindow,
  timecardErrorKey,
  timecardStateKey,
  type TimecardTab,
  timecardTabs,
} from './lib/timecard-format';
import { timecardsNav } from './nav';
import { readTimecardParam, TIMECARD_ROUTE_PATTERNS, timecardRoutes } from './routes';
import { type BankLedgerScreenProps, default as BankLedgerScreen } from './screens/bank-ledger';
import { default as TimecardDetailScreen, type TimecardDetailScreenProps } from './screens/timecard-detail';
import { default as TimecardsScreen } from './screens/timecards';

export {
  adjacentPeriodDates,
  BalancesPanel,
  BankLedgerScreen,
  type BankLedgerScreenProps,
  compElectionMax,
  effectivePunches,
  findingBlocks,
  formatHours,
  formatPeriod,
  isManualEntry,
  lineWindow,
  MemberPunches,
  type MemberPunchesProps,
  MyTimecardPanel,
  type MyTimecardPanelProps,
  readTimecardParam,
  TIMECARD_ROUTE_PATTERNS,
  TimecardBoardPanel,
  TimecardDetailScreen,
  type TimecardDetailScreenProps,
  timecardErrorKey,
  timecardRoutes,
  TimecardsAccessBanner,
  type TimecardsFlagStatus,
  timecardsFlagStatus,
  TimecardsGate,
  type TimecardsGateProps,
  timecardsNav,
  TimecardsScreen,
  timecardStateKey,
  type TimecardsVisibility,
  timecardsVisibility,
  type TimecardsVisibilityInput,
  type TimecardTab,
  timecardTabs,
  TimecardView,
  type TimecardViewProps,
  TimeClockPanel,
  type TimeClockPanelProps,
  useTimecardsVisibility,
};
