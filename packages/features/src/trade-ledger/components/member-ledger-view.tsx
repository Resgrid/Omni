import { useTranslation } from '@resgrid/i18n';
import type { MemberTradeLedger, TradeLedgerDebt } from '@resgrid/models';
import { Text } from '@resgrid/ui';
import React, { useMemo } from 'react';

import { orderDebts } from '../lib/trade-ledger-format';
import { BalanceRow, DebtRow, HistoryRow, LedgerSection, LedgerTotals, TradeRulesSection } from './ledger-parts';

export interface MemberLedgerViewProps {
  ledger: MemberTradeLedger;
  /** The member's own ledger (told from their side), or a member's as a manager reads it. */
  own: boolean;
  onForgive: (debt: TradeLedgerDebt) => void;
}

/**
 * One member's trade ledger: totals, the hours still owed each way (with Forgive where the server allows it), the standing with each other
 * member, the history and the department's rules. Informational: the department decides how traded hours are paid back.
 */
export const MemberLedgerView: React.FC<MemberLedgerViewProps> = ({ ledger, own, onForgive }) => {
  const { t } = useTranslation();
  const open = useMemo(() => orderDebts(ledger.Debts ?? []).filter((debt) => debt.RemainingHours > 0), [ledger.Debts]);
  // The member reads their own ledger from their side ("You owe Sam"); a manager reads a member's with both names.
  const viewer = own ? ledger.UserId : null;

  return (
    <>
      <LedgerTotals ledger={ledger} own={own} />
      <Text size="xs" className="text-typography-500" testID="trade-ledger-informational">
        {t('trade_ledger.informational')}
      </Text>
      <LedgerSection title={t('trade_ledger.open_hours')} testID="trade-ledger-open">
        {open.length === 0 ? (
          <Text size="sm" className="text-typography-500" testID="trade-ledger-open-empty">
            {t('trade_ledger.open_empty')}
          </Text>
        ) : (
          open.map((debt) => <DebtRow key={debt.Entry.EntryId} debt={debt} viewerUserId={viewer} onForgive={onForgive} />)
        )}
      </LedgerSection>
      <LedgerSection title={t('trade_ledger.balances')} testID="trade-ledger-balances">
        {(ledger.Balances ?? []).length === 0 ? (
          <Text size="sm" className="text-typography-500" testID="trade-ledger-balances-empty">
            {t('trade_ledger.empty')}
          </Text>
        ) : (
          (ledger.Balances ?? []).map((balance) => <BalanceRow key={balance.OtherUserId} balance={balance} own={own} />)
        )}
      </LedgerSection>
      {(ledger.History ?? []).length > 0 ? (
        <LedgerSection title={t('trade_ledger.history')} testID="trade-ledger-history">
          {(ledger.History ?? []).map((entry) => (
            <HistoryRow key={entry.EntryId} entry={entry} viewerUserId={viewer} />
          ))}
        </LedgerSection>
      ) : null}
      <TradeRulesSection rules={ledger.Rules} />
    </>
  );
};
