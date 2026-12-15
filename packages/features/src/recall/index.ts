// @resgrid/features/recall — Shifts SM5 emergency recall and deployment poll (Shifts.Recall, under the Shifts module): the member's open
// recalls (Coming with an ETA, or Can't come; by recall id or the `RC:{token}` push), and for Start Recall holders the recall list, the
// start form and the headcount console (refreshed every 10 seconds while open; close with a stand-down). Online only; deployment polls
// and deployment holds start and show on the website. Route files:
//   export { RecallScreen as default } from '@resgrid/features/recall';
// Re-exported through one statement.
import { RecallAnswerCard, type RecallAnswerCardProps, TokenRecallCard, type TokenRecallCardProps } from './components/recall-answer-card';
import { RecallGate, type RecallGateProps } from './components/recall-gate';
import { RecallList, type RecallListProps, RecallSectionHeader } from './components/recall-list';
import { RecallRow, type RecallRowProps } from './components/recall-row';
import { type RecallVisibility, recallVisibility, type RecallVisibilityInput, useRecallVisibility } from './hooks/use-recall-visibility';
import {
  formatRecallMoment,
  formatRecallUpdated,
  orderRecallResponses,
  parseEtaMinutes,
  parseNeededCount,
  RECALL_CONSOLE_REFRESH_MS,
  RECALL_EXTRA_CHANNELS,
  recallAnswerAction,
  recallAnswerKey,
  recallChannels,
  recallErrorKey,
  recallKindKey,
} from './lib/recall-format';
import { recallNav } from './nav';
import { readRecallParam, readRecallTokenParam, RECALL_ROUTE_PATTERNS, RECALL_TOKEN, recallRoutes, type RecallTab } from './routes';
import RecallScreen from './screens/recall';
import RecallConsoleScreen, { type RecallConsoleScreenProps } from './screens/recall-console';
import StartRecallScreen from './screens/start-recall';

export {
  formatRecallMoment,
  formatRecallUpdated,
  orderRecallResponses,
  parseEtaMinutes,
  parseNeededCount,
  readRecallParam,
  readRecallTokenParam,
  RECALL_CONSOLE_REFRESH_MS,
  RECALL_EXTRA_CHANNELS,
  RECALL_ROUTE_PATTERNS,
  RECALL_TOKEN,
  recallAnswerAction,
  RecallAnswerCard,
  type RecallAnswerCardProps,
  recallAnswerKey,
  recallChannels,
  RecallConsoleScreen,
  type RecallConsoleScreenProps,
  recallErrorKey,
  RecallGate,
  type RecallGateProps,
  recallKindKey,
  RecallList,
  type RecallListProps,
  recallNav,
  recallRoutes,
  RecallRow,
  type RecallRowProps,
  RecallScreen,
  RecallSectionHeader,
  type RecallTab,
  type RecallVisibility,
  recallVisibility,
  type RecallVisibilityInput,
  StartRecallScreen,
  TokenRecallCard,
  type TokenRecallCardProps,
  useRecallVisibility,
};
