import { acknowledgeShiftLogHandover, addShiftLogEntry, finalizeShiftLog, getShiftLog, getShiftLogAccess, getShiftLogs, saveShiftLogSummary, signShiftLogHandover } from '@resgrid/api';
import { parseUtcMs } from '@resgrid/core/utils/dates';
import type { ShiftLogDetail, ShiftLogModuleAccess, ShiftLogsApiResult, ShiftLogSummary } from '@resgrid/models';
import { ProtectedPayloadError } from '@resgrid/offline';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { type BoundedCache, retainNewest, withNewest } from '../core/bounded-cache';
import { assertV4Success, unwrapItem, unwrapList } from '../core/envelope';
import { type DataError, toDataError } from '../core/errors';
import { defineDataHandler, submitWrite, type WriteResult } from '../core/outbox';
import { dataPersistOptions, registerPersistedStore } from '../core/persist';
import { registerQueuedMarkerSource, withoutMarkers } from '../core/queued-markers';
import { registerDataStoreReset } from '../core/reset';
import { dataNow, generateDataId, getDataApiContext, isDataSessionScope } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

export const SHIFT_LOG_ENTRY_EVENT = 'shiftLogs.entry.add';

/** Entries of one log replay in the order they were written. */
export const shiftLogOrderKey = (logId: string): string => `shift-log:${logId}`;

/** Log details kept besides the listed ones (most recently read first). */
export const SHIFT_LOG_DETAILS_MAX = 10;

/** A queued entry: the log, when it happened (fixed when written, so a resend is the same entry), its category and text (private). */
export interface ShiftLogEntryPayload {
  logId: string;
  /** ISO UTC, set when the member wrote it. */
  timeUtc: string;
  category: string | null;
  text: string;
}

/** An entry on the device the server has not acknowledged (no text: it stays in memory in `pendingEntries`). */
export interface QueuedShiftLogEntry {
  /** = outbox event id. */
  id: string;
  logId: string;
  createdAt: number;
  state: 'queued' | 'rejected';
}

export type ShiftLogsAvailability = 'unknown' | 'available' | 'unavailable';

/** A handover or close step on one log (online: signed and acknowledged as the signed-in session). */
export type ShiftLogCommand = 'sign' | 'acknowledge' | 'finalize';

/** The module is off: GetAccess says not offered, or a read answers 404 ShiftLogUnavailable (a missing log is LogNotFound). */
export const isShiftLogsUnavailable = (error: DataError | null | undefined): boolean => error?.status === 404 && (error.problemType === undefined || error.problemType === 'shift_log_ShiftLogUnavailable');

/** 402 WorkforceProRequired: the add-on lapsed, the logs are read only. */
export const isShiftLogsReadOnlyError = (error: DataError | null | undefined): boolean => error?.status === 402;

/** How far apart (ms) the server's and the device's copies of an entry's time may be and still be the same entry (the server rounds). */
const ENTRY_TIME_TOLERANCE_MS = 1000;

/**
 * Whether an entry was already added by an earlier attempt (an entry has no request id, so the log is the only witness): an entry by
 * this member at the same time and category, with the same text when the text is readable. Two entries the member wrote in the same
 * category at the same second (the text withheld, or the same text) cannot be told apart this way: an exact match needs a
 * server-recorded request id on AddEntry (Core work).
 */
export function entryAlreadyAdded(detail: ShiftLogDetail, payload: ShiftLogEntryPayload, userId: string): boolean {
  const at = parseUtcMs(payload.timeUtc);
  const category = (payload.category ?? 'general').toLowerCase();
  const text = payload.text.trim();

  return (detail.Entries ?? []).some((entry) => {
    const when = parseUtcMs(entry.TimeUtc ?? null);

    return (
      entry.AuthorUserId === userId &&
      at !== null &&
      when !== null &&
      Math.abs(when - at) <= ENTRY_TIME_TOLERANCE_MS &&
      (entry.Category ?? 'general').toLowerCase() === category &&
      (entry.TextWithheld || (entry.Text ?? '').trim() === text)
    );
  });
}

/** The log without its protected text (entry text, the handover summary): what may be written to the device. */
export const withoutLogText = (detail: ShiftLogDetail): ShiftLogDetail => ({
  ...detail,
  HandoverSummary: null,
  Entries: (detail.Entries ?? []).map((entry) => (entry.Text ? { ...entry, Text: null } : entry)),
});

type ShiftLogsSlice = 'access' | 'logs' | 'log';

