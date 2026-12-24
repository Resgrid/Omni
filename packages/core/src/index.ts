// @resgrid/core (layer L1) — platform core shared by all five apps (omni-plan §5.2, §7.1).
// Imports only @resgrid/config among Omni packages; never stores, UI, or higher layers.

export * from './analytics/analytics-service';
export type { AnalyticsEventProperties, CountlyClient } from './analytics/types';
export { isDev, isJest } from './dev';
export * from './env/env';
export * from './lifecycle/app-lifecycle';
export * from './lifecycle/user-activity';
export * from './logging/logger';
export * from './logging/sanitize';
export * from './logging/types';
export * from './navigation/router';
export * from './platform/platform';
export * from './sentry/filters';
export * from './sentry/sentry';
export * from './updates/app-updates';
export type {
  AppUpdateApplyResult,
  AppUpdateApplyTrigger,
  AppUpdateCheckTrigger,
  AppUpdateRestartGuard,
  AppUpdatesState,
  AppUpdateStatus,
  CurrentAppUpdate,
  PendingAppUpdate,
  UpdatesCheckResult,
  UpdatesFetchResult,
  UpdatesManifestLike,
  UpdatesModule,
} from './updates/types';
export * from './updates/use-app-updates';
export * from './utils/dates';
export * from './utils/keep-alive';

// Scan label codes (Industrial ERT G5 M3); the utilities stay alphabetical across this break.
export * from './utils/label-codes';
export * from './utils/request-errors';
export * from './utils/route-ids';
export * from './utils/single-flight';

// Numbers typed with a decimal comma or point, read the way the server does.
export * from './utils/decimal-text';
