import { useTranslation } from '@resgrid/i18n';
import { HStack, Pressable, Text, useThemeColors, View, VStack } from '@resgrid/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { type BidDaySelection, formatBidDay, initialPickerMonth, monthWeeks, periodMonths, selectionDays } from '../lib/shift-bid-format';

export interface BidDayPickerProps {
  /** The round's period (local days): only these days can be tapped. */
  period: { start: string; end: string };
  /** Places left per day (rounds with a daily limit). */
  places: ReadonlyMap<string, number>;
  /** Days with no place left: shown, never tappable. */
  full: ReadonlySet<string>;
  /** The round has a daily limit, so each day shows its places left. */
  limited: boolean;
  selection: BidDaySelection;
  onSelectDay: (day: string) => void;
  disabled?: boolean;
}

/** Sunday to Saturday (1 to 7 January 2023), shown narrow in the member's language. */
const WEEKDAY_DATES = Array.from({ length: 7 }, (_, index) => new Date(Date.UTC(2023, 0, 1 + index, 12)));

const weekdayNames = (locale: string): string[] => {
  try {
    const format = new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' });

    return WEEKDAY_DATES.map((date) => format.format(date));
  } catch {
    return ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  }
};

const monthTitle = (month: string, locale: string): string => {
  try {
    return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 15)));
  } catch {
    return month;
  }
};

/**
 * A vacation round's days, a month at a time within its period: each day shows its places left when the round has a daily limit, full days
 * cannot be picked, and the chosen range is highlighted. The first tap picks the first day, the next tap on it or a later day the last.
 */
export const BidDayPicker: React.FC<BidDayPickerProps> = ({ period, places, full, limited, selection, onSelectDay, disabled = false }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const months = useMemo(() => periodMonths(period), [period]);
  const [monthIndex, setMonthIndex] = useState(() => initialPickerMonth(months, selection.start ?? period.start));
  const index = Math.min(Math.max(0, monthIndex), Math.max(0, months.length - 1));
  const month = months[index] ?? period.start.slice(0, 7);
  const weeks = useMemo(() => monthWeeks(month), [month]);
  const chosen = useMemo(() => new Set(selectionDays(selection)), [selection]);
  const weekdays = useMemo(() => weekdayNames(i18n.language), [i18n.language]);

  const dayLabel = (day: string, isFull: boolean, left: number | undefined): string => {
    const parts = [formatBidDay(day, i18n.language)];

    if (isFull) parts.push(t('shift_bids.full'));
    else if (limited && left !== undefined) parts.push(t('shift_bids.places_left_count', { count: left }));

    if (day === selection.start) parts.push(t('shift_bids.first_day'));

    if (day === selection.end) parts.push(t('shift_bids.last_day'));

    return parts.join(', ');
  };

  return (
    <VStack space="sm" className="rounded-xl border border-outline-200 bg-background-0 p-3" testID="shift-bid-day-picker">
      <HStack className="items-center justify-between">
        <Pressable
          onPress={() => setMonthIndex(index - 1)}
          disabled={index <= 0}
          accessibilityRole="button"
          accessibilityLabel={t('shift_bids.previous_month')}
          accessibilityState={{ disabled: index <= 0 }}
          className="min-h-[44px] min-w-[44px] items-center justify-center"
          testID="shift-bid-month-previous"
        >
          <View>
            <ChevronLeft size={20} color={index <= 0 ? colors.textSubtle : colors.icon} />
          </View>
        </Pressable>
        <Text className="font-semibold text-typography-900" accessibilityRole="header" testID="shift-bid-month-title">
          {monthTitle(month, i18n.language)}
        </Text>
        <Pressable
          onPress={() => setMonthIndex(index + 1)}
          disabled={index >= months.length - 1}
          accessibilityRole="button"
          accessibilityLabel={t('shift_bids.next_month')}
          accessibilityState={{ disabled: index >= months.length - 1 }}
          className="min-h-[44px] min-w-[44px] items-center justify-center"
          testID="shift-bid-month-next"
        >
          <View>
            <ChevronRight size={20} color={index >= months.length - 1 ? colors.textSubtle : colors.icon} />
          </View>
        </Pressable>
      </HStack>

      <HStack>
        {weekdays.map((name, column) => (
          <View key={`weekday-${column}`} style={styles.cell} importantForAccessibility="no-hide-descendants">
            <Text size="xs" className="text-center text-typography-500">
              {name}
            </Text>
          </View>
        ))}
      </HStack>

      {weeks.map((week, row) => (
        <HStack key={`${month}-week-${row}`}>
          {week.map((day, column) => {
            if (!day) return <View key={`${month}-blank-${row}-${column}`} style={styles.cell} />;
            const inPeriod = day >= period.start && day <= period.end;
            const isFull = full.has(day);
            const left = places.get(day);
            const isChosen = chosen.has(day);
            const isEdge = day === selection.start || day === selection.end;
            const canTap = inPeriod && !isFull && !disabled;
            const cellClass = isEdge ? 'bg-primary-500' : isChosen ? 'bg-primary-100' : isFull ? 'bg-background-100' : '';
            const dayClass = isEdge ? 'text-typography-0 font-semibold' : inPeriod && !isFull ? 'text-typography-900' : 'text-typography-400';

            return (
              <View key={day} style={styles.cell}>
                <Pressable
                  onPress={() => onSelectDay(day)}
                  disabled={!canTap}
                  accessibilityRole="button"
                  accessibilityLabel={dayLabel(day, isFull, left)}
                  accessibilityState={{ disabled: !canTap, selected: isChosen }}
                  className={`min-h-[44px] items-center justify-center rounded-lg ${cellClass}`}
                  testID={`shift-bid-day-${day}`}
                >
                  <Text size="sm" className={dayClass}>
                    {String(Number(day.slice(8, 10)))}
                  </Text>
                  {inPeriod && limited ? (
                    <Text size="2xs" className={isEdge ? 'text-typography-0' : isFull ? 'text-error-600' : 'text-typography-500'} testID={`shift-bid-day-${day}-places`}>
                      {isFull ? t('shift_bids.full_short') : left !== undefined ? String(left) : ''}
                    </Text>
                  ) : null}
                </Pressable>
              </View>
            );
          })}
        </HStack>
      ))}

      {limited ? (
        <Text size="xs" className="text-typography-500">
          {t('shift_bids.places_left_help')}
        </Text>
      ) : null}
    </VStack>
  );
};

const styles = StyleSheet.create({
  cell: { flex: 1, padding: 1 },
});
