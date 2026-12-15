// @resgrid/features/shift-bids — Workforce Pro SM8 bids and seniority, the member's side (shifts plan §4.16; Workforce.Pro +
// Workforce.Bids): My bid rounds and one round's turn (my place, who bids now, my picks; on my turn a vacation round's days or a shift,
// position or relief round's choices, and Finish my turn). Online only; running rounds and the seniority list stay on the website. Route
// files:
//   export { ShiftBidsScreen as default } from '@resgrid/features/shift-bids';
//   export { BidTurnScreen as default } from '@resgrid/features/shift-bids';
// Re-exported through one statement.
import { BidDayPicker, type BidDayPickerProps } from './components/bid-day-picker';
import { BidOptionRow, type BidOptionRowProps } from './components/bid-option-row';
import { BidPicksList, type BidPicksListProps } from './components/bid-picks-list';
import { BidRoundCard, type BidRoundCardProps } from './components/bid-round-card';
import { ShiftBidsAccessBanner, ShiftBidsGate, type ShiftBidsGateProps } from './components/shift-bids-gate';
import { type ShiftBidsFlagStatus, shiftBidsFlagStatus, type ShiftBidsVisibility, shiftBidsVisibility, type ShiftBidsVisibilityInput, useShiftBidsVisibility } from './hooks/use-shift-bids-visibility';
import {
  type BidDaySelection,
  bidderStateKey,
  bidErrorKey,
  bidOptionLabel,
  bidPeriod,
  bidReasonKey,
  bidRoundKindKey,
  bidRoundStatusAction,
  bidRoundStatusKey,
  checkVacationPick,
  daysPerPick,
  EMPTY_DAY_SELECTION,
  formatBidDay,
  formatBidDayRange,
  fullDaySet,
  initialPickerMonth,
  isStaleTurnError,
  isVacationRound,
  livePickCount,
  monthWeeks,
  myBidLedger,
  nextDaySelection,
  periodMonths,
  placesByDay,
  selectionDays,
  type VacationCheck,
} from './lib/shift-bid-format';
import { shiftBidsNav } from './nav';
import { readBidRoundParam, SHIFT_BID_ROUTE_PATTERNS, shiftBidRoutes } from './routes';
import { type BidTurnScreenProps, default as BidTurnScreen } from './screens/bid-turn';
import { default as ShiftBidsScreen } from './screens/shift-bids';

export {
  BidDayPicker,
  type BidDayPickerProps,
  type BidDaySelection,
  bidderStateKey,
  bidErrorKey,
  bidOptionLabel,
  BidOptionRow,
  type BidOptionRowProps,
  bidPeriod,
  BidPicksList,
  type BidPicksListProps,
  bidReasonKey,
  BidRoundCard,
  type BidRoundCardProps,
  bidRoundKindKey,
  bidRoundStatusAction,
  bidRoundStatusKey,
  BidTurnScreen,
  type BidTurnScreenProps,
  checkVacationPick,
  daysPerPick,
  EMPTY_DAY_SELECTION,
  formatBidDay,
  formatBidDayRange,
  fullDaySet,
  initialPickerMonth,
  isStaleTurnError,
  isVacationRound,
  livePickCount,
  monthWeeks,
  myBidLedger,
  nextDaySelection,
  periodMonths,
  placesByDay,
  readBidRoundParam,
  selectionDays,
  SHIFT_BID_ROUTE_PATTERNS,
  shiftBidRoutes,
  ShiftBidsAccessBanner,
  type ShiftBidsFlagStatus,
  shiftBidsFlagStatus,
  ShiftBidsGate,
  type ShiftBidsGateProps,
  shiftBidsNav,
  ShiftBidsScreen,
  type ShiftBidsVisibility,
  shiftBidsVisibility,
  type ShiftBidsVisibilityInput,
  useShiftBidsVisibility,
  type VacationCheck,
};
