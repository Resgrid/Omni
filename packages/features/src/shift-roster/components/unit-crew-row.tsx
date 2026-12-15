import { useTranslation } from '@resgrid/i18n';
import type { RosterSegmentResultData } from '@resgrid/models';
import { HStack, Text, View } from '@resgrid/ui';
import React from 'react';

import { formatRosterWindow, rosterMemberName, rosterMemberState, rosterSourceKey } from '../lib/roster-format';

const STATE_CLASSES = {
  on: { pill: 'border-success-300 bg-success-50', text: 'text-success-800' },
  off: { pill: 'border-outline-300 bg-background-100', text: 'text-typography-700' },
  pending: { pill: 'border-warning-300 bg-background-warning', text: 'text-warning-800' },
} as const;

export interface UnitCrewRowProps {
  segment: RosterSegmentResultData;
  zoneId: string | null;
}

/** One crew member's window on the unit: name, times in the department's zone (a night shift marks its next-day end), standing and source. */
export const UnitCrewRow: React.FC<UnitCrewRowProps> = ({ segment, zoneId }) => {
  const { t, i18n } = useTranslation();
  const state = rosterMemberState(segment);
  const name = rosterMemberName(segment, t);
  const times = formatRosterWindow(segment.StartsOnUtc, segment.EndsOnUtc, zoneId, t, i18n.language);
  const stateLabel = t(`shift_roster.state.${state}`);
  const details = [segment.ShiftName?.trim(), t(rosterSourceKey(segment.Source))].filter((part): part is string => !!part).join(' · ');
  const testID = `unit-crew-row-${segment.UserId}-${segment.StartsOnUtc}`;

  return (
    <View className="mb-2 min-h-[44px] rounded-xl border border-outline-200 bg-background-0 p-3" accessible accessibilityLabel={`${name}, ${times}, ${stateLabel}, ${details}`} testID={testID}>
      <HStack className="items-center justify-between" space="sm">
        <Text className="flex-1 font-semibold text-typography-900" numberOfLines={1}>
          {name}
        </Text>
        <View className={`rounded-full border px-2 py-0.5 ${STATE_CLASSES[state].pill}`} testID={`${testID}-state`}>
          <Text size="xs" className={`font-medium ${STATE_CLASSES[state].text}`}>
            {stateLabel}
          </Text>
        </View>
      </HStack>
      <Text size="sm" className="mt-1 text-typography-700" testID={`${testID}-window`}>
        {times}
      </Text>
      {details ? (
        <Text size="xs" className="mt-0.5 text-typography-500">
          {details}
        </Text>
      ) : null}
    </View>
  );
};
