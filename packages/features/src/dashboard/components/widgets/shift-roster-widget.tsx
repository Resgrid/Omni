import { useNow } from '@resgrid/core/lifecycle/use-now';
import { rangeKey, useShiftRosterStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { formatRosterWindow, formatShiftDayNeeds, onDutyMemberCount, rosterMemberName, rosterMemberState, useShiftsWorkspaceEnabled } from '@resgrid/features/shift-roster';
import { useTranslation } from '@resgrid/i18n';
import type { RosterRangeShiftDayData } from '@resgrid/models';
import { HStack, Text, View } from '@resgrid/ui';
import React, { useMemo } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { useShiftRosterPanelRequest } from '../../hooks/use-shift-roster-panel';
import { useStale } from '../../hooks/use-stale';
import { useWidgetTitle } from '../../hooks/use-widget-title';
import { shiftDayMembers, shiftRosterPanel } from '../../lib/shift-roster-panel';
import { WidgetTypes } from '../../lib/widget-types';
import { WidgetContainer, WidgetLoading, WidgetMessage } from '../widget-container';
import type { WidgetProps } from './types';

/** "On now" and "Next" move as shifts start and end. */
const NOW_TICK_MS = 60_000;

const STATE_TEXT = { on: 'text-typography-900', off: 'text-typography-500 line-through', pending: 'text-warning-700' } as const;

const ShiftDayBlock: React.FC<{ shiftDay: RosterRangeShiftDayData; zoneId: string | null; showMembers: boolean }> = ({ shiftDay, zoneId, showMembers }) => {
  const { t, i18n } = useTranslation();
  const needs = formatShiftDayNeeds(shiftDay);
  const members = shiftDayMembers(shiftDay.Segments);
  const testID = `shift-roster-widget-day-${shiftDay.ShiftDayId}`;

  return (
    <View className="mb-2 rounded-lg border border-outline-100 bg-background-50 p-2" testID={testID}>
      <HStack className="items-center" space="sm">
        <View style={StyleSheet.flatten([styles.swatch, { backgroundColor: shiftDay.Color || '#64748b' }])} />
        <Text className="flex-1 font-semibold text-typography-900" numberOfLines={1}>
          {shiftDay.ShiftName?.trim() || shiftDay.ShiftCode?.trim() || t('widgets.shift_roster')}
        </Text>
        <Text size="sm" className={shiftDay.OpenSlots > 0 ? 'font-semibold text-error-700' : 'text-success-700'} testID={`${testID}-slots`}>
          {shiftDay.OpenSlots > 0 ? t('dashboard.shift_roster.open_slots', { count: shiftDay.OpenSlots }) : t('dashboard.shift_roster.filled')}
        </Text>
      </HStack>
      <Text size="sm" className="text-typography-700" testID={`${testID}-window`}>
        {formatRosterWindow(shiftDay.StartsOnUtc, shiftDay.EndsOnUtc, zoneId, t, i18n.language)} · {t('dashboard.shift_roster.on_duty_count', { count: onDutyMemberCount(shiftDay.Segments) })}
      </Text>
      {needs.length > 0 ? (
        <Text size="sm" className="text-error-700" testID={`${testID}-needs`}>
          {t('dashboard.shift_roster.needs', { needs: needs.map((need) => `${need.label} ${need.needed}`).join(', ') })}
        </Text>
      ) : null}
      {showMembers ? (
        members.length === 0 ? (
          <Text size="sm" className="mt-1 text-typography-500" testID={`${testID}-no-members`}>
            {t('dashboard.shift_roster.no_members')}
          </Text>
        ) : (
          <View className="mt-1 flex-row flex-wrap" testID={`${testID}-members`}>
            {members.map((segment) => {
              const state = rosterMemberState(segment);

              return (
                <Text key={segment.UserId} size="sm" className={`mr-3 ${STATE_TEXT[state]}`} accessibilityLabel={`${rosterMemberName(segment, t)}, ${t(`shift_roster.state.${state}`)}`}>
                  {rosterMemberName(segment, t)}
                  {state === 'on' ? '' : ` (${t(`shift_roster.state.${state}`)})`}
                </Text>
              );
            })}
          </View>
        )
      ) : null}
    </View>
  );
};

/**
 * BigBoard's shift roster panel (Shifts SM2 §5.4, behind Shifts.Workspace): the shifts on now with who is on them, open slots and the
 * roles still needed, then the next shift. Times are in the department's zone and a night shift marks its next-day end (SF-17, SF-20). A
 * failed read with nothing kept is an error, never an empty roster (SF-13); a kept copy shows with the board's stale marker.
 */
export const ShiftRosterWidget: React.FC<WidgetProps> = ({ isEditMode, onRemove, onConfigure }) => {
  const { t } = useTranslation();
  const enabled = useShiftsWorkspaceEnabled();
  const title = useWidgetTitle(WidgetTypes.SHIFT_ROSTER);
  const zoneId = useDepartmentTimeZone();
  const request = useShiftRosterPanelRequest();
  const key = rangeKey(request);
  const range = useShiftRosterStore((state) => state.ranges[key]);
  const hasError = useShiftRosterStore((state) => !!state.failed[key]);
  const now = useNow(NOW_TICK_MS, enabled);
  const stale = useStale(!!range, hasError);
  const panel = useMemo(() => shiftRosterPanel(range?.Days ?? [], now), [now, range]);

  if (!enabled) return null;

  return (
    <WidgetContainer title={title} testID="shift-roster-widget" isEditMode={isEditMode} onRemove={onRemove} onConfigure={onConfigure} stale={stale}>
      {!range && hasError ? (
        <WidgetMessage message={t('shift_roster.load_failed')} tone="error" testID="shift-roster-widget-error" />
      ) : !range ? (
        <WidgetLoading testID="shift-roster-widget-loading" />
      ) : panel.current.length === 0 && panel.next.length === 0 ? (
        <WidgetMessage message={t('dashboard.shift_roster.no_shifts')} testID="shift-roster-widget-empty" />
      ) : (
        <ScrollView nestedScrollEnabled testID="shift-roster-widget-scroll">
          {panel.current.length > 0 ? (
            <>
              <Text size="xs" className="mb-1 font-semibold uppercase text-typography-500" accessibilityRole="header">
                {t('dashboard.shift_roster.on_now')}
              </Text>
              {panel.current.map((shiftDay) => (
                <ShiftDayBlock key={shiftDay.ShiftDayId} shiftDay={shiftDay} zoneId={zoneId} showMembers />
              ))}
            </>
          ) : null}
          {panel.next.length > 0 ? (
            <>
              <Text size="xs" className="mb-1 font-semibold uppercase text-typography-500" accessibilityRole="header">
                {t('dashboard.shift_roster.next')}
              </Text>
              {panel.next.map((shiftDay) => (
                <ShiftDayBlock key={shiftDay.ShiftDayId} shiftDay={shiftDay} zoneId={zoneId} showMembers={panel.current.length === 0} />
              ))}
            </>
          ) : null}
        </ScrollView>
      )}
    </WidgetContainer>
  );
};

const styles = StyleSheet.create({
  swatch: { width: 10, height: 10, borderRadius: 5 },
});
