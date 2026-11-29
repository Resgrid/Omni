import { parseUtcMs } from '@resgrid/core/utils/dates';
import { normalizeLabelCode } from '@resgrid/core/utils/label-codes';
import { type FireWatch, type FireWatchRoundInput, FireWatchRoundMethod, type FireWatchView } from '@resgrid/models';

/**
 * Pure rules for a fire watch round (Industrial ERT G3 FW3): what the member scanned and confirmed becomes one
 * `RecordRound` input, sent once per RequestId through the outbox. No store, no platform: the store, the screens and the
 * tests share them.
 */

/** The round the member is putting together on the watch screen (not sent yet). */
export interface FireWatchRoundDraft {
  /** Normalized label codes scanned for this round. */
  scannedCodes: string[];
  /** Checkpoints confirmed by hand (attestation). */
  confirmedCheckpointIds: string[];
  /** `FireWatchObservation`. */
  observation: number;
}

export const emptyRoundDraft = (observation: number): FireWatchRoundDraft => ({ scannedCodes: [], confirmedCheckpointIds: [], observation });

/** A round delivered more than this long after it was done on the device was recorded offline (its device time stands). */
export const OFFLINE_ROUND_DELAY_MS = 60_000;

/** Checkpoint id by the code of its label, for the codes this watch knows. */
export function checkpointsByCode(view: Pick<FireWatchView, 'Checkpoints' | 'LabelCodes'>): Map<string, string> {
  const byCode = new Map<string, string>();

  for (const checkpoint of view.Checkpoints) {
    const code = checkpoint.LabelId ? normalizeLabelCode(view.LabelCodes[checkpoint.LabelId]) : '';

    if (code) byCode.set(code, checkpoint.Id);
  }

  return byCode;
}

export type ScanOutcome = { kind: 'added'; checkpointId: string } | { kind: 'duplicate'; checkpointId: string } | { kind: 'not_on_watch' };

/** A scan applied to a draft: the draft as it is now and what the scan did. */
export interface DraftScan {
  draft: FireWatchRoundDraft;
  outcome: ScanOutcome;
}

/** Adds a scanned code to the draft when it labels one of this watch's checkpoints (works offline: no server lookup). */
export function addScanToDraft(draft: FireWatchRoundDraft, view: Pick<FireWatchView, 'Checkpoints' | 'LabelCodes'>, scanned: string): DraftScan {
  const code = normalizeLabelCode(scanned);
  const checkpointId = code ? checkpointsByCode(view).get(code) : undefined;

  if (!checkpointId) return { draft, outcome: { kind: 'not_on_watch' } };

  if (draft.scannedCodes.includes(code)) return { draft, outcome: { kind: 'duplicate', checkpointId } };

  return { draft: { ...draft, scannedCodes: [...draft.scannedCodes, code] }, outcome: { kind: 'added', checkpointId } };
}

/** Checkpoint ids the draft covers: scanned (through their label) or confirmed by hand. */
export function coveredCheckpointIds(draft: FireWatchRoundDraft, view: Pick<FireWatchView, 'Checkpoints' | 'LabelCodes'>): Set<string> {
  const byCode = checkpointsByCode(view);
  const covered = new Set<string>();

  for (const code of draft.scannedCodes) {
    const id = byCode.get(code);

    if (id) covered.add(id);
  }

  for (const id of draft.confirmedCheckpointIds) if (view.Checkpoints.some((checkpoint) => checkpoint.Id === id)) covered.add(id);

  return covered;
}

/** Labelled checkpoints not scanned yet: with `RequireScan` the server refuses the round until there are none. */
export function unscannedLabelledCheckpoints(draft: FireWatchRoundDraft, view: Pick<FireWatchView, 'Checkpoints' | 'LabelCodes'>): string[] {
  const scanned = new Set(draft.scannedCodes.map((code) => checkpointsByCode(view).get(code)).filter((id): id is string => !!id));

  return view.Checkpoints.filter((checkpoint) => !!checkpoint.LabelId && !scanned.has(checkpoint.Id)).map((checkpoint) => checkpoint.Id);
}

export interface RoundInputOptions {
  requestId: string;
  /** ISO UTC instant the member recorded the round on the device. */
  recordedOn: string;
  /** The device knew it was offline when the member recorded the round. */
  offline: boolean;
  location?: { latitude: number; longitude: number } | null;
}

/** The `RecordRound` input for a draft: Scan when anything was scanned, else Attestation; hand-confirmed ids the scans already cover are left out. */
export function buildRoundInput(watchId: string, draft: FireWatchRoundDraft, view: Pick<FireWatchView, 'Checkpoints' | 'LabelCodes'>, options: RoundInputOptions): FireWatchRoundInput {
  const byCode = checkpointsByCode(view);
  const scannedIds = new Set(draft.scannedCodes.map((code) => byCode.get(code)).filter((id): id is string => !!id));
  const codes = [...new Set(draft.scannedCodes.map(normalizeLabelCode).filter((code) => code !== ''))];
  const confirmed = [...new Set(draft.confirmedCheckpointIds)].filter((id) => !scannedIds.has(id) && view.Checkpoints.some((checkpoint) => checkpoint.Id === id));
  const location = options.location && Number.isFinite(options.location.latitude) && Number.isFinite(options.location.longitude) ? options.location : null;

  return {
    WatchId: watchId,
    RequestId: options.requestId,
    Method: codes.length > 0 ? FireWatchRoundMethod.Scan : FireWatchRoundMethod.Attestation,
    Observation: draft.observation,
    LabelCodes: codes,
    CheckpointIds: confirmed,
    DeviceRecordedOn: options.recordedOn,
    RecordedOffline: options.offline,
    Latitude: location ? location.latitude : null,
    Longitude: location ? location.longitude : null,
  };
}

/**
 * The input as it goes out: the queued RequestId and device time never change (a resend returns the stored round); a round
 * that waited in the outbox past `OFFLINE_ROUND_DELAY_MS` is marked recorded offline so the server keeps its device time.
 */
export function roundInputForSend(input: FireWatchRoundInput, nowMs: number): FireWatchRoundInput {
  const recorded = Date.parse(input.DeviceRecordedOn);
  const delayed = Number.isFinite(recorded) && nowMs - recorded > OFFLINE_ROUND_DELAY_MS;

  return input.RecordedOffline || !delayed ? input : { ...input, RecordedOffline: true };
}

/**
 * The watch as it stands once a round recorded on this device lands (Core's `FireWatchClock.NextDue`): the next round falls
 * due one interval after the round, or none past the monitoring end; a round older than the last one moves nothing. Shown
 * (and reminded) while the round waits in the outbox; the server's copy replaces it once it is read again.
 */
export function watchAfterRound(watch: FireWatch, performedOn: string): FireWatch {
  const performed = parseUtcMs(performedOn);
  const last = parseUtcMs(watch.LastRoundOn);

  if (performed === null || (last !== null && performed <= last)) return watch;
  const end = parseUtcMs(watch.MonitoringEndOn);
  const next = watch.RoundIntervalMinutes > 0 ? performed + watch.RoundIntervalMinutes * 60_000 : null;

  return {
    ...watch,
    LastRoundOn: new Date(performed).toISOString(),
    NextRoundDueOn: next === null || (end !== null && next > end) ? null : new Date(next).toISOString(),
    MissedSince: null,
    EscalationStep: 0,
  };
}
