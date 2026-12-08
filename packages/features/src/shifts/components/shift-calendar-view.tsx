import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import type { ShiftDayResultData } from '@resgrid/models';
import { HStack, Pressable, Spinner, Text, useThemeColors, VStack } from '@resgrid/ui';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react-native';
import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { firstDayOfWeek, rotateWeek, summarizeCarryOver } from '../lib/calendar-week';
import { summarizeShiftDaysByDate } from '../lib/shift-rules';
import { addMonths, departmentToday, formatMonthLabel, formatShiftLongDate, monthGrid } from '../lib/shift-time';

export interface ShiftCalendarViewProps {
  month: Date;
  days: readonly ShiftDayResultData[];
  selectedDate: string | null;
  isLoading: boolean;
  onMonthChange: (month: Date) => void;
  onSelectDate: (date: string) => void;
}

const WEEKDAY_SAMPLE = Array.from({ length: 7 }, (_, index) => new Date(2026, 1, index + 1)); // 1 Feb 2026 is a Sunday.

const weekdayLabels = (locale?: string): string[] =>
  WEEKDAY_SAMPLE.map((date) => {
    try {
      return new Intl.DateTimeFormat(locale, { weekday: 'narrow' }).format(date);
    } catch {
      return String(date.getDay());
    }
  });

/**
 * Month grid, weeks starting on the locale's first day. Each day marks, by shape as well as colour (SF-32): a check = I am on, a ring =
 * open slots, a dot = fully staffed, a bar = a shift from the day before runs into it (a night shift's morning, SF-20). Today is the
 * department's date (SF-17).
 */
