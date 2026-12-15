import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { TimeOffRequestResultData } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonSpinner, ButtonText, HStack, Pressable, Text, VStack } from '@resgrid/ui';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import type { TimeOffActionKind } from '../hooks/use-time-off-action';
import { formatTimeOffDates, formatTimeOffHours, timeOffStateAction, timeOffStateKey, timeOffTypeColor, timeOffTypeLabel } from '../lib/time-off-format';

/** The actions a request's own flags offer its member, in the order they are shown. */
export const memberActionsFor = (row: Pick<TimeOffRequestResultData, 'CanWithdraw' | 'CanCancel' | 'CanEndEarly'>): TimeOffActionKind[] => {
  const actions: TimeOffActionKind[] = [];

  if (row.CanWithdraw) actions.push('withdraw');

  if (row.CanCancel) actions.push('cancel');

  if (row.CanEndEarly) actions.push('end_early');

  return actions;
};

const ACTION_KEYS: Record<TimeOffActionKind, string> = {
  withdraw: 'time_off.action.withdraw',
  cancel: 'time_off.action.cancel',
  end_early: 'time_off.action.end_early',
  approve: 'time_off.action.approve',
  deny: 'time_off.action.deny',
};

export const timeOffActionKey = (kind: TimeOffActionKind): string => ACTION_KEYS[kind];

/** The type's colour as a dot ("Off" rows, and types on the default colour, use the outline colour). */
export const TimeOffTypeDot: React.FC<{ color: string | null | undefined; testID?: string }> = ({ color, testID }) => {
  const valid = timeOffTypeColor(color);

  return <View style={valid ? StyleSheet.flatten([styles.dot, { backgroundColor: valid }]) : styles.dot} className={valid ? undefined : 'bg-outline-300'} testID={testID} />;
};

export interface TimeOffRowProps {
  row: TimeOffRequestResultData & { MemberName?: string | null };
  /** Queue rows lead with the member; the member's own rows lead with the type. */
  showMember?: boolean;
  onOpen: (requestId: number) => void;
  /** The member's own actions (Withdraw, Cancel, End early) as the row's flags offer them; none when omitted. */
  onAction?: (kind: TimeOffActionKind, row: TimeOffRequestResultData) => void;
  busy?: boolean;
}

/** One request: the type (or "Off" when the caller may not see it), the dates, hours and rostered days, its state and actions. */
export const TimeOffRow: React.FC<TimeOffRowProps> = ({ row, showMember = false, onOpen, onAction, busy = false }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const locale = i18n.language;
  const type = timeOffTypeLabel(t, row.TypeName);
  const dates = formatTimeOffDates(row, timeZone, locale);
  const title = showMember ? row.MemberName || type : type;
  const facts = [showMember ? type : '', t('time_off.hours', { hours: formatTimeOffHours(row.Hours, locale) }), row.ShiftDays > 0 ? t('time_off.shift_days', { count: row.ShiftDays }) : ''].filter(Boolean);
  const actions = onAction ? memberActionsFor(row) : [];

  return (
    <VStack space="sm" className="mb-2 rounded-xl border border-outline-200 bg-background-0 p-3" testID={`time-off-row-${row.TimeOffRequestId}`}>
      <Pressable
        onPress={() => onOpen(row.TimeOffRequestId)}
        accessibilityRole="button"
        accessibilityLabel={[title, dates, t(timeOffStateKey(row.State))].join(', ')}
        className="min-h-[44px]"
        testID={`time-off-open-${row.TimeOffRequestId}`}
      >
        <HStack space="sm" className="items-start">
          <View style={styles.dotColumn}>
            <TimeOffTypeDot color={row.TypeColor} testID={`time-off-color-${row.TimeOffRequestId}`} />
          </View>
          <VStack space="xs" className="flex-1">
            <HStack space="sm" className="items-center justify-between">
              <Text className="flex-1 font-semibold text-typography-900" numberOfLines={2}>
                {title}
              </Text>
              <Badge action={timeOffStateAction(row.State)} size="sm" testID={`time-off-state-${row.TimeOffRequestId}`}>
                <BadgeText>{t(timeOffStateKey(row.State))}</BadgeText>
              </Badge>
            </HStack>
            <Text size="sm" className="text-typography-700">
              {dates}
            </Text>
            <Text size="xs" className="text-typography-500">
              {facts.join(' · ')}
            </Text>
            {row.HasDocument ? (
              <Text size="xs" className="text-typography-500" testID={`time-off-has-document-${row.TimeOffRequestId}`}>
                {t('time_off.has_document')}
              </Text>
            ) : null}
          </VStack>
        </HStack>
      </Pressable>
      {actions.length > 0 && onAction ? (
        <HStack space="sm" className="flex-wrap justify-end">
          {actions.map((kind) => (
            <Button
              key={kind}
              size="sm"
              variant="outline"
              action={kind === 'end_early' ? 'secondary' : 'negative'}
              className="min-h-[44px]"
              isDisabled={busy}
              onPress={() => onAction(kind, row)}
              accessibilityLabel={`${t(timeOffActionKey(kind))}, ${dates}`}
              testID={`time-off-${kind}-${row.TimeOffRequestId}`}
            >
              {busy ? <ButtonSpinner /> : null}
              <ButtonText>{t(timeOffActionKey(kind))}</ButtonText>
            </Button>
          ))}
        </HStack>
      ) : null}
    </VStack>
  );
};

const styles = StyleSheet.create({
  dot: { width: 12, height: 12, borderRadius: 6 },
  dotColumn: { paddingTop: 5 },
});
