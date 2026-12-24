import { logger } from '@resgrid/core/logging/logger';
import { useEffect, useState } from 'react';
import { z } from 'zod';

import { styleAddress, styleHasGlyphs } from '../lib/offline-style-sources';
import { defaultMapFetch } from '../provider/style-loader';
import type { MapStyle } from '../types';

const styleFontSchema = z.object({ glyphs: z.string().min(1).optional() });

/** Style addresses are signed and change with every config read, so only the last few are worth keeping. */
const MAX_CACHED = 8;
const cache = new Map<string, Promise<boolean>>();

const readStyle = async (url: string): Promise<boolean> => {
  const response = await defaultMapFetch(url);

  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  return styleFontSchema.parse(await response.json()).glyphs !== undefined;
};

const urlDrawsText = (url: string): Promise<boolean> => {
  const cached = cache.get(url);

  if (cached) return cached;

  const answer = readStyle(url).catch(() => {
    cache.delete(url);
    // Neither the address nor the error, which can quote it: it is signed.
    logger.debug({ message: 'Could not read the map style for its label font' });

    return false;
  });

  cache.set(url, answer);

  for (const oldest of cache.keys()) {
    if (cache.size <= MAX_CACHED) break;
    cache.delete(oldest);
  }

  return answer;
};

/**
 * Whether a native map's style has a label font (`glyphs`). Core's raster style has none, and MapLibre Native then never
 * draws a symbol that carries text: not only the label is missing but the pin with it. A style given by its address is read
 * once to find out; until then, and when it cannot be read, symbols go without text, so the pins are always there.
 */
export function useStyleDrawsText(style: MapStyle | null | undefined): boolean {
  const url = styleAddress(style);
  const [answer, setAnswer] = useState<{ url: string; drawsText: boolean } | null>(null);

  useEffect(() => {
    if (!url) return undefined;
    let isActive = true;

    void urlDrawsText(url).then((drawsText) => {
      if (isActive) setAnswer({ url, drawsText });
    });

    return () => {
      isActive = false;
    };
  }, [url]);

  return url ? answer?.url === url && answer.drawsText : styleHasGlyphs(style);
}
