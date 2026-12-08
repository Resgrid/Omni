// @resgrid/features/shift-board — Shifts SM2 day board (Responder supervisors, Shifts.Workspace): one shift day's groups, needs and members
// with tap-to-assign, move and remove (this day only or from this day on). Re-exported through one statement.
import { ShiftDayBoardButton, type ShiftDayBoardButtonProps } from './components/shift-day-board-button';
import { shiftBoardNav } from './nav';
import { SHIFT_BOARD_ROUTE_PATTERNS, shiftBoardRoutes } from './routes';
import ShiftDayBoardScreen, { readShiftDayBoardParam, type ShiftDayBoardScreenProps } from './screens/shift-day-board';

export { readShiftDayBoardParam, SHIFT_BOARD_ROUTE_PATTERNS, shiftBoardNav, shiftBoardRoutes, ShiftDayBoardButton, type ShiftDayBoardButtonProps, ShiftDayBoardScreen, type ShiftDayBoardScreenProps };
