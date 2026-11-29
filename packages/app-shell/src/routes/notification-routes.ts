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
    case 'deskBreak':
      // A break reminder or "break over": the desk's breaks screen.
      return href.build('dispatcherDesk', {}, { breakId: target.id });
    case 'fireWatch':
      // A fire watch alert (assigned, handover offered, round missed or escalated, issue found) or a round reminder.
      return href.fireWatchDetail(target.id);
    case 'fireImpairment':
      // An impairment over its out-of-service threshold.
      return href.fireImpairmentDetail(target.id);
    case 'unitStatusTimer':
      // The unit's own status timer (a notification the app scheduled): its status console, where the crew updates it.
      return href.unitConsole();
    case 'notification':
    case 'communicationTest':
      return null;
    default:
      return null;
  }
}
