import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useTradeLedgerStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import type { TradeLedgerMemberTotal } from '@resgrid/models';
import { HStack, Loading, Pressable, RefreshFailedNotice, Text, useThemeColors, View, VStack, ZeroState } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import { ArrowLeftRight, ChevronRight } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo } from 'react';

import { useForgive } from '../hooks/use-forgive';
import { formatLedgerHours, orderDebts } from '../lib/trade-ledger-format';
import { tradeLedgerRoutes } from '../routes';
import { ForgiveSheet } from './forgive-sheet';
import { DebtRow, LedgerScroll, LedgerSection, TradeRulesSection } from './ledger-parts';

interface MemberTotalRowProps {
  member: TradeLedgerMemberTotal;
  onOpen: (member: TradeLedgerMemberTotal) => void;
}

const MemberTotalRow: React.FC<MemberTotalRowProps> = ({ member, onOpen }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const locale = i18n.language;
  const hours = (value: number) => t('trade_ledger.hours_value', { hours: formatLedgerHours(value, locale) });

  return (
    <Pressable onPress={() => onOpen(member)} accessibilityRole="button" accessibilityLabel={member.Name || t('trade_ledger.member')} testID={`trade-ledger-member-${member.UserId}`}>
      <HStack space="sm" className="min-h-[48px] items-center border-t border-outline-50 pt-2">
        <VStack className="flex-1">
          <Text size="sm" className="font-medium text-typography-900">
            {member.Name || t('trade_ledger.member')}
          </Text>
          <Text size="xs" className="text-typography-600">
            {[`${t('trade_ledger.totals.owes')} ${hours(member.Owes)}`, `${t('trade_ledger.totals.is_owed')} ${hours(member.IsOwed)}`].join(' · ')}
          </Text>
          {member.OverdueHours > 0 ? (
            <Text size="xs" className="text-error-600">
              {t('trade_ledger.balance.overdue', { hours: formatLedgerHours(member.OverdueHours, locale) })}
            </Text>
          ) : null}
        </VStack>
        {member.OpenDebts > 0 ? (
          <Text size="xs" className="text-typography-500">
            {t('trade_ledger.department.open_count', { count: member.OpenDebts })}
          </Text>
        ) : null}
        <View>
          <ChevronRight size={18} color={colors.textMuted} />
        </View>
      </HStack>
    </Pressable>
  );
};

/** The department ledger (Manage Trade Ledger): every member's totals (a member opens their ledger) and the hours still owed, with Forgive on a member's behalf. */
export const DepartmentPanel: React.FC = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const department = useTradeLedgerStore((state) => state.department);
  const isLoading = useTradeLedgerStore((state) => state.loading.department === true);
  const loadError = useTradeLedgerStore((state) => state.errors.department ?? null);
  const forgive = useForgive();

  const load = useCallback(async () => {
    await useTradeLedgerStore.getState().fetchDepartment({ bypassCache: true });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const open = useMemo(() => orderDebts(department?.OpenDebts ?? []), [department?.OpenDebts]);

  if (!department) {
    return (
      <LedgerScroll onRefresh={load} testID="trade-ledger-department">
        {isLoading || loadError === null ? (
          <Loading testID="trade-ledger-department-loading" />
        ) : (
          <ZeroState isError icon={ArrowLeftRight} heading={t('trade_ledger.load_failed')} onRetry={load} testID="trade-ledger-department-failed" />
        )}
      </LedgerScroll>
    );
  }

  const members = department.Members ?? [];

  return (
    <>
      <LedgerScroll onRefresh={load} testID="trade-ledger-department">
        {loadError !== null && !isLoading ? <RefreshFailedNotice message={t('trade_ledger.load_failed')} onRetry={load} testID="trade-ledger-department-refresh-failed" /> : null}
        <LedgerSection title={t('trade_ledger.department.members')} testID="trade-ledger-members">
          {members.length === 0 ? (
            <Text size="sm" className="text-typography-500" testID="trade-ledger-members-empty">
              {t('trade_ledger.empty')}
            </Text>
          ) : (
            members.map((member) => <MemberTotalRow key={member.UserId} member={member} onOpen={(row) => pushRoutePath(router, tradeLedgerRoutes.member(row.UserId))} />)
          )}
        </LedgerSection>
        <LedgerSection title={t('trade_ledger.open_hours')} testID="trade-ledger-department-open">
          {open.length === 0 ? (
            <Text size="sm" className="text-typography-500" testID="trade-ledger-department-open-empty">
              {t('trade_ledger.open_empty')}
            </Text>
          ) : (
            open.map((debt) => <DebtRow key={debt.Entry.EntryId} debt={debt} viewerUserId={null} onForgive={forgive.open} />)
          )}
        </LedgerSection>
        <TradeRulesSection rules={department.Rules} />
        <Text size="xs" className="text-typography-500" testID="trade-ledger-department-web">
          {t('trade_ledger.department.on_web')}
        </Text>
      </LedgerScroll>
      <ForgiveSheet debt={forgive.debt} viewerUserId={null} busy={forgive.busy} error={forgive.error} onConfirm={(hours) => void forgive.confirm(hours)} onClose={forgive.close} />
    </>
  );
};
