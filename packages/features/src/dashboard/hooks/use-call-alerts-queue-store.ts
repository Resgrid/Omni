import { create } from 'zustand';

import { type CallAlertQueue, dismissCallAlert, EMPTY_CALL_ALERT_QUEUE, enqueueCallAlert, pruneCallAlerts, rotateCallAlerts, stepCallAlert, toggleCallAlertPause } from '../lib/call-alerts';

export interface CallAlertsQueueState extends CallAlertQueue {
  enqueue: (callId: string, now: number, displayTimeMs: number) => void;
  prune: (now: number, openCallIds?: ReadonlySet<string>) => void;
  rotate: (now: number, rotationTimeMs: number) => void;
  step: (direction: 1 | -1, now: number, rotationTimeMs: number) => void;
  togglePause: (now: number, rotationTimeMs: number) => void;
  dismiss: (callId: string, now: number) => void;
  clear: () => void;
}

const queueOf = (state: CallAlertQueue): CallAlertQueue => ({
  entries: state.entries,
  currentCallId: state.currentCallId,
  rotationStartedAt: state.rotationStartedAt,
  pausedRemainingMs: state.pausedRemainingMs,
});

/**
 * The calls up on the board's call alert overlay (in memory only: a restarted board starts empty, and only calls that
 * come in afterwards alert). Every change goes through the pure functions in `lib/call-alerts`.
 */
export const useCallAlertsQueueStore = create<CallAlertsQueueState>()((set) => {
  const apply = (change: (queue: CallAlertQueue) => CallAlertQueue) =>
    set((state) => {
      const before = queueOf(state);
      const after = change(before);

      return after === before ? state : after;
    });

  return {
    ...EMPTY_CALL_ALERT_QUEUE,
    enqueue: (callId, now, displayTimeMs) => apply((queue) => enqueueCallAlert(queue, callId, now, displayTimeMs)),
    prune: (now, openCallIds) => apply((queue) => pruneCallAlerts(queue, now, openCallIds)),
    rotate: (now, rotationTimeMs) => apply((queue) => rotateCallAlerts(queue, now, rotationTimeMs)),
    step: (direction, now, rotationTimeMs) => apply((queue) => stepCallAlert(queue, direction, now, rotationTimeMs)),
    togglePause: (now, rotationTimeMs) => apply((queue) => toggleCallAlertPause(queue, now, rotationTimeMs)),
    dismiss: (callId, now) => apply((queue) => dismissCallAlert(queue, callId, now)),
    clear: () => set(EMPTY_CALL_ALERT_QUEUE),
  };
});