export const ShiftCalendarView: React.FC<ShiftCalendarViewProps> = ({ month, days, selectedDate, isLoading, onMonthChange, onSelectDate }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const locale = i18n.language;
  const zoneId = useDepartmentTimeZone();
  const weekStart = useMemo(() => firstDayOfWeek(locale), [locale]);
  const grid = useMemo(() => monthGrid(month, weekStart), [month, weekStart]);
  const summaries = useMemo(() => summarizeShiftDaysByDate(days), [days]);
  const carryOver = useMemo(() => summarizeCarryOver(days), [days]);
  const weekdays = useMemo(() => rotateWeek(weekdayLabels(locale), weekStart), [locale, weekStart]);
  const todayKey = departmentToday(new Date(), zoneId);

  return (
    <VStack space="sm" className="px-4 pb-2" testID="shift-calendar-view">
      <HStack className="items-center justify-between">
        <Pressable onPress={() => onMonthChange(addMonths(month, -1))} accessibilityRole="button" accessibilityLabel={t('shifts.calendar_view.previous_month')} testID="shift-calendar-previous" className="rounded-md p-2">
          <View>
            <ChevronLeft size={20} color={colors.icon} />
          </View>
        </Pressable>
        <HStack space="sm" className="items-center">
          <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header" testID="shift-calendar-month">
            {formatMonthLabel(month, locale)}
          </Text>
          {isLoading ? <Spinner size="small" testID="shift-calendar-loading" /> : null}
        </HStack>
        <Pressable onPress={() => onMonthChange(addMonths(month, 1))} accessibilityRole="button" accessibilityLabel={t('shifts.calendar_view.next_month')} testID="shift-calendar-next" className="rounded-md p-2">
          <View>
            <ChevronRight size={20} color={colors.icon} />
          </View>
        </Pressable>
      </HStack>

      <View style={styles.grid}>
        {weekdays.map((label, index) => (
          <View key={`weekday-${index}`} style={styles.headerCell}>
            <Text size="xs" className="font-semibold text-typography-500">
              {label}
            </Text>
          </View>
        ))}
        {Array.from({ length: grid.leadingBlanks }, (_, index) => (
          <View key={`blank-${index}`} style={styles.cell} />
        ))}
        {grid.days.map(({ key, day }) => {
          const summary = summaries.get(key);
          const carry = carryOver.get(key);
          const isSelected = selectedDate === key;
          const isToday = key === todayKey;
          const mine = summary?.hasMine === true || carry?.mine === true;
          const label = [
            t('shifts.calendar_view.day_a11y', { date: formatShiftLongDate(key, locale), count: summary?.count ?? 0, open: summary?.openSlots ?? 0 }),
            isToday ? t('shifts.calendar_view.today_a11y') : null,
            mine ? t('shifts.calendar_view.mine_a11y') : null,
            carry ? t('shifts.calendar_view.carry_over_a11y') : null,
          ]
            .filter((part): part is string => !!part)
            .join('. ');

          return (
            <View key={key} style={styles.cell}>
              <Pressable
                onPress={() => onSelectDate(key)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={label}
                testID={`shift-calendar-day-${key}`}
                className={`m-0.5 min-h-[48px] flex-1 items-center justify-center rounded-md ${isSelected ? 'bg-primary-600' : isToday ? 'bg-primary-50' : 'bg-background-0'}`}
              >
                <Text size="sm" className={`font-medium ${isSelected ? 'text-typography-0' : isToday ? 'text-primary-700' : 'text-typography-900'}`}>
                  {String(day)}
                </Text>
                {summary || carry ? (
                  <View style={styles.dots}>
                    {mine ? (
                      <View testID={`shift-calendar-mine-${key}`}>
                        <Check size={10} strokeWidth={3} color={isSelected ? colors.textInverse : colors.success} />
                      </View>
                    ) : null}
                    {summary && summary.openSlots > 0 ? <View style={StyleSheet.flatten([styles.ring, { borderColor: colors.warning }])} testID={`shift-calendar-open-${key}`} /> : null}
                    {summary?.allFilled ? <View style={StyleSheet.flatten([styles.dot, { backgroundColor: colors.textSubtle }])} testID={`shift-calendar-filled-${key}`} /> : null}
                  </View>
                ) : null}
                {carry ? <View style={StyleSheet.flatten([styles.carry, { backgroundColor: carry.mine ? colors.success : colors.textSubtle }])} testID={`shift-calendar-carry-${key}`} /> : null}
              </Pressable>
            </View>
          );
        })}
      </View>

      <HStack space="md" className="flex-wrap justify-center">
        {[
          { key: 'mine', label: t('shifts.calendar_view.legend_mine'), mark: <Check size={10} strokeWidth={3} color={colors.success} /> },
          { key: 'open', label: t('shifts.calendar_view.legend_open'), mark: <View style={StyleSheet.flatten([styles.ring, { borderColor: colors.warning }])} /> },
          { key: 'filled', label: t('shifts.calendar_view.legend_filled'), mark: <View style={StyleSheet.flatten([styles.legendDot, { backgroundColor: colors.textSubtle }])} /> },
          { key: 'carry', label: t('shifts.calendar_view.legend_carry'), mark: <View style={StyleSheet.flatten([styles.legendCarry, { backgroundColor: colors.textSubtle }])} /> },
        ].map((item) => (
          <HStack key={item.key} space="xs" className="items-center">
            <View>{item.mark}</View>
            <Text size="xs" className="text-typography-600">
              {item.label}
            </Text>
          </HStack>
        ))}
      </HStack>
    </VStack>
  );
};

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  headerCell: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 4 },
  // At least 44 pt to touch (SF-32); taller when large text needs it.
  cell: { width: `${100 / 7}%`, minHeight: 52 },
  dots: { flexDirection: 'row', alignItems: 'center', marginTop: 4, minHeight: 10 },
  dot: { width: 6, height: 6, borderRadius: 3, marginHorizontal: 1 },
  ring: { width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, marginHorizontal: 1 },
  carry: { position: 'absolute', left: 6, right: 6, bottom: 3, height: 2, borderRadius: 1 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendCarry: { width: 12, height: 2, borderRadius: 1 },
});