interface ShiftLogsData extends SliceMeta<ShiftLogsSlice> {
  availability: ShiftLogsAvailability;
  access: ShiftLogModuleAccess | null;
  logs: ShiftLogSummary[];
  detailsById: Record<string, ShiftLogDetail>;
  /** The detail ids, oldest read first (the record's own key order is not the read order). */
  detailOrder: string[];
  queued: Record<string, QueuedShiftLogEntry>;
  /** Entries waiting to send, by event id (memory only: the text is protected). */
  pendingEntries: Record<string, ShiftLogEntryPayload>;
  actionError: DataError | null;
}

export interface ShiftLogEntryDraft {
  /** When it happened; now when absent. */
  timeUtc?: string | null;
  category?: string | null;
  text: string;
}

export interface ShiftLogsState extends ShiftLogsData {
  fetchAccess: (options?: FetchOptions) => Promise<ShiftLogModuleAccess | null>;
  fetchLogs: (options?: FetchOptions) => Promise<void>;
  fetchLog: (id: string, options?: FetchOptions) => Promise<ShiftLogDetail | null>;
  /** Offline-capable: one encrypted outbox entry per entry, ordered per log, its time fixed when written (a resend is the same entry). */
  addEntry: (logId: string, draft: ShiftLogEntryDraft) => Promise<WriteResult>;
  /** Online: saves the handover summary (before the sign-off). */
  saveSummary: (logId: string, summary: string | null) => Promise<boolean>;
  /** Online: signs the outgoing handover, acknowledges the incoming one, or finalizes the log. False with `actionError` when refused. */
  runCommand: (logId: string, command: ShiftLogCommand, statement?: string | null) => Promise<boolean>;
  clearActionError: () => void;
  /** Outbox handlers. */
  applyDetail: (detail: ShiftLogDetail) => void;
  setQueued: (id: string, marker: QueuedShiftLogEntry | null) => void;
}

const initialData = (): ShiftLogsData => ({ ...emptySliceMeta<ShiftLogsSlice>(), availability: 'unknown', access: null, logs: [], detailsById: {}, detailOrder: [], queued: {}, pendingEntries: {}, actionError: null });

const COMMAND_SENDERS: Record<ShiftLogCommand, typeof signShiftLogHandover> = { sign: signShiftLogHandover, acknowledge: acknowledgeShiftLogHandover, finalize: finalizeShiftLog };

/** Details with this one as the newest, cut to the cap: listed logs stay, and the newest others up to the cap. */
const retainDetails = (details: BoundedCache<ShiftLogDetail>, detail: ShiftLogDetail, keep: ReadonlySet<string>): BoundedCache<ShiftLogDetail> =>
  retainNewest(withNewest(details, detail.Log.Id, detail), keep, SHIFT_LOG_DETAILS_MAX);

let runner: SliceRunner<ShiftLogsSlice, ShiftLogsState>;

/**
 * Successful writes per log. A read of a log that was out when a write (a sign-off, a finalize, an acknowledged entry) stored
 * the server's newer copy holds the log as it was, so its answer is dropped.
 */
const logWrites = new Map<string, number>();

const noteLogWrite = (logId: string): void => {
  logWrites.set(logId, (logWrites.get(logId) ?? 0) + 1);
};

