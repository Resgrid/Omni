import { useTranslation } from '@resgrid/i18n';
import { CustomBottomSheet, Heading, HStack, Pressable, Text, useThemeColors, View, VStack } from '@resgrid/ui';
import { Check, Moon, Smartphone } from 'lucide-react-native';
import React, { useState } from 'react';

import { useReaderAppearanceStore } from '../hooks/use-reader-appearance';
import { READER_TEXT_SCALE, READER_TEXT_SIZES, READER_THEMES, type ReaderTextSize, type ReaderTheme } from '../lib/reader-appearance';

const SIZE_KEYS = { normal: 'protocols.reader.size_normal', large: 'protocols.reader.size_large', xlarge: 'protocols.reader.size_xlarge' } satisfies Record<ReaderTextSize, string>;

const THEME_KEYS = { app: 'protocols.reader.theme_app', night: 'protocols.reader.theme_night' } satisfies Record<ReaderTheme, string>;

const THEME_HELP_KEYS = { app: 'protocols.reader.theme_app_help', night: 'protocols.reader.theme_night_help' } satisfies Record<ReaderTheme, string>;

interface ChoiceRowProps {
  label: string;
  help?: string;
  selected: boolean;
  onPress: () => void;
  icon?: React.ReactNode;
  sample?: number;
  testID: string;
}

const ChoiceRow: React.FC<ChoiceRowProps> = ({ label, help, selected, onPress, icon, sample, testID }) => {
  const colors = useThemeColors();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={help ? `${label}, ${help}` : label}
      className={selected ? 'mb-2 min-h-[48px] rounded-xl border-2 border-primary-500 bg-background-0 p-3' : 'mb-2 min-h-[48px] rounded-xl border border-outline-200 bg-background-0 p-3'}
      testID={testID}
    >
      <HStack space="sm" className="items-center">
        {icon ? <View>{icon}</View> : null}
        <VStack className="flex-1">
          {/* The size options show their label at their own size (scaled from 16, like the text they set). */}
          <Text className="text-typography-900" style={sample ? { fontSize: Math.round(16 * sample) } : undefined}>
            {label}
          </Text>
          {help ? (
            <Text size="sm" className="text-typography-600">
              {help}
            </Text>
          ) : null}
        </VStack>
        {selected ? (
          <View>
            <Check size={20} color={colors.primary} />
          </View>
        ) : null}
      </HStack>
    </Pressable>
  );
};

/** The reader's "Aa" button: opens the appearance sheet (text size and theme for protocols on this device). */
export const ReaderAppearanceButton: React.FC<{ testID?: string }> = ({ testID = 'protocol-reader-appearance' }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={t('protocols.reader.appearance')}
        accessibilityHint={t('protocols.reader.appearance_hint')}
        className="min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2"
        testID={testID}
      >
        <Text className="text-lg font-semibold text-typography-900">Aa</Text>
      </Pressable>
      <ReaderAppearanceSheet isOpen={open} onClose={() => setOpen(false)} />
    </>
  );
};

export interface ReaderAppearanceSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

/** Text size (normal, large, extra large) and theme (follow app, night) for the protocol reader; each choice applies at once. */
export const ReaderAppearanceSheet: React.FC<ReaderAppearanceSheetProps> = ({ isOpen, onClose }) => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const textSize = useReaderAppearanceStore((state) => state.textSize);
  const theme = useReaderAppearanceStore((state) => state.theme);

  return (
    <CustomBottomSheet isOpen={isOpen} onClose={onClose} snapPoints={[60]} testID="protocol-reader-sheet">
      <VStack space="md">
        <Heading size="md">{t('protocols.reader.appearance')}</Heading>
        <VStack accessibilityRole="radiogroup" accessibilityLabel={t('protocols.reader.text_size')}>
          <Text className="mb-2 text-sm font-semibold uppercase text-typography-600" accessibilityRole="header">
            {t('protocols.reader.text_size')}
          </Text>
          {READER_TEXT_SIZES.map((size) => (
            <ChoiceRow
              key={size}
              label={t(SIZE_KEYS[size])}
              selected={textSize === size}
              sample={READER_TEXT_SCALE[size]}
              onPress={() => useReaderAppearanceStore.getState().setTextSize(size)}
              testID={`protocol-reader-size-${size}`}
            />
          ))}
          <Text size="xs" className="text-typography-500">
            {t('protocols.reader.system_size_note')}
          </Text>
        </VStack>
        <VStack accessibilityRole="radiogroup" accessibilityLabel={t('protocols.reader.theme')}>
          <Text className="mb-2 text-sm font-semibold uppercase text-typography-600" accessibilityRole="header">
            {t('protocols.reader.theme')}
          </Text>
          {READER_THEMES.map((option) => (
            <ChoiceRow
              key={option}
              label={t(THEME_KEYS[option])}
              help={t(THEME_HELP_KEYS[option])}
              selected={theme === option}
              icon={option === 'night' ? <Moon size={18} color={colors.icon} /> : <Smartphone size={18} color={colors.icon} />}
              onPress={() => useReaderAppearanceStore.getState().setTheme(option)}
              testID={`protocol-reader-theme-${option}`}
            />
          ))}
        </VStack>
      </VStack>
    </CustomBottomSheet>
  );
};
