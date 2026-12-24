import type { NotificationTarget } from '@resgrid/notifications';
import type { Href } from 'expo-router';

import { getHrefBuilders, type HrefBuilders } from './href';

/**
 * Maps a push/inbox target to the variant's route (notifications' `resolveRoute`). Null means this variant has no
 * screen for it, and notifications falls back to the push modal. Ids were already checked with `isSafeRouteId`.
 */
export function resolveNotificationRoute(target: NotificationTarget, href: HrefBuilders = getHrefBuilders()): Href | null {
  switch (target.kind) {
    case 'call':
      return href.callDetail(target.id);
    case 'chat':
      return href.chatChannel(target.id);
    case 'chatbot':
      return href.chatbot();
    case 'weatherAlert':
      return href.weatherAlertDetail(target.id);
    case 'message':
      return href.messageDetail(target.id);
    case 'workOrder':
      return href.workOrderDetail(target.id);
    case 'signInApproval':
      // ApproveSignInScreen reads the request from the `id` parameter (auth-ui authRoutes.approveSignIn).
      return href.build('approveSignIn', {}, { id: target.id });
    case 'recurringCallAlert':
      // A recurring call alert (Dispatch, `calls.recurringCalls`): the alerts list, with the tapped alert picked out.
      return href.build('recurringCallAlerts', {}, { alertId: target.id });
    case 'deskItem':
      // Dispatcher desk work (Dispatch, `calls.dispatcherDesk`): the desk with the item picked (opened on a phone).
      return href.build('dispatcherDesk', {}, { itemId: target.id });
    case 'deskIntakeReview':
      return href.build('dispatcherDeskIntakeReview', { id: target.id });
    case 'deskBreak':
      // A break reminder or "break over": the desk's breaks screen.
      return href.build('dispatcherDesk', {}, { breakId: target.id });
    case 'fireWatch':
      // A fire watch alert (assigned, handover offered, round missed or escalated, issue found) or a round reminder.
      return href.fireWatchDetail(target.id);
    case 'fireImpairment':
      // An impairment over its out-of-service threshold.
      return href.fireImpairmentDetail(target.id);
    case 'timeOff':
      // A time off request waiting for you, escalated to you, or decided / cancelled: its detail (TimeOffGate sends a
      // department without Shifts.TimeOff home). Null in variants without the screen.
      return href.timeOffDetail(target.id);
    case 'vacancyOffer':
      // A shift vacancy offer (or its outcome): My offers with the offer's token, which picks it out or answers it by token
      // (VacanciesGate sends a department without Shifts.Vacancies home). Null in variants without the screen.
      return href.build('shiftVacancies', {}, { token: target.id });
    case 'recall':
      // An emergency recall or deployment poll: My recalls with the answer token (Coming with an ETA, or Can't come).
      return href.build('shiftRecall', {}, { token: target.id });
    case 'shiftDay':
      // A shift notice (roster change, sign-up decision, trade, approval waiting, day starting): that shift day. Null in variants
      // without Shifts, so the push modal shows the notice without "View".
      return href.shiftDay(target.id);
    case 'bidTurn':
      // A bid round opened, your turn started or your turn ran out: that round's turn screen (ShiftBidsGate sends a department without
      // Workforce.Bids home). Null in variants without the screen, so the push modal shows the notice without "View".
      return href.shiftBidTurn(target.id);
    case 'unitStatusTimer':
      // The unit's own status timer (a notification the app scheduled): its status console, where the crew updates it.
      return href.unitConsole();
    case 'notification':
    case 'communicationTest':
    // The announcement comes up full screen wherever the member lands (features/announcements).
    case 'announcement':
      return null;
    default:
      return null;
  }
}