export const useShiftLogsStore = create<ShiftLogsState>()(
  persist(
    (set, get) => {
      runner = createSliceRunner<ShiftLogsSlice, ShiftLogsState>('shift-logs', set);
      const ctx = () => getDataApiContext();

      /**
       * The department has no shift logs (any more): nothing it held is shown again; queued entries stay for Pending sync, and a
       * refused write keeps saying why.
       */
      const markUnavailable = (error: DataError | null | undefined, actionError: DataError | null = null): boolean => {
        if (!isShiftLogsUnavailable(error)) return false;
        set({ ...initialData(), availability: 'unavailable', queued: get().queued, actionError });

        return true;
      };

      const refused = (error: DataError): void => {
        if (markUnavailable(error, error)) return;
        set((state) => ({
          actionError: error,
          access: isShiftLogsReadOnlyError(error) && state.access ? { ...state.access, Writable: false, ReadOnly: true } : state.access,
        }));
      };

      const keepDetail = (detail: ShiftLogDetail | null): ShiftLogDetail | null => {
        if (!detail?.Log?.Id) return detail;
        set((state) => {
          const details = retainDetails({ entries: state.detailsById, order: state.detailOrder }, detail, new Set(state.logs.map((log) => log.Id)));

          return { detailsById: details.entries, detailOrder: details.order, logs: state.logs.map((log) => (log.Id === detail.Log.Id ? detail.Log : log)) };
        });

        return detail;
      };

      /** A write's answer: the server's copy of the log, newer than any read still out. */
      const keepWritten = (detail: ShiftLogDetail | null): void => {
        if (detail?.Log?.Id) noteLogWrite(detail.Log.Id);
        keepDetail(detail);
      };

      /** An online write answered with the log; a stale record reads it again, a lapse turns the module read only. */
      const act = async (logId: string, send: () => Promise<ShiftLogsApiResult<ShiftLogDetail>>): Promise<boolean> => {
        set({ actionError: null });
        // A write that settles after a reset (sign-out, another department) touches nothing the next session holds.
        const generation = runner.generation();

        try {
          const detail = unwrapItem(assertV4Success(await send()));

          if (generation !== runner.generation()) return false;
          keepWritten(detail);

          return true;
        } catch (cause) {
          if (generation !== runner.generation()) return false;
          const error = toDataError(cause);

          refused(error);

          if (error.status === 409) void get().fetchLog(logId, { bypassCache: true });

          return false;
        }
      };

      return {
        ...initialData(),
        fetchAccess: async (options) => {
          const result = await runner.run(
            'access',
            async () => unwrapItem(await getShiftLogAccess(ctx())),
            (access) => ({ access, availability: access?.Offered === true ? ('available' as const) : ('unavailable' as const) }),
            { trailing: options?.bypassCache === true }
          );

          // GetAccess never answers 404 while Core has the module: a 404 is a server without shift logs. A read from before a
          // reset (sign-out, another department) says nothing about this session's module.
          if (!result.ok && !result.stale && result.error?.status === 404) markUnavailable({ ...result.error, problemType: undefined });

          return result.ok ? result.value : get().access;
        },
        fetchLogs: async (options) => {
          const result = await runner.run(
            'logs',
            async () => unwrapList(await getShiftLogs(ctx())),
            (logs) => ({ logs, availability: 'available' as const }),
            { trailing: options?.bypassCache === true }
          );

          if (!result.ok && !result.stale) markUnavailable(result.error);
        },
        fetchLog: async (id, options) => {
          const cached = get().detailsById[id];

          if (cached && !options?.bypassCache) return cached;

          const result = await runner.run(
            'log',
            // The writes counted when the request leaves (a trailing read leaves after the one it waits on), not when it was asked
            // for: a write acknowledged while it waited is already in the copy it reads.
            async () => {
              const writes = logWrites.get(id) ?? 0;

              return { detail: unwrapItem(await getShiftLog(ctx(), { id })), writes };
            },
            () => ({}),
            // A forced read starts after one already out, which may hold the log as it was before a write.
            { flightKey: `log:${id}`, raceKey: `log:${id}`, trailing: options?.bypassCache === true }
          );

          if (result.ok) return (logWrites.get(id) ?? 0) === result.value.writes ? keepDetail(result.value.detail) : (get().detailsById[id] ?? null);

          if (!result.stale && result.error?.problemType === 'shift_log_ShiftLogUnavailable') markUnavailable(result.error);

          return cached ?? null;
        },
        addEntry: async (logId, draft) => {
          set({ actionError: null });
          const payload: ShiftLogEntryPayload = { logId, timeUtc: draft.timeUtc ?? new Date(dataNow()).toISOString(), category: draft.category?.trim() || null, text: draft.text.trim() };

          try {
            return await submitWrite<ShiftLogEntryPayload>({ type: SHIFT_LOG_ENTRY_EVENT, payload, orderKey: shiftLogOrderKey(logId), protected: true });
          } catch (error) {
            // No payload cipher (web): the entry text is protected and never written to the device unencrypted, so send online only.
            if (!(error instanceof ProtectedPayloadError)) throw error;
            const sent = await act(logId, () => addShiftLogEntry(ctx(), { LogId: logId, TimeUtc: payload.timeUtc, Category: payload.category, Text: payload.text }));

            return { outcome: sent ? 'sent' : 'rejected', id: generateDataId() };
          }
        },
        saveSummary: (logId, summary) => act(logId, () => saveShiftLogSummary(ctx(), { LogId: logId, Summary: summary?.trim() || null })),
        runCommand: (logId, command, statement) => act(logId, () => COMMAND_SENDERS[command](ctx(), { LogId: logId, Statement: command === 'sign' ? statement?.trim() || null : null })),
        clearActionError: () => set({ actionError: null }),
        applyDetail: (detail) => {
          keepWritten(detail);
        },
        setQueued: (id, marker) =>
          set((state) => {
            if (marker) return { queued: { ...state.queued, [id]: marker } };

            return { queued: withoutMarkers(state.queued, [id]), pendingEntries: withoutMarkers(state.pendingEntries, [id]) };
          }),
      };
    },
    dataPersistOptions<ShiftLogsState, Pick<ShiftLogsData, 'availability' | 'access' | 'logs' | 'detailsById' | 'detailOrder' | 'queued' | 'fetchedAt'>>({
      name: 'omni-shift-logs-storage',
      // The logs, crew, digest and flags are operational; entry text and the handover summary stay in memory only.
      partialize: (state) => ({
        availability: state.availability,
        access: state.access,
        logs: state.logs,
        detailsById: Object.fromEntries(Object.entries(state.detailsById).map(([id, detail]) => [id, withoutLogText(detail)])),
        detailOrder: state.detailOrder,
        queued: state.queued,
        fetchedAt: state.fetchedAt,
      }),
    })
  )
);

