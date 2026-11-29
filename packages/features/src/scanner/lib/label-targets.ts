import { type LabelResolution, LabelTargetType } from '@resgrid/models';
import type { Href } from 'expo-router';

/**
 * What a resolved scan label does in this app (Industrial ERT G5 M3). The routes come from the app layer
 * (`registerLabelTargetRoutes`, built from the variant's route contract), so a target this app has no screen for shows the
 * label's caption instead of a broken link.
 */
export interface LabelTargetRoutes {
  inventoryAsset?: (assetId: string) => Href | null;
  inventoryLocation?: (locationId: string) => Href | null;
  unit?: (unitId: string) => Href | null;
  /** The checklists screen starting that checklist (`?definitionId=`). */
  checklistDefinition?: (definitionId: string) => Href | null;
  fireWatch?: (watchId: string) => Href | null;
}

let routes: LabelTargetRoutes = {};

/** Registers the label target routes (app layer, at start-up). Returns a function that removes them again. */
export function registerLabelTargetRoutes(next: LabelTargetRoutes): () => void {
  const previous = routes;

  routes = { ...routes, ...next };

  return () => {
    routes = previous;
  };
}

export const getLabelTargetRoutes = (): LabelTargetRoutes => routes;

/** A fire watch round being recorded on this device: the scanner adds checkpoint codes of that watch to it. */
export interface ActiveRound {
  watchId: string;
  /** Normalized codes of the watch's checkpoint labels. */
  codes: ReadonlySet<string>;
}

export type LabelAction =
  | { kind: 'open'; path: Href }
  | { kind: 'round'; watchId: string; code: string }
  /** A checkpoint label outside a round, or a target this app cannot open: what the label says. */
  | { kind: 'caption'; caption: string | null; reason: 'checkpoint' | 'no_screen' }
  | { kind: 'retired'; caption: string | null };

const open = (build: ((id: string) => Href | null) | undefined, id: string, label: LabelResolution): LabelAction => {
  let path: Href | null = null;

  try {
    path = build ? build(id) : null;
  } catch {
    path = null;
  }

  return path ? { kind: 'open', path } : { kind: 'caption', caption: label.Caption ?? null, reason: 'no_screen' };
};

/** What to do with a resolved label: open its screen, add it to the round in progress, or say what it is. */
export function labelAction(label: LabelResolution, activeRound: ActiveRound | null, targetRoutes: LabelTargetRoutes = routes): LabelAction {
  if (label.Retired) return { kind: 'retired', caption: label.Caption ?? null };

  switch (label.TargetType) {
    case LabelTargetType.InventoryAsset:
      return open(targetRoutes.inventoryAsset, label.TargetId, label);
    case LabelTargetType.InventoryLocation:
      return open(targetRoutes.inventoryLocation, label.TargetId, label);
    case LabelTargetType.Unit:
      return open(targetRoutes.unit, label.TargetId, label);
    case LabelTargetType.ChecklistDefinition:
      return open(targetRoutes.checklistDefinition, label.TargetId, label);
    case LabelTargetType.FireWatchCheckpoint:
      if (activeRound && activeRound.codes.has(label.Code)) return { kind: 'round', watchId: activeRound.watchId, code: label.Code };

      return { kind: 'caption', caption: label.Caption ?? null, reason: 'checkpoint' };
    default:
      // A station (or a target a newer server adds): nothing to open on a phone yet.
      return { kind: 'caption', caption: label.Caption ?? null, reason: 'no_screen' };
  }
}
