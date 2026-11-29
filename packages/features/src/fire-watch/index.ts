// @resgrid/features/fire-watch — fire watches and impairments on the phone (Industrial ERT G3 FW3; Readiness Pro + flag
// Readiness.FireWatch). Rounds go through the outbox (offline-capable, one entry per RequestId); accept, hand over and close
// need the server; impairments are read only. Route files: export { FireWatchesScreen as default } from
// '@resgrid/features/fire-watch'. Re-exported through one statement.
import { FireWatchHomeCard, type FireWatchHomeCardProps } from './components/fire-watch-home-card';
import { FireWatchReminders } from './components/fire-watch-reminders';
import { FireWatchRow, type FireWatchRowProps } from './components/fire-watch-row';
import { HandoverSheet, type HandoverSheetProps } from './components/handover-sheet';
import { useFireWatchVisibility } from './hooks/use-fire-watch-visibility';
import {
  FIRE_WATCH_REMINDER_PREFIX,
  fireWatchReminderPrefix,
  fireWatchReminders,
  holdsWatch,
  plannedRoundTimes,
  ROUND_REMINDER_HORIZON_MS,
  ROUND_REMINDERS_PER_WATCH,
  type RoundReminderOptions,
  type RoundReminderText,
} from './lib/round-reminders';
import { FIRE_WATCH_FLAG, type FireWatchVisibility, fireWatchVisibility, formatCountdown, handoverCandidates, myWatcherRow, type RoundClock, roundClock, sortMyWatches } from './lib/watch-format';
import { fireWatchNav } from './nav';
import { FIRE_WATCH_ROUTE_PATTERNS, fireWatchRoutes, readFireWatchParam } from './routes';
import { default as FireWatchDetailScreen } from './screens/fire-watch-detail';
import { default as FireWatchesScreen } from './screens/fire-watches';
import { default as FireImpairmentDetailScreen } from './screens/impairment-detail';

export {
  FIRE_WATCH_FLAG,
  FIRE_WATCH_REMINDER_PREFIX,
  FIRE_WATCH_ROUTE_PATTERNS,
  FireImpairmentDetailScreen,
  FireWatchDetailScreen,
  FireWatchesScreen,
  FireWatchHomeCard,
  type FireWatchHomeCardProps,
  fireWatchNav,
  fireWatchReminderPrefix,
  FireWatchReminders,
  fireWatchReminders,
  fireWatchRoutes,
  FireWatchRow,
  type FireWatchRowProps,
  type FireWatchVisibility,
  fireWatchVisibility,
  formatCountdown,
  handoverCandidates,
  HandoverSheet,
  type HandoverSheetProps,
  holdsWatch,
  myWatcherRow,
  plannedRoundTimes,
  readFireWatchParam,
  ROUND_REMINDER_HORIZON_MS,
  ROUND_REMINDERS_PER_WATCH,
  type RoundClock,
  roundClock,
  type RoundReminderOptions,
  type RoundReminderText,
  sortMyWatches,
  useFireWatchVisibility,
};
