import { useTradeLedgerStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import type { TradeLedgerDebt } from '@resgrid/models';
import { showToast } from '@resgrid/ui';
import { useState } from 'react';

import { tradeLedgerErrorKey } from '../lib/trade-ledger-format';

export interface ForgiveFlow {
  /** The debt the sheet is open for (null: closed). */
  debt: TradeLedgerDebt | null;
  busy: boolean;
  error: string | null;
  open: (debt: TradeLedgerDebt) => void;
  close: () => void;
  confirm: (hours: number | null) => Promise<void>;
}

/** Forgiving hours on a debt from a ledger screen: the sheet's state, the write, and what the member is told. */
export function useForgive(): ForgiveFlow {
  const { t } = useTranslation();
  const [debt, setDebt] = useState<TradeLedgerDebt | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = (next: TradeLedgerDebt) => {
    setError(null);
    setDebt(next);
  };

  const close = () => {
    if (busy) return;
    setError(null);
    setDebt(null);
  };

  const confirm = async (hours: number | null): Promise<void> => {
    if (!debt || busy) return;
    setBusy(true);
    setError(null);

    try {
      if (await useTradeLedgerStore.getState().forgive(debt.Entry.EntryId, hours)) {
        showToast('success', t('trade_ledger.forgiven_done'));
        setDebt(null);
      } else setError(t(tradeLedgerErrorKey(useTradeLedgerStore.getState().actionError)));
    } finally {
      setBusy(false);
    }
  };

  return { debt, busy, error, open, close, confirm };
}
