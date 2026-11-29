// Scan labels (Industrial ERT G5 M3 / readiness RDY2, core): QR codes of "{server}/r/{CODE}", CODE being 10 characters of
// Crockford base32. `GET Labels/Resolve?code=` resolves a scanned code (or the whole URL) to what it labels; an unknown code,
// or one from another department, answers 404 ProblemDetails `label_LabelNotFound`.

/** What a label points at (Core `ReadinessLabelTarget`). */
export const LabelTargetType = {
  InventoryAsset: 1,
  InventoryLocation: 2,
  Unit: 3,
  FireWatchCheckpoint: 4,
  ChecklistDefinition: 5,
  Station: 6,
} as const;

export interface LabelResolution {
  Code: string;
  TargetType: number;
  TargetId: string;
  Caption?: string | null;
  /** A retired label still resolves, so the app can say it is no longer in use. */
  Retired: boolean;
  /** The web page the label opens (relative to the site root), or null when the target has no page. */
  Path?: string | null;
}

export interface LabelResolutionResult {
  Data: LabelResolution;
  Status?: string | null;
}
