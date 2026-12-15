import { dataPersistOptions, registerPersistedStore } from '@resgrid/data';
import { registerPreservedKeys } from '@resgrid/offline';
import { useMemo } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { DEFAULT_READER_APPEARANCE, READER_NIGHT_PALETTE, READER_TEXT_SIZES, READER_THEMES, type ReaderAppearance, readerHtmlCss, type ReaderTextSize, type ReaderTheme } from '../lib/reader-appearance';

/**
 * The protocol reader's appearance on this device (text size and theme). A device preference like the app theme: persisted in the
 * variant's storage and kept across logout, department and server switches. Set from the reader's "Aa" control.
 */
export interface ReaderAppearanceState extends ReaderAppearance {
  setTextSize: (textSize: ReaderTextSize) => void;
  setTheme: (theme: ReaderTheme) => void;
}

export const PROTOCOL_READER_STORE_NAME = 'omni-protocol-reader-storage';

const PERSISTED = z.object({
  textSize: z.enum(READER_TEXT_SIZES).catch(DEFAULT_READER_APPEARANCE.textSize),
  theme: z.enum(READER_THEMES).catch(DEFAULT_READER_APPEARANCE.theme),
});

export const useReaderAppearanceStore = create<ReaderAppearanceState>()(
  persist(
    (set) => ({
      ...DEFAULT_READER_APPEARANCE,
      setTextSize: (textSize) => set({ textSize }),
      setTheme: (theme) => set({ theme }),
    }),
    dataPersistOptions<ReaderAppearanceState, ReaderAppearance>({
      name: PROTOCOL_READER_STORE_NAME,
      partialize: (state) => ({ textSize: state.textSize, theme: state.theme }),
      // A stored choice from an older or damaged copy falls back per field to the default.
      merge: (persisted, current) => {
        const parsed = PERSISTED.safeParse(persisted);

        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    })
  )
);

registerPersistedStore(PROTOCOL_READER_STORE_NAME, useReaderAppearanceStore);

registerPreservedKeys([PROTOCOL_READER_STORE_NAME]);

export interface ReaderPresentation extends ReaderAppearance {
  /** The night palette while the night theme is on; null when the reader follows the app. */
  night: typeof READER_NIGHT_PALETTE | null;
  /** CSS for the protocol text (size, and the night palette's headings and borders). */
  htmlCss: string;
}

/** The reader's appearance with what the screen needs to apply it (the night palette and the HTML's CSS at the system font scale). */
export function useReaderAppearance(): ReaderPresentation {
  const textSize = useReaderAppearanceStore((state) => state.textSize);
  const theme = useReaderAppearanceStore((state) => state.theme);
  const { fontScale } = useWindowDimensions();

  return useMemo(
    () => ({
      textSize,
      theme,
      night: theme === 'night' ? READER_NIGHT_PALETTE : null,
      htmlCss: readerHtmlCss({ textSize, theme }, { fontScale, applySystemScale: Platform.OS === 'ios' }),
    }),
    [fontScale, textSize, theme]
  );
}