registerPersistedStore('omni-shift-logs-storage', useShiftLogsStore);

registerDataStoreReset<ShiftLogsState>('shift-logs', useShiftLogsStore, initialData, () => runner.invalidate());

registerQueuedMarkerSource('shift-logs', {
  ids: () => Object.keys(useShiftLogsStore.getState().queued),
  remove: (ids) => useShiftLogsStore.setState((state) => ({ queued: withoutMarkers(state.queued, ids), pendingEntries: withoutMarkers(state.pendingEntries, ids) })),
});

/** The last refusal of a queued entry, for the screen that sent it (a network failure only waits). */
const noteRefusal = (failure: DataError): void => {
  if (failure.code === 'network' || failure.code === 'timeout') return;
  useShiftLogsStore.setState((state) => ({
    actionError: failure,
    access: isShiftLogsReadOnlyError(failure) && state.access ? { ...state.access, Writable: false, ReadOnly: true } : state.access,
  }));
};

/**
 * `shiftLogs.entry.add`: one encrypted event per entry, ordered per log. An entry has no request id, so a resend (attempt 2+) first
 * reads the log and is acknowledged when an earlier attempt already added it (same author, time, category and text). A refusal (402
 * lapsed, 403 not on the crew, 409 finalized, 400 time outside the window) is dead-lettered into Pending sync.
 */
export const shiftLogEntryHandler = defineDataHandler<ShiftLogEntryPayload, ShiftLogDetail | null>({
  type: SHIFT_LOG_ENTRY_EVENT,
  optimisticApply: (event) => {
    useShiftLogsStore.getState().setQueued(event.id, { id: event.id, logId: event.payload.logId, createdAt: event.createdAt, state: 'queued' });
    useShiftLogsStore.setState((state) => ({ pendingEntries: { ...state.pendingEntries, [event.id]: event.payload } }));
  },
  send: async (event, context) => {
    const { logId, timeUtc, category, text } = event.payload;

    if (context.attempt > 1) {
      const detail = unwrapItem(await getShiftLog(getDataApiContext(), { id: logId }));

      if (detail && entryAlreadyAdded(detail, event.payload, event.scope.userId)) return detail;
    }

    try {
      return unwrapItem(assertV4Success(await addShiftLogEntry(getDataApiContext(), { LogId: logId, TimeUtc: timeUtc, Category: category, Text: text })));
    } catch (error) {
      // A send still out when the session changed: its refusal (a 402) says nothing about the session signed in now.
      if (isDataSessionScope(event.scope)) noteRefusal(toDataError(error));

      throw error;
    }
  },
  afterAck: (event, detail) => {
    const store = useShiftLogsStore.getState();

    store.setQueued(event.id, null);

    // The log (with its entry text) belongs to the session that wrote it, never to the one signed in after it.
    if (detail && isDataSessionScope(event.scope)) store.applyDetail(detail);
  },
  rollback: (event, reason) => {
    const store = useShiftLogsStore.getState();
    const queued = store.queued[event.id];

    store.setQueued(event.id, reason === 'discarded' || !queued ? null : { ...queued, state: 'rejected' });
  },
});

/** Queued entries of one log (the detail's "waiting to send" rows). */
export const selectQueuedForLog = (state: Pick<ShiftLogsData, 'queued'>, logId: string): QueuedShiftLogEntry[] => Object.values(state.queued).filter((marker) => marker.logId === logId);
