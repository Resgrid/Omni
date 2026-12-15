// @resgrid/features/shift-coverage — Shifts SM4 coverage look-ahead (free tier; Shifts.Coverage, under the Shifts module), for members who
// supervise shifts: the shift days ahead short of a group role, a seat or the minimum on the day, and the open shortfall alerts, each
// opening its shift day. Read only and online; coverage alert settings are managed on the website. Route file:
//   export { CoverageScreen as default } from '@resgrid/features/shift-coverage';
// Re-exported through one statement.
import { CoverageAlertCard, type CoverageAlertCardProps } from './components/coverage-alert-card';
import { CoverageGate, type CoverageGateProps } from './components/coverage-gate';
import { CoverageNeedCard, type CoverageNeedCardProps } from './components/coverage-need-card';
import { type CoverageFlagStatus, coverageFlagStatus, type CoverageVisibility, coverageVisibility, type CoverageVisibilityInput, useCoverageVisibility } from './hooks/use-coverage-visibility';
import { COVERAGE_DAY_CHOICES, type CoverageDay, coverageNeedLabel, groupNeedsByDay, sortAlerts } from './lib/coverage-format';
import { coverageNav } from './nav';
import { COVERAGE_ROUTE_PATTERNS, coverageRoutes, type CoverageTab } from './routes';
import CoverageScreen from './screens/coverage';

export {
  COVERAGE_DAY_CHOICES,
  COVERAGE_ROUTE_PATTERNS,
  CoverageAlertCard,
  type CoverageAlertCardProps,
  type CoverageDay,
  type CoverageFlagStatus,
  coverageFlagStatus,
  CoverageGate,
  type CoverageGateProps,
  coverageNav,
  CoverageNeedCard,
  type CoverageNeedCardProps,
  coverageNeedLabel,
  coverageRoutes,
  CoverageScreen,
  type CoverageTab,
  type CoverageVisibility,
  coverageVisibility,
  type CoverageVisibilityInput,
  groupNeedsByDay,
  sortAlerts,
  useCoverageVisibility,
};
