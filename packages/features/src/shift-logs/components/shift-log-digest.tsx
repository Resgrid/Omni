import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useTranslation } from '@resgrid/i18n';
import type { ShiftLogDigestLine, ShiftLogDigestView } from '@resgrid/models';
import { HStack, Pressable, Text, useThemeColors, View, VStack } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import { ChevronRight, Globe } from 'lucide-react-native';
import React from 'react';

import { DIGEST_LINES_SHOWN, digestLineRoute, digestSourceKey, formatLogTime, type ShiftLogTargets } from '../lib/shift-log-format';

export interface ShiftLogDigestProps {
  digest: ShiftLogDigestView | null | undefined;
  /** The section's heading (activity, or open tasks carried over). */
  title: string;
  targets: ShiftLogTargets;
  timeZone: string | null;
  testID: string;
}

const DigestLine: React.FC<{ line: ShiftLogDigestLine; route: string | null; timeZone: string | null }> = ({ line, route, timeZone }) => {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const colors = useThemeColors();
  const text = [line.Label || line.Id, formatLogTime(line.Time, timeZone, i18n.language)].filter(Boolean).join(' · ');

  if (!route) {
    return (
      <HStack space="sm" className="min-h-[44px] items-center" accessible accessibilityLabel={`${text}, ${t('shift_logs.open_on_web')}`} testID={`shift-log-line-${line.Source}-${line.Id}`}>
        <Text size="sm" className="flex-1 text-typography-700" numberOfLines={2}>
          {text}
        </Text>
        <Text size="xs" className="text-typography-500">
          {t('shift_logs.open_on_web')}
        </Text>
        <View>
          <Globe size={14} color={colors.textMuted} />
        </View>
      </HStack>
    );
  }

  return (
    <Pressable onPress={() => pushRoutePath(router, route)} accessibilityRole="button" accessibilityLabel={text} className="min-h-[44px] flex-row items-center" testID={`shift-log-line-${line.Source}-${line.Id}`}>
      <Text size="sm" className="flex-1 text-primary-700" numberOfLines={2}>
        {text}
      </Text>
      <View>
        <ChevronRight size={16} color={colors.icon} />
      </View>
    </Pressable>
  );
};

/**
 * A log's activity digest (references and counts only, never module text): one row per source with its count ("unavailable" when the
 * source could not be read), and the first lines of each; a line opens its module's screen in this app when there is one, else says to
 * open it on the web. Live while the log is open, frozen once finalized.
 */
export const ShiftLogDigest: React.FC<ShiftLogDigestProps> = ({ digest, title, targets, timeZone, testID }) => {
  const { t } = useTranslation();

  if (!digest) return null;

  return (
    <VStack space="xs" className="rounded-xl border border-outline-200 bg-background-0 p-3" testID={testID}>
      <HStack space="sm" className="items-center">
        <Text className="flex-1 font-semibold text-typography-900" accessibilityRole="header">
          {title}
        </Text>
        {digest.Frozen ? (
          <Text size="xs" className="text-typography-500">
            {t('shift_logs.digest_frozen')}
          </Text>
        ) : null}
      </HStack>
      {digest.Sections.length === 0 ? <Text className="text-typography-500">{t('shift_logs.digest_empty')}</Text> : null}
      {digest.Sections.map((section) => {
        const shown = section.Lines.slice(0, DIGEST_LINES_SHOWN);
        const more = Math.max(0, section.Count - shown.length);

        return (
          <VStack key={section.Source} className="border-b border-outline-100 pb-1" testID={`${testID}-${section.Source}`}>
            <HStack space="sm" className="items-center">
              <Text className="flex-1 text-typography-800">{t(digestSourceKey(section.Source))}</Text>
              <Text className={section.Unavailable ? 'text-typography-500' : 'font-semibold text-typography-900'} testID={`${testID}-${section.Source}-count`}>
                {section.Unavailable ? t('shift_logs.digest_unavailable') : String(section.Count)}
              </Text>
            </HStack>
            {shown.map((line) => (
              <DigestLine key={`${line.Source}:${line.Id}`} line={line} route={digestLineRoute(line, targets)} timeZone={timeZone} />
            ))}
            {more > 0 && shown.length > 0 ? (
              <Text size="xs" className="text-typography-500">
                {t('shift_logs.digest_more', { count: more })}
              </Text>
            ) : null}
          </VStack>
        );
      })}
    </VStack>
  );
};
