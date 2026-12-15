import { FeatureFlagKeys } from '@resgrid/auth';
import { ArrowLeftRight } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { TRADE_LEDGER_ROUTE_PATTERNS } from './routes';

/**
 * "Trade ledger" (Responder, Shifts SM4, free tier): the hours a member owes and is owed for traded shifts and, for ledger managers, the
 * department ledger. Hidden unless the variant ships Shifts and the department's Shifts.TradeLedger flag is on (unknown flags are off); the
 * screens also hide themselves when GetTradeLedgerAccess answers 404.
 */
export const tradeLedgerNav: readonly FeatureNavEntry[] = [
  {
    id: 'trade-ledger',
    href: TRADE_LEDGER_ROUTE_PATTERNS.list,
    labelKey: 'trade_ledger.title',
    defaultLabel: 'Trade ledger',
    icon: ArrowLeftRight,
    requiresFlag: FeatureFlagKeys.ShiftsTradeLedger,
    requiresModule: 'shifts',
  },
];
