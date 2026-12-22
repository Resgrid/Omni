/**
 * Pushes that arrive while the app is open (a native foreground receipt; a web or desktop push to a focused page),
 * announced to the modules that refresh on them. A push is often the first sign of a change the realtime hub has not
 * delivered yet (it was reconnecting, or the phone just woke), so a module that follows server state (Unit: the call
 * the unit is dispatched to) re-reads it here too. Announced whether or not the alert itself is held back.
 */
import { logger } from '@resgrid/core';

import type { PushNotificationData } from './push-modal-store';

type PushReceivedListener = (notification: PushNotificationData) => void;

const listeners = new Set<PushReceivedListener>();

/** Listens for pushes that arrive while the app is open; returns the unsubscribe. */
export function onPushReceived(listener: PushReceivedListener): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** Tells every listener a push arrived; one listener's failure never stops the rest or the push's own handling. */
export function announcePushReceived(notification: PushNotificationData): void {
  for (const listener of [...listeners]) {
    try {
      listener(notification);
    } catch (error) {
      logger.warn({ message: 'A push received listener failed', context: { error: error instanceof Error ? error.message : String(error) } });
    }
  }
}

/** Test helper. */
export function resetPushReceivedListenersForTests(): void {
  listeners.clear();
}
