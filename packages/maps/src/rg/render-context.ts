import { createContext, useContext } from 'react';

import { styleHasGlyphs } from '../lib/offline-style-sources';
import type { MapStyle } from '../types';

export interface MapRenderContextValue {
  /**
   * Bumped after every style swap (theme change, online/offline switch) and whenever `MapView.styleRevision` changes.
   * Sources, layers and images re-add themselves when it changes, because a style swap drops everything added on top.
   */
  styleRevision: number;
  /**
   * Native: the layer `belowLabels` layers go under — the base style's first symbol layer when the style is a JSON
   * document, else the wrapper's empty overlay anchor (added before any app layer, so such layers at least stay under
   * everything the app draws). Null on web, which finds the labels in the live style.
   */
  belowLabelsLayerId?: string | null;
  /**
   * Native: false for a style document without a font source (`glyphs`), which the raster fallback has none of. MapLibre then
   * asks a blank address for every label and draws none, so symbol layers leave their text out. Web draws it with a local font.
   */
  hasGlyphs?: boolean;
}

export const MapRenderContext = createContext<MapRenderContextValue>({ styleRevision: 0 });

/** The current style revision of the enclosing `MapView` (0 outside a map). */
export const useStyleRevision = (): number => useContext(MapRenderContext).styleRevision;

/** See `MapRenderContextValue.belowLabelsLayerId`. */
export const useBelowLabelsLayerId = (): string | null => useContext(MapRenderContext).belowLabelsLayerId ?? null;

export const useHasGlyphs = (): boolean => useContext(MapRenderContext).hasGlyphs !== false;

/** Whether a style can draw text: a URL is taken to, a document needs its `glyphs`. */
export const styleDrawsText = (style: MapStyle | null | undefined): boolean => typeof style === 'string' || styleHasGlyphs(style);

/** The id of a style document's first symbol layer (labels), or null for a URL or a style without labels. */
export const firstSymbolLayerId = (style: MapStyle | null | undefined): string | null => {
  if (!style || typeof style === 'string' || !Array.isArray(style.layers)) return null;

  return style.layers.find((layer) => layer?.type === 'symbol')?.id ?? null;
};
