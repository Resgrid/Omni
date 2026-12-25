import { useTranslation } from '@resgrid/i18n';
import React, { type ReactElement, useCallback, useState } from 'react';

import { ConfirmDialog } from '../components/confirm-dialog';
import { useLeaveGuard } from './use-leave-guard';

export interface UnsavedChanges {
  /** The question; render it anywhere in the page. */
  dialog: ReactElement;
  /** Call once the work is saved, before leaving, so the page is left without a question. */
  release: () => void;
}

/** "Discard what you entered?" for a form page: leaving it with `isDirty` asks first, whichever way it is left. */
export function useUnsavedChanges(isDirty: boolean): UnsavedChanges {
  const { t } = useTranslation();
  const [held, setHeld] = useState<{ leave: () => void } | null>(null);

  const release = useLeaveGuard(
    isDirty,
    useCallback((leave) => setHeld({ leave }), [])
  );

  const discard = () => {
    setHeld(null);
    held?.leave();
  };

  return {
    release,
    dialog: (
      <ConfirmDialog
        isOpen={held !== null}
        title={t('unsaved_changes.title')}
        message={t('unsaved_changes.message')}
        cancelLabel={t('unsaved_changes.keep_editing')}
        confirmLabel={t('unsaved_changes.discard')}
        destructive
        onCancel={() => setHeld(null)}
        onConfirm={discard}
        testID="unsaved-changes"
      />
    ),
  };
}
