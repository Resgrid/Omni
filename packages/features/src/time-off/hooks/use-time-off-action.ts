import { type TimeOffActionOutcome, useTimeOffStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { showToast } from '@resgrid/ui';
import { useCallback, useState } from 'react';

import { timeOffRefusalMessage } from '../lib/time-off-format';

/** What a member or approver can do to a request (each only when the server's flag says so). */
export type TimeOffActionKind = 'withdraw' | 'cancel' | 'end_early' | 'approve' | 'deny';

const DONE_KEYS: Record<TimeOffActionKind, string> = {
  withdraw: 'time_off.done.withdrawn',
  cancel: 'time_off.done.cancelled',
  end_early: 'time_off.done.ended',
  approve: 'time_off.done.approved',
  deny: 'time_off.done.denied',
};

export interface TimeOffActionRunner {
  /** The action still out, if any (its button shows a spinner; the others wait). */
  busy: TimeOffActionKind | null;
  /** Sends the action (online only) and says what happened in a toast; a refusal is its own message. */
  run: (kind: TimeOffActionKind, requestId: number, note?: string | null) => Promise<TimeOffActionOutcome>;
}

/** Withdraw, cancel, end early, approve and deny: one at a time, each answered with a toast. */
export function useTimeOffAction(): TimeOffActionRunner {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState<TimeOffActionKind | null>(null);

  const run = useCallback(
    async (kind: TimeOffActionKind, requestId: number, note?: string | null): Promise<TimeOffActionOutcome> => {
      setBusy(kind);

      try {
        const store = useTimeOffStore.getState();
        const outcome = kind === 'end_early' ? await store.endEarly(requestId) : kind === 'approve' || kind === 'deny' ? await store.decide(requestId, kind === 'approve', note) : await store.cancel(requestId, note);

        if (outcome.success) showToast('success', t(DONE_KEYS[kind]));
        else showToast('error', timeOffRefusalMessage(t, outcome, i18n.language));

        return outcome;
      } finally {
        setBusy(null);
      }
    },
    [i18n.language, t]
  );

  return { busy, run };
}
